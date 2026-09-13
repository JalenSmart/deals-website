import type {ProductObservation} from './product-domain';
import {currentProduct} from './product-domain';
import type {ObservedProduct} from './product-selection';
import {digest,hmac} from './security';
import {parseWalmartProduct} from './cart-state';
import {normalizeProductQuery,productQueryKey,productFtsQuery,type ProductCursor,type ProductQuery} from './product-sql';

export class ProductCursorError extends Error {}
export const PRODUCT_CURSOR_MS=300_000;
export function productFilters(params:URLSearchParams){
  const allowed=new Set(['q','retailer','limit','cursor']);
  for(const key of params.keys())if(!allowed.has(key)||params.getAll(key).length!==1)throw new TypeError('Invalid product query');
  if((params.get('retailer')??'walmart')!=='walmart')throw new TypeError('Choose Walmart products');
  const limitText=params.get('limit')??'12';
  if(!/^(?:[1-9]|1\d|2[0-4])$/.test(limitText))throw new TypeError('Invalid page size');
  const raw=(params.get('q')??'').trim();
  let query:ProductQuery={query:raw,retailer:'walmart'};
  if(/^[1-9]\d{0,19}$/.test(raw)||/^https?:\/\//i.test(raw)){
    const parsed=parseWalmartProduct(raw);if(!parsed.ok)throw new TypeError('Use a Walmart item ID or product link');
    query={retailer:'walmart',itemId:parsed.value.itemId};
  }
  try{query=normalizeProductQuery(query);if(query.query)productFtsQuery(query.query);}catch{throw new TypeError('Use up to six search words or an exact item ID');}
  return {query,limit:Number(limitText),cursor:params.get('cursor')};
}
export async function encodeProductCursor(cursor:ProductCursor,limit:number,expiresAt:number,secret:string){
  if(!secret||secret.length<24)throw new Error('Product pagination is unavailable');
  const payload=btoa(JSON.stringify({v:1,b:cursor.before,c:cursor.ceiling,q:await digest(cursor.key),l:limit,e:expiresAt})).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  return payload+'.'+await hmac(payload,secret);
}
export async function decodeProductCursor(value:string|null,query:ProductQuery,limit:number,secret:string,now:number):Promise<{cursor:ProductCursor|null;expiresAt:number}>{
  if(value===null)return {cursor:null,expiresAt:now+PRODUCT_CURSOR_MS};
  try{
    if(!secret||secret.length<24||value.length>512||!/^[-_A-Za-z0-9]+\.[a-f0-9]{64}$/.test(value))throw 0;
    const [payload,signature]=value.split('.'),expected=await hmac(payload,secret);
    let difference=0;for(let i=0;i<expected.length;i++)difference|=expected.charCodeAt(i)^signature.charCodeAt(i);if(difference)throw 0;
    const row=JSON.parse(atob(payload.replaceAll('-','+').replaceAll('_','/'))),key=productQueryKey(query);
    if(Object.keys(row).sort().join(',')!=='b,c,e,l,q,v'||row.v!==1||row.l!==limit||row.q!==await digest(key)||!Number.isSafeInteger(row.e)||row.e<=now||row.e>now+PRODUCT_CURSOR_MS||!Number.isSafeInteger(row.b)||row.b<1||!Number.isSafeInteger(row.c)||row.c<row.b)throw 0;
    return {cursor:{version:1,key,before:row.b,ceiling:row.c},expiresAt:row.e};
  }catch{throw new ProductCursorError('Refresh product results to continue');}
}
export function presentProduct(observation:ProductObservation,now:number):ObservedProduct|null{
  const product=currentProduct(observation,now);if(!product)return null;
  const identity=product.productIdentity!;
  return {id:observation.listingKey,retailerId:'walmart',itemId:identity.itemId,sellerId:identity.sellerId??null,sellerName:null,variantId:identity.variantId??null,listingOfferId:identity.offerId??null,title:product.title.slice(0,500),productUrl:product.url,priceCents:Math.round(product.price*100),originalPriceCents:product.originalPrice===null?null:Math.round(product.originalPrice*100),currency:'USD',condition:product.condition,availability:product.availability,checkedAt:product.lastChecked,validUntil:Math.min(observation.expiresAt,product.endsAt===null?Infinity:Date.parse(product.endsAt)),...(product.sourceLocation?{sourceLocation:product.sourceLocation}:{}),...(product.membershipRequired!==undefined?{membershipRequired:product.membershipRequired}:{}),...(product.priceContext?{priceContext:product.priceContext}:{})};
}
export type ProductSource={state:'live'|'error'|'needs-key'|'pending';lastSuccess?:string};
export type ProductPage={ok:true;rows:ObservedProduct[];nextCursor:string|null;asOf:number;source:ProductSource};
