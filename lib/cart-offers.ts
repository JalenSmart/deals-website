import {isCatalogListingId} from './cart-identity';
import {hasDeferredBenefit} from './coupons';
import type {CartOffer} from './cart-engine';
import type {CouponCandidateRow} from './coupon-catalog';
export function cartOfferFromCandidate(row:CouponCandidateRow,now:number):CartOffer|null{
  if(hasDeferredBenefit(row.label,row.requirements))return null;
  const itemId=row.dealId.match(/^walmart-([1-9]\d{0,19})$/)?.[1];
  if(!itemId||row.retailerId!=='walmart'||row.source!=='walmart'||row.currency!=='USD'||row.validUntil<=now||row.id.length>290||(row.productIdentity&&row.productIdentity.itemId!==itemId))return null;
  if(row.catalogListingId!==undefined&&!isCatalogListingId(row.catalogListingId))return null;
  if(!Number.isSafeInteger(row.validUntil)||row.validUntil<=now)return null;
  const amount=row.additionalSavingCents??(row.offerType==='amount'&&row.value!==null?Math.round(row.value*100):null);
  const percent=row.offerType==='percent'&&row.value!==null?Math.round(row.value*100):null;
  if(percent===null&&(amount===null||!Number.isSafeInteger(amount)||amount<=0))return null;
  if(percent!==null&&(!Number.isSafeInteger(percent)||percent<=0||percent>10000))return null;
  if(row.expiresAt&&(!Number.isFinite(Date.parse(row.expiresAt))||Date.parse(row.expiresAt)<=now))return null;
  return {id:row.id,origin:'source',validUntil:row.validUntil,...(row.catalogListingId?{catalogListingId:row.catalogListingId}:{}),title:row.label.slice(0,500),kind:percent!==null?'percent':'amount',mechanism:'other',scope:{kind:'items',itemIds:[itemId]},
    ...(percent!==null?{percentBps:percent}:{amountCents:amount!}),maximumEligibleQuantity:1,
    ...(row.productIdentity?.sellerId?{sellerId:row.productIdentity.sellerId}:{}),
    ...(row.productIdentity?.variantId?{variantId:row.productIdentity.variantId}:{}),
    ...(row.productIdentity?.offerId?{listingOfferId:row.productIdentity.offerId}:{}),
    channel:'any',expiresAt:row.expiresAt,verified:false,sourceUrl:`https://www.walmart.com/ip/${itemId}`};
}
