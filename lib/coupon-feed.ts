import {waitUntil} from 'cloudflare:workers';
import {readDeals,getRecord,putRecord,claim,release} from './storage';
import {encodeSnapshot,decodeSnapshot,type EncodedSnapshot} from './feed-codec';
import {projectCouponCandidates,pageCouponCatalog,type CouponCandidateRow} from './coupon-catalog';
import {revision} from './scanner';
import {digest} from './security';

const SHARED_WAIT_MS=2500;
const MAX_LOCAL_FLIGHTS=4;
let memo:{key:string;rows:CouponCandidateRow[]}|null=null;
// Only shared public rows are coalesced; query/contact/account values stay local.
const flights=new Map<string,Promise<CouponCandidateRow[]>>();
function busy(){return new Error('Coupon catalog is refreshing');}
async function cachedRows(key:string,cancelled?:()=>boolean):Promise<CouponCandidateRow[]|null>{
  if(cancelled?.())return null;
  const stored=await getRecord<EncodedSnapshot>(key);
  if(cancelled?.()||!stored)return null;
  let rows:unknown;
  try{rows=await decodeSnapshot(stored);}
  catch{if(cancelled?.())return null;throw new Error('Coupon catalog unavailable');}
  if(cancelled?.())return null;
  if(!Array.isArray(rows))throw new Error('Coupon catalog unavailable');
  return rows as CouponCandidateRow[];
}
async function waitForRows(key:string):Promise<CouponCandidateRow[]|null>{
  let ended=false,timer:ReturnType<typeof setTimeout>|undefined,delayTimer:ReturnType<typeof setTimeout>|undefined;
  let settleDelay:(()=>void)|undefined;
  const delayFor=(ms:number)=>new Promise<void>(resolve=>{
    const finish=()=>{delayTimer=undefined;settleDelay=undefined;resolve();};
    settleDelay=finish;delayTimer=setTimeout(finish,ms);
  });
  const attempts=(async()=>{
    // One immediate recheck closes the claim/read race. Do not repeatedly claim.
    for(const delay of [0,80,160,320,640,1280]){
      if(delay)await delayFor(delay);
      if(ended)return null;
      const rows=await cachedRows(key,()=>ended);
      if(ended)return null;
      if(rows)return rows;
    }
    return null;
  })();
  try{
    return await Promise.race([attempts,new Promise<null>(resolve=>{
      timer=setTimeout(()=>{ended=true;resolve(null);},SHARED_WAIT_MS);
    })]);
  }finally{
    ended=true;
    if(timer!==undefined)clearTimeout(timer);
    if(delayTimer!==undefined)clearTimeout(delayTimer);
    settleDelay?.();
  }
}
async function loadRows(key:string,now:number):Promise<CouponCandidateRow[]>{
  const stored=await cachedRows(key);
  if(stored)return stored;
  const owner=crypto.randomUUID(),lock=`${key}:build`,claimedAt=Date.now();
  if(!await claim(lock,owner,20000)){
    const shared=await waitForRows(key);
    if(!shared)throw busy();
    return shared;
  }
  const leaseCurrent=()=>{if(Date.now()>=claimedAt+20000)throw busy();};
  try{
    leaseCurrent();
    const completed=await cachedRows(key);
    if(completed)return completed;
    leaseCurrent();
    const deals=await readDeals();
    leaseCurrent();
    let rows:CouponCandidateRow[];
    try{rows=projectCouponCandidates(deals,{now:Date.now()});}
    catch{throw new Error('Coupon catalog unavailable');}
    // Keep the source identity intact while fitting the calculator's row-ID bound.
    const longRows=rows.filter(row=>row.id.length>290);
    for(let index=0;index<longRows.length;index+=32){
      leaseCurrent();
      await Promise.all(longRows.slice(index,index+32).map(async row=>{row.id='coupon-v1:'+await digest(row.id);}));
    }
    leaseCurrent();
    const encoded=await encodeSnapshot(rows);
    leaseCurrent();
    await putRecord(key,'coupon-feed',encoded,now+120000);
    return rows;
  }finally{await release(lock,owner);}
}
async function latestRows(key:string,now:number):Promise<CouponCandidateRow[]>{
  if(memo?.key===key)return memo.rows;
  const prior=flights.get(key);if(prior)return prior;
  if(flights.size>=MAX_LOCAL_FLIGHTS)throw busy();
  const pending=loadRows(key,now).then(rows=>{memo={key,rows};return rows;})
    .finally(()=>{if(flights.get(key)===pending)flights.delete(key);});
  flights.set(key,pending);
  // Finish shared public work even if the initiating visitor changes pages.
  waitUntil(pending.then(()=>undefined,()=>undefined));
  return pending;
}

export async function couponFeed(params:URLSearchParams){
  const allowed=new Set(['q','retailer','page','dealIds','listingIds']);
  for(const key of params.keys())if(!allowed.has(key)||params.getAll(key).length!==1)throw new TypeError('Invalid coupon query');
  const query=params.get('q')||'',retailer=params.get('retailer')||'all',pageText=params.get('page')||'1';
  if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(query))throw new TypeError('Invalid coupon search');
  if(query.length>120||!/^\d{1,5}$/.test(pageText)||Number(pageText)<1||Number(pageText)>10000||!(/^[a-z0-9][a-z0-9_-]{0,63}$/).test(retailer))throw new TypeError('Invalid coupon filters');
  const ids=params.has('dealIds')?params.get('dealIds')!.split(','):null;
  if(ids&&(ids.length>50||ids.some(id=>!/^walmart-[1-9]\d{0,19}$/.test(id))))throw new TypeError('Choose up to 50 Walmart item IDs');
  const listingIds=params.has('listingIds')?params.get('listingIds')!.split(','):null;
  if(listingIds&&(retailer!=='walmart'||listingIds.length+(ids?.length??0)>50||listingIds.some(id=>!/^wm1_[a-f0-9]{64}$/.test(id))))throw new TypeError('Choose up to 50 Walmart listings');
  if(listingIds){
    const now=Date.now(),{productCoupons}=await import('./product-coupons');
    const scoped=await productCoupons([...new Set(listingIds)],now);
    const legacy=ids?await latestRows(`coupon-feed-v3:${Math.floor(now/30000)}:${await revision()}`,now):[];
    return {...pageCouponCatalog([...scoped,...legacy.filter(row=>ids?.includes(row.dealId))],{now:Date.now(),query,retailer,page:Number(pageText)}),refreshedAt:new Date(now).toISOString()};
  }
  const now=Date.now(),rev=await revision(),key=`coupon-feed-v3:${Math.floor(now/30000)}:${rev}`;
  const rows=await latestRows(key,now);
  const selected=ids?rows.filter(row=>ids.includes(row.dealId)):rows;
  return {...pageCouponCatalog(selected,{now:Date.now(),query,retailer,page:Number(pageText)}),refreshedAt:new Date(Math.floor(now/30000)*30000).toISOString()};
}
