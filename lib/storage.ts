import { env } from "cloudflare:workers";
import {retailCategory} from "./retailer-core";
import type { Deal } from "./catalog";
import {buildPublicCollectorCompletion,publicCollectorCompletionWon,DB_NOW_SQL} from "./public-collector-atomic.mjs";
import {publicLeaseKey,type PublicLease} from "./public-collector";
import {buildPromotionCollectorBegin,buildHostedPromotionCompletion} from './promotion-collector-atomic.mjs';
import {buildHostedDiscoveryCompletion,DISCOVERY_RECORDS_SQL,decodeDiscoveryRecords,type DiscoveryCompletion} from './discovery-collector-atomic';
import {OFFICIAL_DISCOVERY_KIND} from './official-coupon-discoveries';
import type {RetailerPromotionFeed} from './retailer-promotions';
import type {ScanStatus} from "./scanner";
import {SOURCE_SUMMARIES_SQL,PUBLISHER_EXPIRIES_SQL,publisherExpiryValues,type PublisherExpiries} from "./catalog-records";
import {historySeriesKey} from "./price-history-key.mjs";
import {emptyHistory,presentHistory,HISTORY_WINDOW_MS,type PriceHistory,type HistorySeries,type HistoryPoint} from "./price-history";
export function config(): Record<string,string|undefined> { return { ...process.env, ...env } as unknown as Record<string,string|undefined>; }
function db() { const binding = (env as unknown as {DB?: D1Database}).DB; if (!binding) throw new Error("Persistent storage is not connected"); return binding; }
function supabase() { const c=config(); return c.SUPABASE_URL && c.SUPABASE_SERVICE_ROLE_KEY ? {url:c.SUPABASE_URL.replace(/\/$/,""), key:c.SUPABASE_SERVICE_ROLE_KEY} : null; }
async function rpc<T>(name:string,body:unknown,range?:string):Promise<T> { const s=supabase()!; const r=await fetch(`${s.url}/rest/v1/rpc/${name}`,{method:"POST",headers:{apikey:s.key,Authorization:`Bearer ${s.key}`,"Content-Type":"application/json",...(range?{"Range":range,"Range-Unit":"items"}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)}); if(!r.ok)throw new Error(`Database operation failed (${r.status})`);return r.json(); }
export function storageName(){return supabase()?"Supabase":"D1";}
async function readSupabaseDeals(now:number){
  type Row={data:string;first_seen:string;id:string;expires_at?:number};
  const rows:Row[]=[];let before:{firstSeen:string;id:string}|null=null;
  for(;;){
    const page:Row[]=await rpc<Row[]>("pd_read_deals_page",{p_now:now,p_before_first_seen:before?.firstSeen??null,p_before_id:before?.id??null,p_limit:1000});
    rows.push(...page);if(page.length<1000)break;
    const last:Row=page.at(-1)!,next:{firstSeen:string;id:string}={firstSeen:last.first_seen,id:last.id};
    if(!next.id||before?.firstSeen===next.firstSeen&&before?.id===next.id)throw new Error("Catalog cursor did not advance");
    before=next;
  }
  return rows;
}
export async function readDeals():Promise<Deal[]> {
  const now=Date.now();
  const rows = supabase()?await readSupabaseDeals(now):(await db().prepare("SELECT data,first_seen,expires_at FROM price_deals WHERE expires_at > ? ORDER BY first_seen DESC,id").bind(now).all<{data:string;first_seen:string;expires_at:number}>()).results;
  const deals=rows.map(row=>{const data=JSON.parse(row.data);const deal={...data,firstSeen:row.first_seen,validUntil:row.expires_at??data.validUntil};return {...deal,category:retailCategory(deal)};}).filter(d=>!d.endsAt||Date.parse(d.endsAt)>now);
  return [...new Map(deals.map(deal=>[deal.id,deal])).values()];
}
export async function readDeal(id:string):Promise<Deal|null>{
  const now=Date.now();
  const row=supabase()?(await rpc<any[]>("pd_get_deal",{p_id:id,p_now:now}))[0]:await db().prepare("SELECT data,first_seen,expires_at FROM price_deals WHERE id=? AND expires_at>?").bind(id,now).first<{data:string;first_seen:string;expires_at:number}>();
  if(!row)return null;
  const data=JSON.parse(row.data);
  const deal={...data,firstSeen:row.first_seen,validUntil:row.expires_at??data.validUntil,category:retailCategory(data)} as Deal;
  return deal.endsAt && !(Date.parse(deal.endsAt)>now)?null:deal;
}
export async function writeDeals(deals:Deal[],ttlMs=2*3600000) {
  if(!deals.length)return;
  const now=Date.now();
  const rows=deals.map(d=>({id:d.id,data:JSON.stringify(d),first_seen:d.firstSeen,last_seen:new Date(now).toISOString(),expires_at:Math.min(now+ttlMs,Date.parse(d.lastChecked)+ttlMs,d.endsAt?Date.parse(d.endsAt):Infinity)}));
  if(supabase()){await rpc("pd_write_deals",{p_rows:rows});return;}
  for(let i=0;i<rows.length;i+=60) await db().batch(rows.slice(i,i+60).map(r=>db().prepare("INSERT INTO price_deals(id,data,first_seen,last_seen,expires_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=json_set(excluded.data,'$.priceChangedAt',CASE WHEN json_extract(price_deals.data,'$.price')<>json_extract(excluded.data,'$.price') OR price_deals.expires_at<=unixepoch()*1000 THEN excluded.last_seen ELSE COALESCE(json_extract(price_deals.data,'$.priceChangedAt'),price_deals.first_seen) END),last_seen=excluded.last_seen,expires_at=excluded.expires_at").bind(r.id,r.data,r.first_seen,r.last_seen,r.expires_at)));
}
export async function readPriceHistory(deal:Deal):Promise<PriceHistory>{
  const key=historySeriesKey(deal),observedAt=Date.parse(deal.lastChecked),priceCents=Math.round(deal.price*100),now=Date.now();
  if(!key||!Number.isSafeInteger(observedAt)||!Number.isSafeInteger(priceCents))return emptyHistory("unavailable");
  if(supabase()){
    const result=await rpc<{series:HistorySeries|null;points:HistoryPoint[]}>("pd_read_price_history",{p_id:deal.id,p_series_key:key,p_observed_through:observedAt,p_price_cents:priceCents,p_now:now});
    return presentHistory(deal,result.series,result.points,now);
  }
  const series=await db().prepare("SELECT s.series_key,s.last_observed_at,s.last_recorded_at,s.last_price_cents FROM price_history_input_v1 v JOIN price_history_series s ON s.series_key=v.series_key WHERE v.deal_id=? AND v.series_key=? AND v.observed_at=? AND v.price_cents=? AND s.last_observed_at=v.observed_at AND s.last_price_cents=v.price_cents").bind(deal.id,key,observedAt,priceCents).first<HistorySeries>();
  if(!series)return emptyHistory();
  const rows=await db().prepare("SELECT observed_at,recorded_at,price_cents FROM (SELECT observed_at,recorded_at,price_cents FROM price_history_points WHERE series_key=? AND observed_at>=? AND observed_at<=? ORDER BY observed_at DESC LIMIT 120) ORDER BY observed_at ASC").bind(key,now-HISTORY_WINDOW_MS,observedAt).all<HistoryPoint>();
  return presentHistory(deal,series,rows.results,now);
}
export async function getRecord<T>(key:string):Promise<T|null> {
  if(supabase())return rpc<T|null>("pd_get_record",{p_key:key,p_now:Date.now()});
  const row=await db().prepare("SELECT value FROM price_records WHERE key=? AND (expires_at IS NULL OR expires_at>?)").bind(key,Date.now()).first<{value:string}>();return row?JSON.parse(row.value):null;
}
export async function putRecord(key:string,kind:string,value:unknown,expiresAt:number|null=null) {
  if(supabase()){await rpc("pd_put_record",{p_key:key,p_kind:kind,p_value:JSON.stringify(value),p_now:Date.now(),p_expires:expiresAt});return;}
  await db().prepare("INSERT INTO price_records(key,kind,value,updated_at,expires_at) VALUES(?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET kind=excluded.kind,value=excluded.value,updated_at=excluded.updated_at,expires_at=excluded.expires_at").bind(key,kind,JSON.stringify(value),Date.now(),expiresAt).run();
}
export async function publishFeedPointer(input:{pointerKey:string;owner:string;id:string;expiresAt:number;deadlineAt:number}):Promise<boolean>{
  const {pointerKey,owner,id,expiresAt,deadlineAt}=input;
  if(!pointerKey.startsWith('feed-v7:latest:')||!owner||!/^[0-9a-f-]{36}$/.test(id)||!Number.isSafeInteger(expiresAt)||!Number.isSafeInteger(deadlineAt))throw new Error('Invalid feed publication');
  // A future Supabase migration must provide an equivalent atomic RPC first.
  if(supabase())throw new Error('Guarded feed publication is unavailable for this storage');
  const lock=pointerKey.replace('feed-v7:latest:','feed-v7:build:');
  const result=await db().prepare(`INSERT INTO price_records(key,kind,value,updated_at,expires_at)
SELECT ?,'feed-pointer',?,${DB_NOW_SQL},? FROM price_locks l
WHERE l.name=? AND l.owner=? AND l.until>${DB_NOW_SQL} AND ?>${DB_NOW_SQL} AND ?>${DB_NOW_SQL}
ON CONFLICT(key) DO UPDATE SET kind=excluded.kind,value=excluded.value,updated_at=excluded.updated_at,expires_at=excluded.expires_at`)
    .bind(pointerKey,JSON.stringify({id,expiresAt}),expiresAt,lock,owner,deadlineAt,expiresAt).run();
  return result.meta.changes===1;
}
export async function listRecords<T>(kind:string):Promise<T[]> {
  if(supabase())return rpc<T[]>("pd_list_records",{p_kind:kind,p_now:Date.now()});
  const rows=await db().prepare("SELECT value FROM price_records WHERE kind=? AND (expires_at IS NULL OR expires_at>?) LIMIT 1000").bind(kind,Date.now()).all<{value:string}>();return rows.results.map(r=>JSON.parse(r.value));
}
export async function readSourceSummaries():Promise<Omit<ScanStatus,'scopeIds'|'cursor'>[]> {
  if(supabase())return (await listRecords<ScanStatus>('source')).map(({scopeIds,cursor,...status})=>status);
  const rows=await db().prepare(SOURCE_SUMMARIES_SQL).bind(Date.now()).all<{value:string}>();
  return rows.results.map(row=>JSON.parse(row.value));
}
export async function readOfficialDiscoveries():Promise<unknown[]> {
  if(supabase())throw new Error('Coupon discovery storage is unavailable');
  const rows=await db().prepare(DISCOVERY_RECORDS_SQL).bind(OFFICIAL_DISCOVERY_KIND,Date.now()).all<{value:string|null}>();
  return decodeDiscoveryRecords(rows.results);
}
export async function readPublisherExpiries():Promise<PublisherExpiries[]> {
  if(supabase())return (await listRecords<{retailerId:string;entries:{validUntil:string}[]}>('publisher-feed'))
    .map(feed=>({retailerId:feed.retailerId,expiries:publisherExpiryValues(feed.entries)}));
  const rows=await db().prepare(PUBLISHER_EXPIRIES_SQL).bind(Date.now()).all<{retailer_id:string;expiries:string}>();
  return rows.results.map(row=>({retailerId:row.retailer_id,expiries:JSON.parse(row.expiries)}));
}
export async function claim(name:string,owner:string,ttl=60000):Promise<boolean> {
  if(supabase())return rpc<boolean>("pd_claim",{p_name:name,p_owner:owner,p_now:Date.now(),p_until:Date.now()+ttl});
  const now=Date.now();const row=await db().prepare("INSERT INTO price_locks(name,owner,until) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET owner=excluded.owner,until=excluded.until WHERE price_locks.until<=? RETURNING name").bind(name,owner,now+ttl,now).first();return !!row;
}
export async function release(name:string,owner:string) {
  if(supabase()){await rpc("pd_release",{p_name:name,p_owner:owner});return;}
  await db().prepare("DELETE FROM price_locks WHERE name=? AND owner=?").bind(name,owner).run();
}
export async function beginPublicCollector(active:PublicLease,expiresAt:number):Promise<boolean>{
  if(active.mode==='promotions-v1'){
    if(supabase())throw new Error('Promotion collector storage is unavailable');
    const batch=buildPromotionCollectorBegin({active,expiresAt,nonce:crypto.randomUUID(),name:active.source==='officedepot'?'Office Depot · Official coupons':active.source==='kohls'?"Kohl's · Official coupons":'JCPenney · Official coupons'});
    return publicCollectorCompletionWon(await db().batch(batch.statements.map(({sql,params})=>db().prepare(sql).bind(...params))),batch.completionIndex);
  }
  if(supabase())return rpc<boolean>("pd_begin_public_collector",{p_source:active.source,p_lease:active.lease,p_value:JSON.stringify(active),p_expires:expiresAt});
  const result=await db().prepare(`INSERT INTO price_records(key,kind,value,updated_at,expires_at)
SELECT ?,'private',?,${DB_NOW_SQL},MIN(?,l.until) FROM price_locks l
WHERE l.name=? AND l.owner=? AND l.until>${DB_NOW_SQL} AND ?>${DB_NOW_SQL}
ON CONFLICT(key) DO UPDATE SET kind=excluded.kind,value=excluded.value,updated_at=excluded.updated_at,expires_at=excluded.expires_at`).bind(publicLeaseKey(active.source),JSON.stringify(active),expiresAt,`scanner:${active.source}`,active.lease,expiresAt).run();
  return result.meta.changes===1;
}
export async function completePublicCollector(input:{source:string;lease:string;now:number;ttlMs:number;deals:Deal[];withdrawIds:string[];status:ScanStatus;revision:string;mode?:PublicLease['mode'];promotionFeed?:RetailerPromotionFeed}):Promise<boolean>{
  const {statements,completionIndex}=buildPublicCollectorCompletion(input);
  if(supabase()){
    if(input.mode==='promotions-v1'||input.promotionFeed)throw new Error('Promotion collector storage is unavailable');
    const rows=input.deals.map(d=>({id:d.id,data:JSON.stringify(d),first_seen:d.firstSeen,last_seen:new Date(input.now).toISOString(),expires_at:Math.min(input.now+input.ttlMs,Date.parse(d.lastChecked)+input.ttlMs,d.endsAt?Date.parse(d.endsAt):Infinity)}));
    return rpc<boolean>("pd_complete_public_collector",{p_source:input.source,p_lease:input.lease,p_rows:rows,p_withdraw_ids:input.withdrawIds,p_status:input.status,p_revision:input.revision});
  }
  const results=await db().batch(statements.map(({sql,params})=>db().prepare(sql).bind(...params)));
  return publicCollectorCompletionWon(results,completionIndex);
}
export async function completeHostedPromotion(input:{source:string;owner:string;revision:string;status:ScanStatus;promotionFeed?:RetailerPromotionFeed}):Promise<boolean>{
  if(supabase())throw new Error('Promotion collector storage is unavailable');
  const batch=buildHostedPromotionCompletion(input);
  return publicCollectorCompletionWon(await db().batch(batch.statements.map(({sql,params})=>db().prepare(sql).bind(...params))),batch.completionIndex);
}
export async function completeHostedDiscoveries(input:DiscoveryCompletion):Promise<boolean>{
  if(supabase())throw new Error('Coupon discovery storage is unavailable');
  const batch=buildHostedDiscoveryCompletion(input);
  return publicCollectorCompletionWon(await db().batch(batch.statements.map(({sql,params})=>db().prepare(sql).bind(...params))),batch.completionIndex);
}
export async function consumeLimit(key:string,max:number,windowMs:number):Promise<boolean> {
  const now=Date.now();
  if(supabase())return rpc<boolean>("pd_consume_limit",{p_key:key,p_max:max,p_now:now,p_expires:now+windowMs});
  const row=await db().prepare("INSERT INTO price_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN price_limits.expires_at<=? THEN 1 ELSE price_limits.count+1 END,expires_at=CASE WHEN price_limits.expires_at<=? THEN excluded.expires_at ELSE price_limits.expires_at END WHERE price_limits.expires_at<=? OR price_limits.count<? RETURNING count").bind(key,now+windowMs,now,now,now,max).first();return !!row;
}
export async function cleanup() {
  if(supabase()){await rpc("pd_cleanup",{p_now:Date.now()});return;}
  const now=Date.now();await db().batch([db().prepare("DELETE FROM price_deals WHERE expires_at<?").bind(now-48*3600000),db().prepare("DELETE FROM price_limits WHERE expires_at<?").bind(now),db().prepare("DELETE FROM price_locks WHERE until<?").bind(now),db().prepare("DELETE FROM price_history_points WHERE id IN (SELECT id FROM price_history_points WHERE observed_at<? ORDER BY observed_at LIMIT 5000)").bind(now-HISTORY_WINDOW_MS),db().prepare("DELETE FROM price_history_series WHERE series_key IN (SELECT series_key FROM price_history_series WHERE last_recorded_at<? ORDER BY last_recorded_at LIMIT 1000)").bind(now-HISTORY_WINDOW_MS)]);
}
export async function cleanupRecords(){
  if(supabase())return;
  const started=Date.now();let rows=0,passes=0,budgetExhausted=false;
  for(;passes<4;){
    const result=await db().prepare("DELETE FROM price_records WHERE key IN (SELECT key FROM price_records WHERE expires_at IS NOT NULL AND expires_at<? ORDER BY expires_at,key LIMIT 8)").bind(Date.now()).run();
    rows+=result.meta.changes;passes++;
    // Separate small transactions let reads proceed between large blob removals.
    budgetExhausted=result.meta.changes===8&&Date.now()-started>=1000;
    if(result.meta.changes<8||budgetExhausted)break;
  }
  if(rows||Date.now()-started>=1000)console.info('record_cleanup',{v:1,rows,passes,wallMs:Date.now()-started,budgetExhausted});
}
export async function withdrawDeals(ids:string[]) {
  if(!ids.length)return;
  if(supabase()){await rpc("pd_withdraw_deals",{p_ids:ids,p_now:Date.now()});return;}
  for(let i=0;i<ids.length;i+=80)await db().prepare(`UPDATE price_deals SET expires_at=? WHERE id IN (${ids.slice(i,i+80).map(()=>"?").join(",")})`).bind(Date.now(),...ids.slice(i,i+80)).run();
}
export async function readWatchedDeals(source:string,before:number):Promise<Deal[]> {
  const rows=supabase()?await rpc<any[]>("pd_watch_deals",{p_source:source,p_before:before,p_now:Date.now()}):(await db().prepare("SELECT data,first_seen FROM price_deals WHERE expires_at>? AND json_extract(data,'$.source')=? AND json_extract(data,'$.lastChecked')<? ORDER BY json_extract(data,'$.lastChecked') ASC LIMIT 100").bind(Date.now(),source,new Date(before).toISOString()).all<{data:string;first_seen:string}>()).results;
  return rows.map(row=>({...JSON.parse(row.data),firstSeen:row.first_seen}));
}
