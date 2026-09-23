import { fastSource, pennySource, validScanLane, type ScanLane } from "./scan-lanes";
import { getProviders, validDeal, SourceError, bestbuyRefresh } from "./providers";
import { claim, release, config, getRecord, putRecord, writeDeals, readSourceSummaries, readPublisherExpiries, readDeals, storageName, cleanup, cleanupRecords, withdrawDeals, consumeLimit, readWatchedDeals,completeHostedPromotion,completeHostedDiscoveries } from "./storage";
import type { Catalog, SourceStatus } from "./catalog";
import {collectorPublicStatus} from "./public-collector";
import {publicImages} from "./public-images";
import {canRetryHarborRuntimeFix,HARBOR_COLLECTOR_REVISION} from './harborfreight-coupons';
export type ScanStatus = SourceStatus & {nextCheck:number; failures:number; lastSuccess?:string; cursor?:string; scopeIds?:string[];collectorRevision?:string;};
export async function revision(){return (await getRecord<{value:string}>("catalog:revision"))?.value||"initial";}
export async function changed(){await putRecord("catalog:revision","system",{value:crypto.randomUUID()});}
export async function scan(lane:ScanLane="all") {
  if(!validScanLane(lane))throw new Error("Invalid scan lane");
  const owner=crypto.randomUUID(), settings=config();
  const isFast=(id:string)=>fastSource(id,!!settings.KEEPA_API_KEY,!!settings.BESTBUY_API_KEY);
  // Keep priority sources in heavy as a rollout/failure fallback for older
  // schedulers. Shared source leases and due times prevent duplicate requests.
  const providers=getProviders(settings).filter(p=>lane==="all"||(lane==="penny"?pennySource(p.id):lane==="fast"?isFast(p.id):!isFast(p.id)));
  const results:ScanStatus[]=[];
  // One projected schedule read avoids a database request for every sleeping store.
  // Due sources still reload their full state before and after taking their lease.
  const schedule=new Map((await readSourceSummaries()).map(status=>[status.id,status]));
  // Keep large HTML parse jobs from exhausting a 128 MB Worker. Independent lightweight APIs run concurrently.
  const execute=async(p:ReturnType<typeof getProviders>[number])=>{
    let old:ScanStatus|undefined=schedule.get(p.id);
    if(p.external){if(old)results.push(old);return;}
    if(!p.configured){const status:ScanStatus={id:p.id,name:p.name,state:"needs-key",count:0,checkedAt:null,message:p.setup||"Connection required",nextCheck:Date.now()+60000,failures:0};if(!old||old.state!=="needs-key")await putRecord(`source:${p.id}`,"source",status);results.push(status);return;}
    if(old&&old.nextCheck>Date.now()&&!canRetryHarborRuntimeFix(old)){results.push(old);return;}
    old=await getRecord<ScanStatus>(`source:${p.id}`)??undefined;
    if(old&&old.nextCheck>Date.now()&&!canRetryHarborRuntimeFix(old)){results.push(old);return;}
    if(!await claim(`scanner:${p.id}`,owner,90000)){if(old)results.push(old);return;}
    const started=Date.now();
    const fencedPromotion=['officedepot','jcpenney','kohls'].includes(p.id)&&storageName()==='D1';
    const fencedDiscovery=p.id==='harborfreight';
    const finishDiscovery=async(status:ScanStatus,discoveryFeeds?:import('./official-coupon-discoveries').OfficialDiscoveryFeed[])=>{
      status={...status,collectorRevision:HARBOR_COLLECTOR_REVISION};
      const won=await completeHostedDiscoveries({source:p.id,owner,revision:crypto.randomUUID(),status,discoveryFeeds});
      const stored=won?status:await getRecord<ScanStatus>(`source:${p.id}`);if(stored)results.push(stored);
    };
    const finishPromotion=async(status:ScanStatus,promotionFeed?:import('./retailer-promotions').RetailerPromotionFeed)=>{
      const won=await completeHostedPromotion({source:p.id,owner,revision:crypto.randomUUID(),status,promotionFeed});
      const stored=won?status:await getRecord<ScanStatus>(`source:${p.id}`);if(stored)results.push(stored);
    };
    try {
      old=await getRecord<ScanStatus>(`source:${p.id}`)??undefined;
      if(old&&old.nextCheck>Date.now()&&!canRetryHarborRuntimeFix(old)){results.push(old);return;}
      if(p.id.startsWith('dealnews-')){
        const pause=await getRecord<{until:number}>('publisher:dealnews:cooldown');
        if(pause&&pause.until>Date.now()||!await consumeLimit('publisher:dealnews:minute',10,60000)){
          const until=Math.max(Date.now()+60000,pause?.until||0);
          const waiting:ScanStatus={...old,id:p.id,name:p.name,state:old?.state||'pending',count:old?.count||0,checkedAt:old?.checkedAt||null,message:old?.message||'Publisher feed queued for a scheduled check',nextCheck:until,failures:old?.failures||0};
          await putRecord(`source:${p.id}`,'source',waiting);results.push(waiting);return;
        }
      }
      if(p.id==="bestbuy"&&settings.BESTBUY_API_KEY&&!await consumeLimit(`source-budget:bestbuy:${new Date().toISOString().slice(0,10)}`,50000,86400000))throw new SourceError("Daily source allowance reached",86400000);
      const resumeCursor=p.id==="bestbuy"&&(!old?.lastSuccess||Date.now()-Date.parse(old.lastSuccess)>3600000)?undefined:old?.cursor;
      const output=await p.run(resumeCursor);
      const batch=Array.isArray(output)?{deals:output}:output;
      if(p.id==="bestbuy"&&settings.BESTBUY_API_KEY){
        const watched=(await readWatchedDeals("bestbuy",Date.now()-300000)).map(d=>d.id.slice("bestbuy-".length));
        if(watched.length){
          if(!await consumeLimit(`source-budget:bestbuy:${new Date().toISOString().slice(0,10)}`,50000,86400000))throw new SourceError("Daily source allowance reached",86400000);
          const refreshed=await bestbuyRefresh(settings.BESTBUY_API_KEY,watched);
          batch.deals=[...new Map([...batch.deals,...refreshed.deals].map(d=>[d.id,d])).values()].filter(d=>!refreshed.withdraw.includes(d.id));
          batch.withdraw=[...(batch.withdraw||[]),...refreshed.withdraw].filter(id=>!refreshed.deals.some(d=>d.id===id));
        }
      }
      const deals=batch.deals.filter(validDeal);
      const successfulAt=new Date().toISOString();
      if(fencedDiscovery){
        if(!batch.discoveryFeeds?.length||batch.deals.length||batch.withdraw||batch.productObservations||batch.publisherFeed||batch.promotionFeed||batch.cursor)throw new Error('Invalid official coupon discovery batch');
        const status:ScanStatus={id:p.id,name:p.name,state:'live',count:0,checkedAt:successfulAt,lastSuccess:successfulAt,message:batch.message||'Official coupons checked · read source conditions',durationMs:Date.now()-started,nextCheck:Date.now()+p.intervalMs,failures:0};
        await finishDiscovery(status,batch.discoveryFeeds);return;
      }
      if(batch.discoveryFeeds)throw new Error('Coupon discoveries require their dedicated source');
      if(fencedPromotion){
        if(!batch.promotionFeed||deals.length||batch.withdraw?.length||batch.productObservations||batch.publisherFeed)throw new Error('Invalid official coupon batch');
        const status:ScanStatus={id:p.id,name:p.name,state:'live',count:0,checkedAt:successfulAt,lastSuccess:successfulAt,message:batch.message||`${batch.promotionFeed.entries.length} official coupons checked · terms apply`,durationMs:Date.now()-started,nextCheck:Date.now()+p.intervalMs,failures:0};
        await finishPromotion(status,batch.promotionFeed);return;
      }
      if(batch.productObservations){const {writeProductObservations}=await import('./product-repository');await writeProductObservations(batch.productObservations);}
      if(batch.publisherFeed)await putRecord(`publisher-feed:${batch.publisherFeed.retailerId}`,'publisher-feed',batch.publisherFeed,Date.parse(batch.publisherFeed.observedAt)+1800000);
      if(batch.promotionFeed)await putRecord(`retailer-promotions:${batch.promotionFeed.retailerId}`,'retailer-promotions',batch.promotionFeed,Date.parse(batch.promotionFeed.observedAt)+1800000);
      await writeDeals(deals,p.ttlMs??(p.id==="bestbuy"?3600000:p.id==="amazon"&&config().KEEPA_API_KEY?12*3600000:Math.max(p.intervalMs*3,180000)));
      if(batch.withdraw?.length)await withdrawDeals(batch.withdraw);
      // Scope snapshots describe only this discovery feed. Removed cards are withdrawn; paged catalogs use explicit product observations.
      if(batch.snapshot!==false&&!batch.cursor&&old?.scopeIds)await withdrawDeals(old.scopeIds.filter(id=>!deals.some(d=>d.id===id)));
      const status:ScanStatus={id:p.id,name:p.name,state:"live",count:deals.length,...(batch.publisherFeed?{reportCount:batch.publisherFeed.entries.length}:{}),checkedAt:successfulAt,lastSuccess:successfulAt,message:batch.message||(deals.length?"Source responding":"No matching offers at this check"),durationMs:Date.now()-started,nextCheck:Date.now()+(batch.intervalMs??p.intervalMs),failures:0,cursor:batch.cursor,scopeIds:batch.cursor?undefined:batch.snapshot===false?[...new Set([...(old?.scopeIds||[]),...deals.map(d=>d.id)])]:deals.map(d=>d.id)};
      await putRecord(`source:${p.id}`,"source",status);await changed();results.push(status);
    } catch(error) {
      if(p.id.startsWith('dealnews-')&&error instanceof SourceError&&[403,429,503].includes(error.status||0)){
        const previous=await getRecord<{until:number}>('publisher:dealnews:cooldown');
        const until=Math.max(previous?.until||0,Date.now()+Math.max(error.retryAfterMs,error.status===403?1800000:600000));
        await putRecord('publisher:dealnews:cooldown','system',{until},until);
      }
      const failures=(old?.failures||0)+1;
      const status:ScanStatus={...old,id:p.id,name:p.name,state:"error",count:old?.count||0,checkedAt:new Date().toISOString(),message:error instanceof Error?error.message:"Source unavailable",durationMs:Date.now()-started,nextCheck:Date.now()+Math.max(error instanceof SourceError?error.retryAfterMs:0,Math.min(30*60000,p.intervalMs*2**Math.min(failures,4))),failures,cursor:error instanceof SourceError&&error.nextCursor!==undefined?error.nextCursor:old?.cursor};
      if(fencedDiscovery){await finishDiscovery({...status,count:0});return;}
      if(fencedPromotion){await finishPromotion(status);return;}
      await putRecord(`source:${p.id}`,"source",status);await changed();results.push(status);
    } finally {await release(`scanner:${p.id}`,owner);}
  };
  const heavy=providers.filter(p=>!isFast(p.id)).map(p=>{const status=schedule.get(p.id);return {p,next:canRetryHarborRuntimeFix(status)?0:status?.nextCheck||0};});
  // A full local invocation also starts penny-capable sources first. Scheduled
  // runners use the independent penny lane so unrelated HTML cannot hold it up.
  heavy.sort((a,b)=>Number(pennySource(b.p.id))-Number(pennySource(a.p.id))||a.next-b.next);let remainingNext=Date.now()+30000;
  await Promise.all([
    Promise.all(providers.filter(p=>isFast(p.id)).map(execute)),
    (async()=>{const began=Date.now();for(let i=0;i<heavy.length;i++){if(Date.now()-began>20000){remainingNext=Math.min(remainingNext,...heavy.slice(i).map(x=>x.next));break;}await execute(heavy[i].p);}})()
  ]);
  await putRecord("scanner:heartbeat","system",{at:new Date().toISOString()});
  if((lane==="all"||lane==="heavy")&&storageName()==='D1'&&await claim('cleanup:records',owner,30000))await cleanupRecords();
  if((lane==="all"||lane==="heavy")&&await claim("cleanup",owner,3600000)){await cleanup();const {cleanupProducts}=await import('./product-repository');await cleanupProducts();}
  const scheduled=results.filter(s=>providers.some(p=>p.id===s.id&&p.configured&&!p.external));
  return {sources:results.map(({scopeIds,cursor,...s})=>s),nextCheck:Math.max(Date.now(),Math.min(remainingNext,Date.now()+30000,...scheduled.map(s=>s.nextCheck)))};
}
export async function catalog(signal?:AbortSignal):Promise<Catalog> {
  signal?.throwIfAborted();
  const reads=await Promise.allSettled([readDeals(),readSourceSummaries(),getRecord<{at:string}>("scanner:heartbeat"),readPublisherExpiries()] as const);
  // Keep ownership of every started read even when one sibling fails first.
  signal?.throwIfAborted();
  const [storedDeals,sources,heartbeat,publisherFeeds]=reads.map(result=>{if(result.status==='rejected')throw result.reason;return result.value;}) as [Awaited<ReturnType<typeof readDeals>>,Awaited<ReturnType<typeof readSourceSummaries>>,{at:string}|null,Awaited<ReturnType<typeof readPublisherExpiries>>];
  const settings=config(),imagesAllowed=new Set((settings.IMAGE_SOURCE_PERMISSIONS||"").split(",").map(s=>s.trim()));
  const deals=storedDeals.map(d=>publicImages(d,imagesAllowed));
  const now=Date.now(),dealCounts=new Map<string,number>(),sourceById=new Map<string,typeof sources[number]>(),reportCounts=new Map<string,number>();
  for(const deal of deals)dealCounts.set(deal.source,(dealCounts.get(deal.source)||0)+1);
  for(const source of sources)if(!sourceById.has(source.id))sourceById.set(source.id,source);
  for(const feed of publisherFeeds)if(!reportCounts.has(feed.retailerId))reportCounts.set(feed.retailerId,feed.expiries.filter(until=>until!==null&&Date.parse(until)>now).length);
  const ordered=getProviders(settings).map(p=>{
    const s=sourceById.get(p.id);
    if(!p.configured&&!p.external)return {id:p.id,name:p.name,state:"needs-key",count:0,checkedAt:null,message:p.setup||"Connection required"} as SourceStatus;
    if(!s)return {id:p.id,name:p.name,state:p.configured?"pending":"needs-key",count:0,checkedAt:null,message:p.configured?"Waiting for first scan":p.setup||"Connection required"} as SourceStatus;
    return collectorPublicStatus({...s,name:p.name,count:dealCounts.get(p.id)||0,...(p.id.startsWith('dealnews-')?{reportCount:reportCounts.get(p.id.slice('dealnews-'.length))||0}:{})},!!p.external,now);
  });
  const checked=sources.map(s=>s.lastSuccess|| (s.state==="live"?s.checkedAt:null)).filter(Boolean).sort();
  return {deals,sources:ordered,updatedAt:checked.at(-1)||"",storage:storageName(),scanning:!!heartbeat&&now-Date.parse(heartbeat.at)<120000};
}
