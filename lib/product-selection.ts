import {priceConditionsFromProduct} from './cart-price-conditions';
export type ObservedProduct = {
  priceContext?:'source-location'|'warehouse-advertised'|'online-advertised';
  sourceLocation?:{postalCode?:string;city?:string;state?:string;storeId?:string};membershipRequired?:boolean;
  id:string;retailerId:'walmart';itemId:string;sellerId:string|null;sellerName:string|null;
  variantId:string|null;listingOfferId:string|null;title:string;productUrl:string;
  priceCents:number;originalPriceCents:number|null;currency:'USD';
  condition:'new'|'used'|'open-box'|'refurbished'|'unknown';
  availability:'in-stock'|'out-of-stock'|'unknown';checkedAt:string;validUntil:number;
};
const opaque=(value:unknown,max=160):value is string=>typeof value==='string'&&value.length<=max&&/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value);
const text=(value:unknown,max:number):value is string=>typeof value==='string'&&value.trim().length>0&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value);
const cents=(value:unknown):value is number=>Number.isSafeInteger(value)&&Number(value)>=0&&Number(value)<=100_000_000;
function time(value:unknown):number {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value))return NaN;
  const ms=Date.parse(value);return Number.isFinite(ms)&&new Date(ms).toISOString()===(value.includes('.')?value:value.replace('Z','.000Z'))?ms:NaN;
}
function matchingProductUrl(raw:unknown,itemId:string):raw is string {
  if(typeof raw!=='string'||raw.length>2048||/[\\\u0000-\u0020\u007f]/.test(raw)||!/^https:\/\/(?:www\.)?walmart\.com\//i.test(raw))return false;
  try{
    const url=new URL(raw);
    if(url.username||url.password||url.port||!['walmart.com','www.walmart.com'].includes(url.hostname))return false;
    const rawPath=raw.replace(/^https:\/\/[^/?#]+/i,'').split(/[?#]/,1)[0];
    for(const segment of rawPath.split('/')){const decoded=decodeURIComponent(segment);if(decoded==='.'||decoded==='..'||/[\\/]/.test(decoded))return false;}
    return /^\/ip\/(?:[^/]{1,500}\/)?([1-9]\d{0,19})\/?$/.exec(url.pathname)?.[1]===itemId;
  }catch{return false;}
}

/** Boundary validation for retained observations; does not make a network request. */
export function validateProduct(value:unknown,now:number):ObservedProduct {
  if(!Number.isSafeInteger(now)||now<=0)throw new Error('Invalid product validation time.');
  const row=value as ObservedProduct;
  if(!row||!/^wm1_[a-f0-9]{64}$/.test(row.id)||row.retailerId!=='walmart'||typeof row.itemId!=='string'||!/^[1-9]\d{0,19}$/.test(row.itemId)
    ||!text(row.title,500)||!matchingProductUrl(row.productUrl,row.itemId)||row.currency!=='USD'||!cents(row.priceCents)
    ||(row.originalPriceCents!==null&&(!cents(row.originalPriceCents)||row.originalPriceCents<=row.priceCents))
    ||!['new','used','open-box','refurbished','unknown'].includes(row.condition)||!['in-stock','out-of-stock','unknown'].includes(row.availability)
    ||!Number.isSafeInteger(row.validUntil)||row.validUntil<=now||!Number.isFinite(time(row.checkedAt))||time(row.checkedAt)>now
    ||row.validUntil<=time(row.checkedAt)||row.validUntil>time(row.checkedAt)+3600000||(row.sellerName!==null&&!text(row.sellerName,160))
    ||[row.sellerId,row.variantId,row.listingOfferId].some((id,index)=>id!==null&&!opaque(id,index===0?160:200)))
    throw new Error('This saved Walmart listing is invalid or expired.');
  priceConditionsFromProduct(row);
  return row;
}

export type SelectedListing = Pick<ObservedProduct,'id'|'itemId'|'sellerId'|'variantId'|'listingOfferId'>;
export function listingSelectionKey(row:SelectedListing):string {
  return JSON.stringify([row.id,row.itemId,row.sellerId,row.variantId,row.listingOfferId]);
}

/** Revalidates the exact selected listing, while accepting a newly observed price. */
export function prepareProductLine(selected:SelectedListing,detail:unknown,now:number,key:string){
  const row=validateProduct(detail,now);
  if(listingSelectionKey(selected)!==listingSelectionKey(row))throw new Error('The seller or listing changed. Select the current listing again.');
  if(row.availability==='out-of-stock')throw new Error('This saved listing is out of stock. Enter another item manually.');
  if(!opaque(key))throw new Error('Invalid local basket key.');
  return {key,title:row.title,itemId:row.itemId,sellerId:row.sellerId,variantId:row.variantId,listingOfferId:row.listingOfferId,
    unitPriceCents:row.priceCents,quantity:1,entrySource:'catalog' as const,checkedAt:row.checkedAt,referenceIds:[row.id],priceConditions:priceConditionsFromProduct(row)};
}

export type ScopedIdentity={itemId?:string;sellerId?:string;variantId?:string;listingOfferId?:string;catalogListingId?:string};
/** An internal observation scope never overrides contradictory retailer identity. */
export function scopedCouponMatch(item:ScopedIdentity,offer:ScopedIdentity):'match'|'unknown'|'mismatch'{
  let unknown=false;
  for(const field of ['itemId','sellerId','variantId','listingOfferId','catalogListingId'] as const){
    if(offer[field]===undefined)continue;
    if(item[field]===undefined)unknown=true;else if(item[field]!==offer[field])return 'mismatch';
  }
  return unknown?'unknown':'match';
}

/** Only a catalog reference supplied by the exact detail read can restore this scope. */
export function catalogScope(line:{entrySource:'manual'|'catalog';referenceIds:readonly string[]}):string|undefined{
  return line.entrySource==='catalog'&&line.referenceIds.length===1&&/^wm1_[a-f0-9]{64}$/.test(line.referenceIds[0])?line.referenceIds[0]:undefined;
}
