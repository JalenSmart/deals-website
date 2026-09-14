import {isCatalogListingId} from './cart-identity';
import {hasDeferredBenefit} from './coupons';
import type {CartItem,CartOffer} from './cart-engine';
import type {CouponCandidateRow} from './coupon-catalog';
function currentCandidateItemId(row:CouponCandidateRow,now:number):string|null{
  const itemId=row.dealId.match(/^walmart-([1-9]\d{0,19})$/)?.[1];
  if(!itemId||row.retailerId!=='walmart'||row.source!=='walmart'||row.currency!=='USD'||row.validUntil<=now||row.id.length>290||(row.productIdentity&&row.productIdentity.itemId!==itemId))return null;
  if(row.catalogListingId!==undefined&&!isCatalogListingId(row.catalogListingId))return null;
  if(!Number.isSafeInteger(row.validUntil)||row.validUntil<=now)return null;
  if(row.expiresAt&&(!Number.isFinite(Date.parse(row.expiresAt))||Date.parse(row.expiresAt)<=now))return null;
  return itemId;
}

export type InformationalCoupon=Pick<CouponCandidateRow,'id'|'catalogListingId'|'code'|'requirements'|'validUntil'|'expiresAt'|'checkedAt'> & {
  itemId:string;title:string;productTitle:string;sourceUrl:string;sourceLabel:string;sellerId?:string;variantId?:string;listingOfferId?:string;
};

export function informationalCouponFromCandidate(row:CouponCandidateRow,now:number):InformationalCoupon|null{
  const itemId=currentCandidateItemId(row,now);
  if(!itemId||cartOfferFromCandidate(row,now))return null;
  return {id:row.id,itemId,catalogListingId:row.catalogListingId,title:row.label,productTitle:row.title,code:row.code,
    requirements:[...row.requirements],validUntil:row.validUntil,expiresAt:row.expiresAt,checkedAt:row.checkedAt,
    sourceUrl:`https://www.walmart.com/ip/${itemId}`,sourceLabel:row.sourceLabel||'View Walmart offer',
    ...(row.productIdentity?.sellerId?{sellerId:row.productIdentity.sellerId}:{}),
    ...(row.productIdentity?.variantId?{variantId:row.productIdentity.variantId}:{}),
    ...(row.productIdentity?.offerId?{listingOfferId:row.productIdentity.offerId}:{})};
}

export function informationalCouponMatchesItem(offer:InformationalCoupon,item:Pick<CartItem,'itemId'|'catalogListingId'|'sellerId'|'variantId'|'listingOfferId'>):boolean{
  return offer.itemId===item.itemId&&offer.catalogListingId===item.catalogListingId&&
    (['sellerId','variantId','listingOfferId'] as const).every(key=>!offer[key]||!item[key]||offer[key]===item[key]);
}

export function cartOfferFromCandidate(row:CouponCandidateRow,now:number):CartOffer|null{
  const itemId=currentCandidateItemId(row,now);
  if(!itemId||hasDeferredBenefit(row.label,row.requirements))return null;
  const amount=row.additionalSavingCents??(row.offerType==='amount'&&row.value!==null?Math.round(row.value*100):null);
  const percent=row.offerType==='percent'&&row.value!==null?Math.round(row.value*100):null;
  if(percent===null&&(amount===null||!Number.isSafeInteger(amount)||amount<=0))return null;
  if(percent!==null&&(!Number.isSafeInteger(percent)||percent<=0||percent>10000))return null;
  return {id:row.id,origin:'source',validUntil:row.validUntil,...(row.catalogListingId?{catalogListingId:row.catalogListingId}:{}),title:row.label.slice(0,500),kind:percent!==null?'percent':'amount',mechanism:'other',scope:{kind:'items',itemIds:[itemId]},
    ...(percent!==null?{percentBps:percent}:{amountCents:amount!}),maximumEligibleQuantity:1,
    ...(row.productIdentity?.sellerId?{sellerId:row.productIdentity.sellerId}:{}),
    ...(row.productIdentity?.variantId?{variantId:row.productIdentity.variantId}:{}),
    ...(row.productIdentity?.offerId?{listingOfferId:row.productIdentity.offerId}:{}),
    channel:'any',expiresAt:row.expiresAt,verified:false,sourceUrl:`https://www.walmart.com/ip/${itemId}`};
}
