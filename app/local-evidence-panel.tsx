"use client";
import {useEffect,useRef,useState} from 'react';
import {ArrowUpRight,MapPin,RefreshCw} from 'lucide-react';

export type LocalReportPublic={
  id:string;retailerId:string;retailerName:string;productId:string;title:string;productUrl:string|null;
  condition:'new'|'open-box'|'used'|'refurbished';branchId:string;branchName:string;address:string;zip:string;
  outcome:'found'|'not-found';priceCents:number|null;referencePriceCents:number|null;priceTerms:string[];currency:'USD';
  observedAt:string;expiresAt:string;reviewedAt:string;aisle:string|null;
};
type Page={reports:LocalReportPublic[];zip:string;asOf:string;hasMore:boolean;submissionMode:'operator-only'};
type Snapshot={key:string;status:'loading'|'ready'|'error';page:Page|null;error:string};
const DEADLINE=12000,MAX_BYTES=128*1024;
const string=(value:unknown,max:number):value is string=>typeof value==='string'&&value.trim().length>0&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value);
const cents=(value:unknown):value is number=>Number.isSafeInteger(value)&&Number(value)>=0&&Number(value)<=100000000;
function timestamp(value:unknown):value is string{
  if(typeof value!=='string'||value.length>40)return false;
  const parts=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-](\d{2}):(\d{2}))$/.exec(value);if(!parts)return false;
  const [year,month,day,hour,minute,second,offsetHour=0,offsetMinute=0]=parts.slice(1).map(Number);
  return month>=1&&month<=12&&day>=1&&day<=new Date(Date.UTC(year,month,0)).getUTCDate()&&hour<24&&minute<60&&second<60&&(!parts[7]||offsetHour<24&&offsetMinute<60)&&Number.isFinite(Date.parse(value));
}
function productLink(value:unknown):string|null{
  if(value===null)return null;
  if(typeof value!=='string'||value.length>2048||/[\u0000-\u0020\u007f\\]/.test(value))throw new Error('The local report response could not be read.');
  try{const url=new URL(value);if(url.protocol!=='https:'||url.username||url.password||url.port)throw 0;return url.href;}catch{throw new Error('The local report response could not be read.');}
}
export function parseLocalReports(value:unknown,zip:string,limit:number):Page{
  const page=value as Page;
  if(!page||page.zip!==zip||!timestamp(page.asOf)||typeof page.hasMore!=='boolean'||page.submissionMode!=='operator-only'||!Array.isArray(page.reports)||page.reports.length>limit)throw new Error('The local report response could not be read.');
  const seen=new Set<string>();
  const reports=page.reports.map(row=>{
    if(!row||!string(row.id,200)||seen.has(row.id)||!string(row.retailerId,100)||!string(row.retailerName,160)||!string(row.productId,200)||!string(row.title,500)
      ||!['new','open-box','used','refurbished'].includes(row.condition)||!string(row.branchId,200)||!string(row.branchName,240)||!string(row.address,500)||row.zip!==zip
      ||!['found','not-found'].includes(row.outcome)||row.currency!=='USD'||row.priceCents!==null&&!cents(row.priceCents)||row.referencePriceCents!==null&&!cents(row.referencePriceCents)
      ||!Array.isArray(row.priceTerms)||row.priceTerms.length>8||row.priceTerms.some(term=>!string(term,200))
      ||!timestamp(row.observedAt)||!timestamp(row.expiresAt)||!timestamp(row.reviewedAt)||Date.parse(row.expiresAt)<=Date.parse(row.observedAt)
      ||Date.parse(row.reviewedAt)<Date.parse(row.observedAt)||Date.parse(row.observedAt)>Date.parse(page.asOf)||Date.parse(row.reviewedAt)>Date.parse(page.asOf)
      ||row.aisle!==null&&!string(row.aisle,200))throw new Error('The local report response could not be read.');
    seen.add(row.id);
    return {id:row.id,retailerId:row.retailerId,retailerName:row.retailerName,productId:row.productId,title:row.title,productUrl:productLink(row.productUrl),condition:row.condition,
      branchId:row.branchId,branchName:row.branchName,address:row.address,zip:row.zip,outcome:row.outcome,priceCents:row.priceCents,referencePriceCents:row.referencePriceCents,priceTerms:row.priceTerms.map(term=>term.trim()),currency:row.currency,
      observedAt:row.observedAt,expiresAt:row.expiresAt,reviewedAt:row.reviewedAt,aisle:row.aisle};
  });
  return {reports,zip,asOf:page.asOf,hasMore:page.hasMore,submissionMode:'operator-only'};
}
async function readJson(response:Response,signal:AbortSignal):Promise<unknown>{
  if(!/^(?:application\/json)(?:\s*;|$)/i.test(response.headers.get('Content-Type')||''))throw new Error('The local report response could not be read.');
  const reader=response.body?.getReader();if(!reader)throw new Error('The local report response was empty.');
  const decoder=new TextDecoder('utf-8',{fatal:true});let bytes=0,text='';
  const cancel=()=>{void reader.cancel(signal.reason).catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});
  try{while(true){signal.throwIfAborted();const row=await reader.read();signal.throwIfAborted();if(row.done)break;bytes+=row.value.byteLength;if(bytes>MAX_BYTES)throw new Error('The local report response was too large.');text+=decoder.decode(row.value,{stream:true});}text+=decoder.decode();return JSON.parse(text);}
  finally{signal.removeEventListener('abort',cancel);void reader.cancel().catch(()=>{});}
}
function retryDeadline(response:Response):number{
  if(response.status!==429&&response.status!==503)return 0;
  const value=response.headers.get('Retry-After')?.trim(),now=Date.now();
  const deadline=value&&/^\d+$/.test(value)?now+Number(value)*1000:value?Date.parse(value):NaN;
  return Number.isSafeInteger(deadline)?Math.max(now+1000,deadline):now+3000;
}
const money=(value:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(value/100);
const date=(value:string)=>new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value));

export default function LocalEvidencePanel({zip}:{zip?:string}){
  const selectedZip=typeof zip==='string'&&/^\d{5}$/.test(zip)?zip:'';
  const [choice,setChoice]=useState({zip:selectedZip,limit:10}),[retry,setRetry]=useState(0),[now,setNow]=useState(Date.now);
  const limit=choice.zip===selectedZip?choice.limit:10,key=JSON.stringify([selectedZip,limit,retry]);
  const [snapshot,setSnapshot]=useState<Snapshot>({key:'',status:'loading',page:null,error:''});
  const revision=useRef(0),retryAfter=useRef(0);
  useEffect(()=>{
    const generation=++revision.current,controller=new AbortController();let active=true;
    const current=()=>active&&revision.current===generation;
    if(!selectedZip)return()=>{active=false;};
    if(Date.now()<retryAfter.current){setSnapshot({key,status:'error',page:null,error:'Local reports asked us to wait before another check.'});setNow(Date.now());return()=>{active=false;};}
    setSnapshot({key,status:'loading',page:null,error:''});
    let cancel:()=>void=()=>{};
    const aborted=new Promise<never>((_,reject)=>{cancel=()=>reject(controller.signal.reason||new Error('Local report request cancelled.'));controller.signal.addEventListener('abort',cancel,{once:true});});
    const timer=setTimeout(()=>controller.abort(new Error('The local report check timed out. Try again.')),DEADLINE);
    const read=async()=>{const params=new URLSearchParams({zip:selectedZip,limit:String(limit)});const response=await fetch(`/api/local-reports?${params}`,{signal:controller.signal,cache:'no-store'});retryAfter.current=Math.max(retryAfter.current,retryDeadline(response));controller.signal.throwIfAborted();const body=await readJson(response,controller.signal);if(!response.ok)throw new Error(body&&typeof body==='object'&&string((body as {error?:unknown}).error,300)?(body as {error:string}).error:'Local reports are unavailable. Try again.');return parseLocalReports(body,selectedZip,limit);};
    void Promise.race([read(),aborted]).then(page=>{if(current()){setSnapshot({key,status:'ready',page,error:''});setNow(Date.now());}}).catch(error=>{if(current()){setSnapshot({key,status:'error',page:null,error:error instanceof Error?error.message:'Local reports are unavailable. Try again.'});setNow(Date.now());}}).finally(()=>{clearTimeout(timer);controller.signal.removeEventListener('abort',cancel);});
    return()=>{active=false;clearTimeout(timer);controller.abort();controller.signal.removeEventListener('abort',cancel);};
  },[key,selectedZip,limit]);
  const state=snapshot.key===key?snapshot:{key,status:'loading' as const,page:null,error:''};
  const reports=state.page?.reports.filter(row=>Date.parse(row.expiresAt)>now)||[];
  const waitUntil=retryAfter.current,retryWait=Math.max(0,Math.ceil((waitUntil-now)/1000));
  useEffect(()=>{
    const visible=()=>{if(!document.hidden)setNow(Date.now());};document.addEventListener('visibilitychange',visible);
    const deadlines=[...(state.page?.reports.map(row=>Date.parse(row.expiresAt)).filter(value=>value>now)||[]),...(retryAfter.current>now?[Math.min(retryAfter.current,now+1000)]:[])];
    const timer=deadlines.length?setTimeout(()=>setNow(Date.now()),Math.max(1,Math.min(...deadlines)-Date.now())):null;
    return()=>{document.removeEventListener('visibilitychange',visible);if(timer!==null)clearTimeout(timer);};
  },[state.page,now,waitUntil]);
  return <section className="local-evidence" aria-label="Reviewed local reports">
    <div className="local-evidence-heading"><MapPin size={19} aria-hidden="true"/><h3>Reviewed local reports</h3></div>
    <p className="local-evidence-intro">Dated observations at specific branches. Review does not confirm today’s price or stock.</p>
    {!selectedZip?<p className="local-evidence-state">Choose a five-digit ZIP to see local reports. Mapped nearby stores remain available separately.</p>:<>
      <p className="local-evidence-scope">Reports for ZIP <strong>{selectedZip}</strong>. Map radius and category filters do not change this list.</p>
      {state.status==='loading'&&<p className="local-evidence-state" role="status">Loading reviewed reports for ZIP {selectedZip}…</p>}
      {state.status==='error'&&<div className="local-evidence-error" role="alert"><p>{state.error}</p><button type="button" disabled={retryWait>0} onClick={()=>setRetry(value=>value+1)}><RefreshCw size={16}/>{retryWait?`Try again in ${retryWait}s`:'Try again'}</button></div>}
      {state.status==='ready'&&<>
        <p className="local-evidence-state" role="status">{reports.length?`${reports.length} unexpired ${reports.length===1?'report':'reports'} in this snapshot`:`No unexpired reviewed reports for ZIP ${selectedZip}. This does not mean there are no local deals or stock.`}</p>
        <ul className="local-evidence-list">{reports.map(report=><li key={report.id}><article>
          <div className="local-evidence-tags"><span>{report.retailerName}</span><span>{report.outcome==='found'?'Reported found':'Reported not found'}</span><span>{report.condition.replace('-',' ')}</span></div>
          <h4>{report.title}</h4>
          {report.outcome==='found'?<div className="local-evidence-price"><span>Reported price</span><strong>{report.priceCents===null?'Price not recorded':money(report.priceCents)}</strong>{report.priceCents!==null&&report.referencePriceCents!==null&&report.referencePriceCents>report.priceCents&&<span>Reported comparison: <s>{money(report.referencePriceCents)}</s></span>}</div>:<p className="local-evidence-not-found">The item was reported not found at the observation time. This does not establish current inventory.</p>}
          {report.outcome==='found'&&report.priceTerms.length>0&&<div className="local-evidence-terms"><strong>Reported price requirements</strong><ul>{report.priceTerms.map((term,index)=><li key={index}>{term}</li>)}</ul></div>}
          <div className="local-evidence-branch"><strong>{report.branchName}</strong><p>{report.address} · ZIP {report.zip}</p><p>Branch reference: {report.branchId}</p></div>
          <dl><div><dt>Product reference</dt><dd>{report.productId}</dd></div><div><dt>Observed</dt><dd><time dateTime={report.observedAt}>{date(report.observedAt)}</time></dd></div>{report.aisle&&<div><dt>Reported aisle</dt><dd>{report.aisle}</dd></div>}<div><dt>Reviewed</dt><dd><time dateTime={report.reviewedAt}>{date(report.reviewedAt)}</time></dd></div><div><dt>Shown as recent until</dt><dd><time dateTime={report.expiresAt}>{date(report.expiresAt)}</time></dd></div></dl>
          {report.productUrl&&<a className="local-evidence-product" href={report.productUrl} target="_blank" rel="noopener noreferrer">Product page <ArrowUpRight size={16}/></a>}
        </article></li>)}</ul>
        {state.page?.hasMore&&limit===10?<button className="local-evidence-more" type="button" onClick={()=>setChoice({zip:selectedZip,limit:20})}>Show up to 20 reports</button>:state.page?.hasMore&&<p className="local-evidence-note">Showing up to 20 reports from this check. Other reports may exist for this ZIP.</p>}
        <div className="local-evidence-footer"><button type="button" disabled={retryWait>0} onClick={()=>setRetry(value=>value+1)}><RefreshCw size={16}/>Check reports again</button>{state.page&&<p>Snapshot <time dateTime={state.page.asOf}>{date(state.page.asOf)}</time></p>}</div>
      </>}
    </>}
    <p className="local-evidence-note">Public submissions are not open yet. These reports are separate from mapped places and the store’s online offers.</p>
  </section>;
}
