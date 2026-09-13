import type {CouponCatalogPage} from './coupon-catalog';
import {validProductIdentity} from './product-identity.js';

const message='Coupon sources are refreshing. Please try again.';
function pause(ms:number,signal:AbortSignal){
  return new Promise<void>((resolve,reject)=>{
    if(signal.aborted){reject(signal.reason);return;}
    const stop=()=>{clearTimeout(timer);signal.removeEventListener('abort',stop);reject(signal.reason);};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},ms);
    signal.addEventListener('abort',stop,{once:true});
  });
}
export function couponRetryAt(response:Pick<Response,'headers'|'status'>,now=Date.now()):number|null{
  if(response.status!==429&&response.status!==503)return null;
  const value=response.headers.get('Retry-After')?.trim();
  if(value===undefined)return now+3000;
  if(/^\d+$/.test(value)){
    const target=now+Number(value)*1000;
    return !Number.isSafeInteger(target)?Number.MAX_SAFE_INTEGER:Math.max(now+200,target);
  }
  // Do not parse decimals/negative seconds as permissive JavaScript date strings.
  const target=Date.parse(value);
  return Number.isFinite(target)&&new Date(target).toUTCString()===value?Math.max(now+200,target):null;
}
export function couponRetryDelay(response:Pick<Response,'headers'|'status'>,now=Date.now()):number|null{
  const retryAt=couponRetryAt(response,now),delay=retryAt===null?null:retryAt-now;
  return delay!==null&&delay<=5000?delay:null;
}
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const text=(value:unknown,max:number):value is string=>typeof value==='string'&&value.length>0&&value.length<=max;
const integer=(value:unknown,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(value)&&(value as number)>=min&&(value as number)<=max;
function validPage(value:unknown):value is CouponCatalogPage{
  if(!record(value)||!Array.isArray(value.rows)||value.rows.length>24||!Array.isArray(value.retailers)||value.retailers.length>128
    ||!integer(value.total)||!integer(value.queryTotal)||!integer(value.page,1)||!integer(value.totalPages)||value.pageSize!==24
    ||(value.nextPage!==null&&!integer(value.nextPage,1,value.totalPages as number))||(value.validUntil!==null&&!integer(value.validUntil,1)))return false;
  if(!value.retailers.every(store=>record(store)&&text(store.id,64)&&text(store.name,100)&&integer(store.count)))return false;
  return value.rows.every(row=>record(row)&&text(row.id,4000)&&text(row.candidateId,300)&&text(row.dealId,200)
    &&text(row.source,64)&&text(row.retailerId,64)&&text(row.retailer,100)&&text(row.title,1000)&&text(row.category,64)&&text(row.label,500)
    &&typeof row.price==='number'&&Number.isFinite(row.price)&&row.price>=0&&row.price<1000000&&text(row.currency,3)
    &&integer(row.validUntil,1)&&text(row.checkedAt,64)&&Number.isFinite(Date.parse(row.checkedAt))
    &&(row.expiresAt===null||text(row.expiresAt,64)&&Number.isFinite(Date.parse(row.expiresAt)))
    &&(row.code===null||text(row.code,80))&&Array.isArray(row.requirements)&&row.requirements.length<=11&&row.requirements.every(entry=>text(entry,400))
    &&row.scope==='deal'&&row.evidence==='needs-verification'&&['promotion','coupon-text','source-candidate'].includes(row.origin as string)
    &&['text','amount','percent'].includes(row.offerType as string)&&(row.value===null||typeof row.value==='number'&&Number.isFinite(row.value)&&row.value>0)
    &&(row.additionalSavingCents===null||integer(row.additionalSavingCents,0,100000000))&&(row.sourceLabel===null||text(row.sourceLabel,120))
    &&(row.productIdentity===undefined||validProductIdentity(row.productIdentity))
    &&(row.catalogListingId===undefined||typeof row.catalogListingId==='string'&&/^wm1_[a-f0-9]{64}$/.test(row.catalogListingId)));
}
export async function readCouponPage(key:string,signal:AbortSignal,options:{fetcher?:typeof fetch;visible?:()=>boolean;onRetryAt?:(retryAt:number)=>void;notBefore?:()=>number}={}):Promise<CouponCatalogPage>{
  const fetcher=options.fetcher??fetch;
  for(let attempt=0;attempt<2;attempt++){
    signal.throwIfAborted();
    if(options.visible?.()===false)throw new Error(message);
    if((options.notBefore?.()??0)>Date.now())throw new Error(message);
    const response=await fetcher(`/api/coupons?${key}`,{signal,cache:'no-store'});
    const now=Date.now(),retryAt=couponRetryAt(response,now);
    // A received endpoint cooldown also applies to a superseded query/attempt.
    if(retryAt!==null)options.onRetryAt?.(retryAt);
    signal.throwIfAborted();
    if(response.ok){
      const page:unknown=await response.json();
      signal.throwIfAborted();
      if(!validPage(page))throw new Error('The coupon response could not be read. Please try again.');
      return page;
    }
    const delay=attempt===0&&retryAt!==null&&retryAt-now<=5000?retryAt-now:null;
    await response.body?.cancel();
    if(delay===null||options.visible?.()===false)throw new Error(message);
    await pause(delay,signal);
    if(options.visible?.()===false)throw new Error(message);
  }
  throw new Error(message);
}
