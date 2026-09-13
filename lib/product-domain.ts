import {categoryIds,type Deal} from './catalog';
import {historySeriesKey} from './price-history-key.mjs';

export const PRODUCT_TTL_MS=3_600_000;
export const PRODUCT_BATCH_LIMIT=500;
export const PRODUCT_MAX_BYTES=32_768;
export type ProductListingIdentity=Pick<Deal,'id'|'source'|'retailerId'|'url'|'currency'|'condition'|'membershipRequired'|'priceContext'|'sourceLocation'> & {productIdentity:NonNullable<Deal['productIdentity']>};
export type ProductObservation={
  version:1;listingKey:string;identity:ProductListingIdentity;
  observedAt:string;ingestedAt:string;expiresAt:number;
}&({state:'observed';product:Deal}|{state:'out-of-stock';product:null});
export type ProductObservationInput={state:'observed';product:Deal}|{state:'out-of-stock';identity:ProductListingIdentity;observedAt:string};

const IDENTIFIER=/^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const ITEM=/^[1-9]\d{0,19}$/;
const CONTROL=/[\u0000-\u001f\u007f]/;
const conditions=['new','used','open-box','refurbished','unknown'];
const identityKeys=['id','source','retailerId','url','currency','condition','membershipRequired','priceContext','sourceLocation','productIdentity'];
const dealKeys=[...identityKeys,'retailer','title','category','price','originalPrice','discount','image','availability','firstSeen','lastChecked','availableAt','endsAt','coupon','note','reference','priceChangedAt','validUntil','imageFallbacks','promotionStartsOn','promotionEndsOn','promotionDatePrecision','promotionCalendarPolicy','promotions','couponCandidates'];
function invalid(message:string):never{throw new Error(`Invalid product observation: ${message}`);}
function record(value:unknown,allowed:readonly string[],label:string):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))invalid(label);
  const prototype=Object.getPrototypeOf(value);
  if(prototype!==null&&prototype!==Object.prototype)invalid(`${label} prototype`);
  for(const key of Reflect.ownKeys(value)){
    const descriptor=Object.getOwnPropertyDescriptor(value,key)!;
    if(typeof key!=='string'||!allowed.includes(key)||!Object.hasOwn(descriptor,'value'))invalid(`${label} fields`);
  }
  return value as Record<string,unknown>;
}
function text(value:unknown,max:number,label:string,min=1):string{
  if(typeof value!=='string'||value.length<min||value.length>max||CONTROL.test(value)||value!==value.trim())invalid(label);
  return value;
}
function optionalText(value:unknown,max:number,label:string):string|null{
  return value===null?null:text(value,max,label);
}
function timestamp(value:unknown,label:string):number{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value))invalid(label);
  const time=Date.parse(value);
  if(!Number.isFinite(time)||new Date(time).toISOString().replace('.000Z','Z')!==value.replace('.000Z','Z'))invalid(label);
  return time;
}
function timeNow(value:number){if(!Number.isSafeInteger(value)||value<0||!Number.isFinite(new Date(value).getTime()))invalid('ingestion clock');return value;}
function cents(value:unknown,label:string):number{
  if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>=1_000_000||Math.abs(value*100-Math.round(value*100))>0.000001)invalid(label);
  return value;
}
function safeUrl(value:unknown,label:string,empty=false):string{
  if(empty&&value==='')return '';
  const raw=text(value,2048,label);
  if(/[\\\u0000-\u0020]/.test(raw))invalid(label);
  let url:URL;try{url=new URL(raw);}catch{invalid(label);}
  if(url.protocol!=='https:'||url.username||url.password||url.port)invalid(label);
  return url.href;
}
export function canonicalWalmartProductUrl(value:unknown,itemId:string):string{
  if(!ITEM.test(itemId))invalid('item ID');
  const raw=safeUrl(value,'product URL');const url=new URL(raw);
  if(!['walmart.com','www.walmart.com'].includes(url.hostname)||!/^\/ip\/(?:[^/]+\/)?([1-9]\d{0,19})\/?$/.test(url.pathname)||url.pathname.match(/\/([1-9]\d{0,19})\/?$/)?.[1]!==itemId)invalid('product URL/item mismatch');
  // Drop only transport aliases. Preserve the observed canonical path in identity.
  url.hostname='www.walmart.com';url.search='';url.hash='';url.pathname=url.pathname.replace(/\/$/,'');return url.href;
}
export function productListingIdentity(value:unknown):ProductListingIdentity{
  const row=record(value,identityKeys,'identity');
  const ids=record(row.productIdentity,['itemId','sellerId','variantId','offerId'],'product identity');
  const itemId=text(ids.itemId,20,'item ID');if(!ITEM.test(itemId))invalid('item ID');
  const productIdentity:NonNullable<Deal['productIdentity']>={itemId};
  for(const key of ['sellerId','variantId','offerId'] as const)if(Object.hasOwn(ids,key)){
    const supplied=text(ids[key],key==='sellerId'?80:200,key);if(!IDENTIFIER.test(supplied))invalid(key);productIdentity[key]=supplied;
  }
  if(row.source!=='walmart'||row.retailerId!=='walmart'||row.id!==`walmart-${itemId}`||row.currency!=='USD'||!conditions.includes(row.condition as string))invalid('listing identity');
  const result:ProductListingIdentity={id:row.id as string,source:'walmart',retailerId:'walmart',url:canonicalWalmartProductUrl(row.url,itemId),currency:'USD',condition:row.condition as Deal['condition'],productIdentity};
  if(Object.hasOwn(row,'membershipRequired')){if(typeof row.membershipRequired!=='boolean')invalid('membership');result.membershipRequired=row.membershipRequired;}
  if(Object.hasOwn(row,'priceContext')){if(!['source-location','warehouse-advertised','online-advertised'].includes(row.priceContext as string))invalid('price context');result.priceContext=row.priceContext as Deal['priceContext'];}
  if(Object.hasOwn(row,'sourceLocation')){
    const location=record(row.sourceLocation,['postalCode','city','state','storeId'],'source location');const clean:NonNullable<Deal['sourceLocation']>={};
    for(const key of ['postalCode','city','state','storeId'] as const)if(Object.hasOwn(location,key)){
      const supplied=text(location[key],key==='storeId'?200:key==='postalCode'?10:120,`source ${key}`);
      if(key==='postalCode'&&!/^\d{5}(?:-\d{4})?$/.test(supplied))invalid('source ZIP');clean[key]=supplied;
    }
    if(Object.keys(clean).length)result.sourceLocation=clean;
  }
  return result;
}
function projectIdentity(row:Record<string,unknown>){return Object.fromEntries(identityKeys.filter(key=>Object.hasOwn(row,key)).map(key=>[key,row[key]]));}
function listOfText(value:unknown,maxItems:number,maxLength:number,label:string):string[]{
  if(!Array.isArray(value)||value.length>maxItems)invalid(label);return value.map(item=>text(item,maxLength,label));
}
function validateProduct(value:unknown):Deal{
  const row=record(value,dealKeys,'product'),identity=productListingIdentity(projectIdentity(row));
  if(row.retailer!=='Walmart'||!categoryIds.includes(row.category as Deal['category'])||!['in-stock','unknown'].includes(row.availability as string))invalid('product fields');
  const price=cents(row.price,'price'),originalPrice=row.originalPrice===null?null:cents(row.originalPrice,'reference price');
  if(originalPrice!==null&&originalPrice<=price)invalid('reference price');
  const discount=originalPrice===null?null:Math.round((1-price/originalPrice)*100);if(row.discount!==discount)invalid('discount');
  const lastChecked=timestamp(row.lastChecked,'last checked'),firstSeen=timestamp(row.firstSeen,'first seen');if(firstSeen>lastChecked)invalid('first seen order');
  for(const key of ['availableAt','endsAt'] as const)if(row[key]!==null)timestamp(row[key],key);
  const product:Deal={...identity,retailer:'Walmart',title:text(row.title,1000,'title',3),category:row.category as Deal['category'],price,originalPrice,discount,image:safeUrl(row.image,'image',true),availability:row.availability as Deal['availability'],firstSeen:row.firstSeen as string,lastChecked:row.lastChecked as string,availableAt:row.availableAt as string|null,endsAt:row.endsAt as string|null,coupon:optionalText(row.coupon,2000,'coupon'),note:optionalText(row.note,8000,'note'),reference:text(row.reference,500,'reference',0)};
  if(Object.hasOwn(row,'priceChangedAt')){if(timestamp(row.priceChangedAt,'price change')>lastChecked)invalid('price change order');product.priceChangedAt=row.priceChangedAt as string;}
  if(Object.hasOwn(row,'validUntil')){if(!Number.isSafeInteger(row.validUntil)||(row.validUntil as number)<0)invalid('product expiry');}
  if(Object.hasOwn(row,'imageFallbacks'))product.imageFallbacks=listOfText(row.imageFallbacks,8,2048,'images').map(url=>safeUrl(url,'image'));
  for(const key of ['promotionStartsOn','promotionEndsOn'] as const)if(Object.hasOwn(row,key)){const day=text(row[key],10,key);if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day+'T00:00:00Z'))||new Date(Date.parse(day+'T00:00:00Z')).toISOString().slice(0,10)!==day)invalid(key);product[key]=day;}
  if(Object.hasOwn(row,'promotionDatePrecision')){if(row.promotionDatePrecision!=='date')invalid('date precision');product.promotionDatePrecision='date';}
  if(Object.hasOwn(row,'promotionCalendarPolicy'))product.promotionCalendarPolicy=text(row.promotionCalendarPolicy,500,'calendar policy');
  if(Object.hasOwn(row,'couponCandidates')){
    if(!Array.isArray(row.couponCandidates)||row.couponCandidates.length>10)invalid('coupon candidates');
    product.couponCandidates=row.couponCandidates.map(value=>{
      const p=record(value,['id','title','code','requirements','expiresAt','additionalSavingCents','sourceLabel'],'coupon candidate');
      const candidate:NonNullable<Deal['couponCandidates']>[number]={id:text(p.id,300,'coupon ID'),title:text(p.title,500,'coupon title'),code:optionalText(p.code,100,'coupon code'),requirements:listOfText(p.requirements,20,1000,'coupon terms')};
      if(Object.hasOwn(p,'expiresAt')){timestamp(p.expiresAt,'coupon expiry');candidate.expiresAt=p.expiresAt as string;}
      if(Object.hasOwn(p,'additionalSavingCents')){if(!Number.isSafeInteger(p.additionalSavingCents)||(p.additionalSavingCents as number)<=0||(p.additionalSavingCents as number)>Math.round(price*100))invalid('coupon amount');candidate.additionalSavingCents=p.additionalSavingCents as number;}
      if(Object.hasOwn(p,'sourceLabel'))candidate.sourceLabel=text(p.sourceLabel,500,'coupon label');return candidate;
    });
    if(new Set(product.couponCandidates.map(p=>p.id)).size!==product.couponCandidates.length)invalid('duplicate coupon ID');
  }
  if(Object.hasOwn(row,'promotions')){
    if(!Array.isArray(row.promotions)||row.promotions.length>10)invalid('promotions');
    product.promotions=row.promotions.map(value=>{
      const p=record(value,['id','code','label','type','value','requirements','stackWith','expiresAt','applicationOrder'],'promotion');
      if(!['amount','percent'].includes(p.type as string)||typeof p.value!=='number'||!Number.isFinite(p.value)||p.value<=0||(p.type==='percent'?p.value>=100:p.value>=1_000_000))invalid('promotion value');
      const promotion:NonNullable<Deal['promotions']>[number]={id:text(p.id,300,'promotion ID'),code:optionalText(p.code,100,'promotion code'),label:text(p.label,2000,'promotion label'),type:p.type as 'amount'|'percent',value:p.value,requirements:listOfText(p.requirements,20,1000,'promotion terms'),stackWith:listOfText(p.stackWith,10,300,'promotion stack')};
      if(Object.hasOwn(p,'expiresAt')){timestamp(p.expiresAt,'promotion expiry');promotion.expiresAt=p.expiresAt as string;}
      if(Object.hasOwn(p,'applicationOrder')){if(!Number.isSafeInteger(p.applicationOrder)||(p.applicationOrder as number)<0||(p.applicationOrder as number)>100)invalid('promotion order');promotion.applicationOrder=p.applicationOrder as number;}
      return promotion;
    });
    if(new Set(product.promotions.map(p=>p.id)).size!==product.promotions.length)invalid('duplicate promotion ID');
  }
  if(new TextEncoder().encode(JSON.stringify(product)).byteLength>PRODUCT_MAX_BYTES)invalid('product payload size');
  return product;
}
function canonical(value:unknown):string{
  if(Array.isArray(value))return `[${value.map(canonical).join(',')}]`;
  if(value&&typeof value==='object')return `{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${canonical((value as Record<string,unknown>)[key])}`).join(',')}}`;
  return JSON.stringify(value);
}
async function digest(value:string):Promise<string>{const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return Array.from(new Uint8Array(bytes),value=>value.toString(16).padStart(2,'0')).join('');}
export async function productListingKey(identity:ProductListingIdentity):Promise<string>{
  const clean=productListingIdentity(identity),tuple=historySeriesKey(clean);if(!tuple)invalid('identity tuple');return 'wm1_'+await digest(tuple);
}
export async function createProductObservation(input:ProductObservationInput,{now=Date.now()}:{now?:number}={}):Promise<ProductObservation>{
  timeNow(now);let identity:ProductListingIdentity,product:Deal|null,observedAt:string,state:ProductObservation['state'];
  if(input.state==='observed'){product=validateProduct(input.product);identity=productListingIdentity(projectIdentity(product));observedAt=product.lastChecked;state='observed';}
  else if(input.state==='out-of-stock'){identity=productListingIdentity(input.identity);product=null;observedAt=input.observedAt;state='out-of-stock';}
  else invalid('state');
  const observed=timestamp(observedAt,'observation time');if(observed>now)invalid('future observation');const expiresAt=Math.min(now+PRODUCT_TTL_MS,observed+PRODUCT_TTL_MS);if(expiresAt<=now)invalid('expired observation');
  if(product)product.validUntil=expiresAt;
  return {version:1,listingKey:await productListingKey(identity),identity,observedAt:new Date(observed).toISOString(),ingestedAt:new Date(now).toISOString(),expiresAt,state,product} as ProductObservation;
}
export async function validateProductObservation(value:unknown,{now=Date.now()}:{now?:number}={}):Promise<ProductObservation>{
  timeNow(now);const row=record(value,['version','listingKey','identity','observedAt','ingestedAt','expiresAt','state','product'],'observation');
  if(row.version!==1||typeof row.listingKey!=='string'||!/^wm1_[a-f0-9]{64}$/.test(row.listingKey))invalid('version/key');
  const observed=timestamp(row.observedAt,'observation time'),ingested=timestamp(row.ingestedAt,'ingestion time');
  if(observed>ingested||ingested>now||!Number.isSafeInteger(row.expiresAt)||(row.expiresAt as number)<=now||(row.expiresAt as number)>Math.min(observed+PRODUCT_TTL_MS,ingested+PRODUCT_TTL_MS))invalid('observation lifetime');
  const identity=productListingIdentity(row.identity);let result:ProductObservation;
  if(row.state==='observed'){
    const product=validateProduct(row.product);if(timestamp(product.lastChecked,'last checked')!==observed||canonical(identity)!==canonical(productListingIdentity(projectIdentity(product))))invalid('product/observation mismatch');
    result=await createProductObservation({state:'observed',product},{now:ingested});
  }else if(row.state==='out-of-stock'&&row.product===null)result=await createProductObservation({state:'out-of-stock',identity,observedAt:row.observedAt as string},{now:ingested});
  else invalid('state/product mismatch');
  if(result.listingKey!==row.listingKey||canonical(result.identity)!==canonical(row.identity))invalid('noncanonical identity/key');
  result.expiresAt=row.expiresAt as number;if(result.product)result.product.validUntil=result.expiresAt;return result;
}
export async function observationFingerprint(observation:ProductObservation):Promise<string>{
  const product:Record<string,unknown>|null=observation.product?{...observation.product}:null;
  if(product)for(const key of ['firstSeen','lastChecked','priceChangedAt','validUntil'])delete product[key];
  return digest(canonical({state:observation.state,identity:observation.identity,product}));
}

// This projection is for current product detail. It never renews product TTL.
// Expired coupon evidence is removed separately from the underlying listed price.
export function currentProduct(observation:ProductObservation,now=Date.now()):Deal|null{
  timeNow(now);if(observation.state!=='observed'||observation.expiresAt<=now)return null;
  // A known advertised price deadline differs from an individual coupon deadline.
  // Keep the record for ordering/tombstones, but do not expose its expired quote.
  if(observation.product.endsAt!==null&&Date.parse(observation.product.endsAt)<=now)return null;
  const product=structuredClone(observation.product);product.validUntil=observation.expiresAt;
  if(product.promotions)product.promotions=product.promotions.filter(p=>!p.expiresAt||Date.parse(p.expiresAt)>now);
  if(product.couponCandidates){product.couponCandidates=product.couponCandidates.filter(p=>!p.expiresAt||Date.parse(p.expiresAt)>now);if(!product.couponCandidates.length)product.coupon=null;}
  // Preserve a source's advertised deadline. It is not a renewed retailer quote.
  return product;
}
