import test from 'node:test';
import assert from 'node:assert/strict';
import {cartOfferFromCandidate,informationalCouponFromCandidate,informationalCouponMatchesItem} from '../lib/cart-offers';
import {evaluateCart} from '../lib/cart-engine';
import type {CouponCandidateRow} from '../lib/coupon-catalog';
const now=Date.parse('2026-09-13T06:00:00Z');
const row=(patch:Partial<CouponCandidateRow>={}):CouponCandidateRow=>({id:'walmart-123:source-candidate:promo',candidateId:'promo',dealId:'walmart-123',source:'walmart',retailerId:'walmart',retailer:'Walmart',title:'Product',category:'home',price:26.98,currency:'USD',checkedAt:new Date(now-1000).toISOString(),expiresAt:null,validUntil:now+60000,code:null,label:'Conditional savings',requirements:[],scope:'deal',evidence:'needs-verification',origin:'source-candidate',offerType:'text',value:null,additionalSavingCents:135,sourceLabel:'Listing',productIdentity:{itemId:'123',sellerId:'seller-A'},...patch});
test('Walmart published incremental amount stays conditional and seller-scoped',()=>{
  const offer=cartOfferFromCandidate(row(),now)!;assert.equal(offer.amountCents,135);assert.equal(offer.verified,false);assert.equal(offer.expiresAt,null);assert.equal(offer.sellerId,'seller-A');assert.deepEqual(offer.scope,{kind:'items',itemIds:['123']});assert.equal(offer.maximumEligibleQuantity,1);
  const result=evaluateCart({items:[{key:'one',title:'Product',quantity:2,itemId:'123',sellerId:'seller-A',unitPriceCents:2698}],offers:[offer],shopper:{channel:'shipping',beforeCharges:{taxCents:null,shippingCents:null,feesCents:null}},now:new Date(now).toISOString()});
  assert.equal(result.bestVerifiedPlan.discountCents,0);assert.equal(result.bestVerifiedPlan.payNowCents,null);assert.equal(result.offerAssessments[0].status,'needs_verification');assert.equal(result.offerAssessments[0].potentialSavingCents,135);
});
test('Non-Walmart, stale, unknown amount and mismatched product candidates never enter calculator',()=>{
  for(const patch of [{source:'amazon'},{retailerId:'target'},{validUntil:now},{additionalSavingCents:null},{productIdentity:{itemId:'456'}},{currency:'CAD'},{dealId:'walmart-123?x=1'}])assert.equal(cartOfferFromCandidate(row(patch),now),null);
});
test('A seller change is ineligible instead of borrowing a price from another seller',()=>{
  const offer=cartOfferFromCandidate(row(),now)!;
  const result=evaluateCart({items:[{key:'one',title:'Product',quantity:1,itemId:'123',sellerId:'seller-B',unitPriceCents:2698}],offers:[offer],shopper:{channel:'shipping',beforeCharges:{taxCents:null,shippingCents:null,feesCents:null}},now:new Date(now).toISOString()});
  assert.equal(result.offerAssessments[0].status,'ineligible');assert.equal(result.offerAssessments[0].potentialSavingCents,null);
});

test('unmodeled quantity and deferred rewards stay discoverable without entering arithmetic',()=>{
 for(const patch of [{additionalSavingCents:null,label:'Buy 2 eligible items',requirements:['Minimum quantity: 2. Review eligible variants.']},{label:'Earn Walmart Cash',requirements:['Reward earned later.']}]){
  const candidate=row(patch),notice=informationalCouponFromCandidate(candidate,now)!;assert.ok(notice);assert.equal(cartOfferFromCandidate(candidate,now),null);assert.equal(notice.sourceUrl,'https://www.walmart.com/ip/123');assert.deepEqual(notice.requirements,patch.requirements);assert.equal(notice.sellerId,'seller-A');assert.equal('amountCents' in notice,false);assert.equal('kind' in notice,false);
 }
 assert.equal(informationalCouponFromCandidate(row(),now),null,'modeled rows must not appear twice');
});

test('informational discoveries expire and enforce retailer and product identity',()=>{
 for(const patch of [{validUntil:now},{validUntil:NaN},{expiresAt:new Date(now).toISOString()},{expiresAt:'invalid'},{source:'amazon'},{retailerId:'target'},{currency:'CAD'},{catalogListingId:'invalid'},{productIdentity:{itemId:'456'}}])assert.equal(informationalCouponFromCandidate(row({additionalSavingCents:null,...patch}),now),null);
 const notice=informationalCouponFromCandidate(row({additionalSavingCents:null,catalogListingId:'wm1_'+'a'.repeat(64),productIdentity:{itemId:'123',sellerId:'seller-A',variantId:'variant-A',offerId:'offer-A'}}),now)!;
 const item={itemId:'123',catalogListingId:notice.catalogListingId,sellerId:'seller-A',variantId:'variant-A',listingOfferId:'offer-A'};
 assert.equal(informationalCouponMatchesItem(notice,item),true);for(const key of ['itemId','catalogListingId','sellerId','variantId','listingOfferId'])assert.equal(informationalCouponMatchesItem(notice,{...item,[key]:'other'}),false,key);
 assert.equal(informationalCouponMatchesItem(notice,{itemId:'123'}),false,'a listing-scoped offer cannot match only an item number');
});
