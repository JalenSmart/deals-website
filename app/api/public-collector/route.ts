import {authorize,readBoundedText,BodyError} from "../../../lib/security";
import {config,claim,release,getRecord,consumeLimit,beginPublicCollector,completePublicCollector,storageName} from "../../../lib/storage";
import {getProviders} from "../../../lib/providers";
import {validBestBuyPublicCursor} from "../../../lib/bestbuy-public";
import {publicCollectorPayload,externallyCollected,publicLeaseKey,validatePublicBatch,publicFailureDelay,PUBLIC_COLLECTOR_LEASE_MS,type PublicLease} from "../../../lib/public-collector";
import type {ScanStatus} from "../../../lib/scanner";
import {validatePublicPromotions,PROMOTION_RESERVATION_MS} from '../../../lib/public-promotions';
import {PROMOTION_TTL_MS,type RetailerPromotionFeed} from '../../../lib/retailer-promotions';
const reply=(value:unknown,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request:Request){
  const settings=config();
  if(!await authorize(request,settings.PUBLIC_COLLECTOR_TOKEN))return reply({error:"Unauthorized"},401);
  try{
    if(!await consumeLimit("collector:public:ingress",60,60000))return reply({error:"Collector request budget reached"},429);
    let value:unknown;try{value=JSON.parse(await readBoundedText(request.body,1200000));}catch(error){if(error instanceof BodyError)throw error;return reply({error:"Invalid collector payload"},400);}
    const parsed=publicCollectorPayload.safeParse(value);if(!parsed.success)return reply({error:"Invalid collector payload"},400);
    const p=parsed.data,source=p.source;
    const promotion=source!=='bestbuy',mode=promotion?'promotions-v1':'public-v1';
    if(promotion&&storageName()!=='D1')return reply({error:'Promotion collector storage is not configured'},409);
    if(promotion&&p.action==='fail'&&p.error.nextCursor!==undefined)return reply({error:'Promotion jobs do not have product cursors'},400);
    if(!externallyCollected(source,settings))return reply({error:"Source is not assigned to this collector"},409);
    const provider=getProviders({}).find(p=>p.id===source)!;
    const old=await getRecord<ScanStatus>(`source:${source}`);
    if(p.action==="claim"){
      if(old&&old.nextCheck>Date.now())return reply({claimed:false,nextCheck:old.nextCheck});
      const lease=crypto.randomUUID(),started=Date.now(),expiresAt=started+PUBLIC_COLLECTOR_LEASE_MS;
      if(!await claim(`scanner:${source}`,lease,PUBLIC_COLLECTOR_LEASE_MS))return reply({claimed:false,nextCheck:Date.now()+15000});
      try{
        const current=await getRecord<ScanStatus>(`source:${source}`);
        if(current&&current.nextCheck>Date.now()){await release(`scanner:${source}`,lease);return reply({claimed:false,nextCheck:current.nextCheck});}
        const cursor=promotion?undefined:current?.cursor&&validBestBuyPublicCursor(current.cursor)||undefined;
        const active:PublicLease={source,lease,claimedAt:Date.now(),cursor,mode};
        if(!await beginPublicCollector(active,expiresAt)){await release(`scanner:${source}`,lease);return reply({claimed:false,nextCheck:Date.now()+15000});}
        return reply({claimed:true,lease,cursor,mode,expiresAt,...(promotion?{reservedUntil:Date.now()+PROMOTION_RESERVATION_MS}:{})});
      }catch(error){await release(`scanner:${source}`,lease);throw error;}
    }
    const active=await getRecord<PublicLease>(publicLeaseKey(source));
    if(active?.lease!==p.lease||active.source!==source||active.mode!==mode)return reply({error:"Expired collector lease"},409);
    if(active.consumed)return active.completionState===(p.action!=="fail"?"live":"error")?reply({ok:true,alreadyCompleted:true,nextCheck:old?.nextCheck}):reply({error:"Collector job already completed"},409);
    const now=Date.now(),checkedAt=new Date(now).toISOString();let deals:import("../../../lib/catalog").Deal[]=[],status:ScanStatus,promotionFeed:RetailerPromotionFeed|undefined;
    if(p.action==="publish"){
      let normalized;try{normalized=validatePublicBatch(p.batch,active,now);}catch{return reply({error:"Invalid public observations"},400);}
      deals=normalized.deals;
      status={id:source,name:provider.name,state:"live",count:deals.length,checkedAt,lastSuccess:checkedAt,nextCheck:now+provider.intervalMs,failures:0,cursor:normalized.cursor,message:normalized.message,durationMs:now-active.claimedAt};
    }else if(p.action==='publish-promotions'){
      try{promotionFeed=validatePublicPromotions(p.feed,active,now);}catch{return reply({error:'Invalid promotion observations'},400);}
      status={id:source,name:provider.name,state:'live',count:0,checkedAt,lastSuccess:checkedAt,nextCheck:now+provider.intervalMs,failures:0,message:`${promotionFeed.entries.length} official coupons checked · terms apply`,durationMs:now-active.claimedAt};
    }else{
      const failures=Math.min((old?.failures||0)+1,1000),retry=publicFailureDelay(failures,provider.intervalMs,p.error.retryAfterMs,p.error.status);
      const cursor=promotion?undefined:p.error.nextCursor===undefined?old?.cursor:validBestBuyPublicCursor(p.error.nextCursor);
      if(cursor===null)return reply({error:"Invalid recovery cursor"},400);
      status={...old,id:source,name:provider.name,state:"error",count:old?.count||0,checkedAt,nextCheck:now+retry,failures,cursor,message:p.error.status?`Public collector source returned HTTP ${p.error.status}`:"Public collector could not read a usable source response; waiting before retry",durationMs:now-active.claimedAt};
    }
    if(!externallyCollected(source,config()))return reply({error:"Collector assignment changed"},409);
    const won=await completePublicCollector({source,lease:p.lease,now,ttlMs:promotion?PROMOTION_TTL_MS:provider.ttlMs!,deals,withdrawIds:[],status,revision:crypto.randomUUID(),mode,promotionFeed});
    if(!won)return reply({error:"Expired or completed collector lease"},409);
    return reply({ok:true,count:deals.length,...(promotionFeed?{promotionCount:promotionFeed.entries.length}:{}),nextCheck:status.nextCheck});
  }catch(error){return reply({error:error instanceof BodyError?error.message:"Collector temporarily unavailable"},error instanceof BodyError?error.status:503);}
}
