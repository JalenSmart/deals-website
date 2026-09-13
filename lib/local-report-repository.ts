import {digest} from './security';
import {DB_NOW_SQL} from './public-collector-atomic.mjs';
import {freshObservation,LocalReportError,observationKey,publicObservation,type LocalCommand,type LocalReportPage,type LocalReportPublic} from './local-reports';

type ReportRow={id:string;fingerprint:string;identity_key:string;public_json:string;evidence_note:string;state:string;revision:number;observed_at:number;expires_at:number;created_at:number;reviewed_at:number|null;head_revision:number;head_report_id:string|null;head_observed_at:number};
type ReviewReceipt={requestId:string;reportId:string;revision:number;headRevision:number;decision:string;state:string;reviewedAt:number};
const detailsSql='SELECT r.*,h.revision head_revision,h.report_id head_report_id,h.observed_at head_observed_at FROM price_local_reports r JOIN price_local_heads h ON h.identity_key=r.identity_key';
export function createLocalReportRepository(db:D1Database){
  async function detail(id:string){return db.prepare(detailsSql+' WHERE r.id=?').bind(id).first<ReportRow>();}
  async function receipt(id:string,fingerprint:string){
    const row=await db.prepare('SELECT fingerprint,result_json FROM price_local_reviews WHERE request_id=?').bind(id).first<{fingerprint:string;result_json:string}>();
    if(!row)return null;
    if(row.fingerprint!==fingerprint)throw new LocalReportError('Request ID already belongs to another review',409);
    return JSON.parse(row.result_json) as ReviewReceipt;
  }
  return {
    async submit(command:Extract<LocalCommand,{action:'submit'}>){
      const fingerprint=await digest(JSON.stringify(command)),existing=await detail(command.requestId);
      if(existing){if(existing.fingerprint!==fingerprint)throw new LocalReportError('Request ID already belongs to another observation',409);return {id:existing.id,replayed:true};}
      const o=command.observation;freshObservation(o,Date.now());
      const key=await observationKey(o),observed=Date.parse(o.observedAt),expires=Date.parse(o.expiresAt);
      // The head is created only if its immutable observation was actually accepted.
      const result=await db.batch([
        db.prepare(`INSERT INTO price_local_reports(id,fingerprint,identity_key,public_json,evidence_note,zip,retailer_id,observed_at,expires_at,created_at) SELECT ?,?,?,?,?,?,?,?,?,${DB_NOW_SQL} WHERE ?<=${DB_NOW_SQL} AND ?>${DB_NOW_SQL} ON CONFLICT(id) DO NOTHING`).bind(command.requestId,fingerprint,key,JSON.stringify(publicObservation(o)),o.evidenceNote,o.zip,o.retailerId,observed,expires,observed,expires),
        db.prepare('INSERT INTO price_local_heads(identity_key) SELECT identity_key FROM price_local_reports WHERE id=? ON CONFLICT(identity_key) DO NOTHING').bind(command.requestId),
      ]);
      const saved=await detail(command.requestId);
      if(!saved)throw new LocalReportError('Observation expired before it could be saved',409);
      if(saved.fingerprint!==fingerprint)throw new LocalReportError('Request ID already belongs to another observation',409);
      return {id:saved.id,replayed:result[0].meta.changes===0};
    },
    async review(command:Extract<LocalCommand,{action:'review'}>){
      const fingerprint=await digest(JSON.stringify(command)),previous=await receipt(command.requestId,fingerprint);
      if(previous)return {...previous,replayed:true};
      const row=await detail(command.reportId);
      if(!row)throw new LocalReportError('Observation not found',404);
      const nonce=crypto.randomUUID(),state={approve:'approved',reject:'rejected',withdraw:'withdrawn'}[command.decision],required=command.decision==='withdraw'?'approved':'pending';
      const approvalGuard=command.decision==='approve'?` AND r.expires_at>${DB_NOW_SQL} AND r.observed_at>h.observed_at`:'';
      // A fresh transaction nonce prevents identical concurrent retries from applying the head update twice.
      const result=await db.batch([
        db.prepare(`UPDATE price_local_reports SET state=?,revision=revision+1,last_transaction=?,reviewed_at=${DB_NOW_SQL} WHERE id=? AND revision=? AND state=? AND NOT EXISTS(SELECT 1 FROM price_local_reviews WHERE request_id=?) AND EXISTS(SELECT 1 FROM price_local_reports r JOIN price_local_heads h ON h.identity_key=r.identity_key WHERE r.id=price_local_reports.id AND h.revision=?${approvalGuard})`).bind(state,nonce,command.reportId,command.expectedRevision,required,command.requestId,command.expectedHeadRevision),
        db.prepare(`INSERT INTO price_local_reviews(request_id,fingerprint,report_id,revision,decision,reason,reviewed_at,result_json) SELECT ?,?,id,revision,?,?,reviewed_at,json_object('requestId',?,'reportId',id,'revision',revision,'headRevision',?,'decision',?,'state',state,'reviewedAt',reviewed_at) FROM price_local_reports WHERE id=? AND last_transaction=?`).bind(command.requestId,fingerprint,command.decision,command.reason,command.requestId,command.expectedHeadRevision+1,command.decision,command.reportId,nonce),
        db.prepare(`UPDATE price_local_heads SET report_id=CASE WHEN ?='approve' THEN ? WHEN ?='withdraw' AND report_id=? THEN NULL ELSE report_id END,revision=revision+1,observed_at=CASE WHEN ?='approve' THEN ? ELSE observed_at END WHERE identity_key=? AND revision=? AND EXISTS(SELECT 1 FROM price_local_reports WHERE id=? AND last_transaction=?)`).bind(command.decision,command.reportId,command.decision,command.reportId,command.decision,row.observed_at,row.identity_key,command.expectedHeadRevision,command.reportId,nonce),
      ]);
      const saved=await receipt(command.requestId,fingerprint);
      if(!saved)throw new LocalReportError('Review changed, expired, or would replace newer evidence. Reload before reviewing.',409);
      return {...saved,replayed:result[0].meta.changes===0};
    },
    async list(state:string,limit:number,before?:{at:number;id:string}){
      const rows=(await db.prepare(detailsSql+' WHERE r.state=?'+(before?' AND (r.created_at<? OR (r.created_at=? AND r.id<?))':'')+' ORDER BY r.created_at DESC,r.id DESC LIMIT ?').bind(state,...(before?[before.at,before.at,before.id]:[]),limit+1).all<ReportRow>()).results;
      const visible=rows.slice(0,limit),last=visible.at(-1);
      return {reports:visible.map(r=>({id:r.id,observation:JSON.parse(r.public_json),evidenceNote:r.evidence_note,state:r.state,revision:r.revision,headRevision:r.head_revision,headReportId:r.head_report_id,headObservedAt:r.head_observed_at,createdAt:r.created_at,reviewedAt:r.reviewed_at})),next:rows.length>limit&&last?{at:last.created_at,id:last.id}:null};
    },
    async inspect(id:string){
      const row=await detail(id);if(!row)throw new LocalReportError('Observation not found',404);
      const reviews=(await db.prepare('SELECT request_id,revision,decision,reason,reviewed_at FROM price_local_reviews WHERE report_id=? ORDER BY revision').bind(id).all()).results;
      return {id:row.id,observation:JSON.parse(row.public_json),evidenceNote:row.evidence_note,state:row.state,revision:row.revision,headRevision:row.head_revision,headReportId:row.head_report_id,headObservedAt:row.head_observed_at,createdAt:row.created_at,reviewedAt:row.reviewed_at,reviews};
    },
    async publicPage(query:{zip:string;retailer:string|null;limit:number}):Promise<LocalReportPage>{
      const rows=(await db.prepare(`SELECT r.id,r.public_json,r.reviewed_at FROM price_local_reports r JOIN price_local_heads h ON h.identity_key=r.identity_key AND h.report_id=r.id WHERE r.zip=? AND r.state='approved' AND r.expires_at>${DB_NOW_SQL}${query.retailer?' AND r.retailer_id=?':''} ORDER BY r.observed_at DESC,r.id DESC LIMIT ?`).bind(query.zip,...(query.retailer?[query.retailer]:[]),query.limit+1).all<{id:string;public_json:string;reviewed_at:number}>()).results;
      const now=Date.now();
      const reports=rows.slice(0,query.limit).map(r=>({id:r.id,...publicObservation(JSON.parse(r.public_json)),reviewedAt:new Date(r.reviewed_at).toISOString()} as LocalReportPublic)).filter(r=>Date.parse(r.expiresAt)>now);
      return {reports,zip:query.zip,asOf:new Date(now).toISOString(),hasMore:rows.length>query.limit,submissionMode:'operator-only'};
    },
  };
}
export type LocalReportRepository=ReturnType<typeof createLocalReportRepository>;
