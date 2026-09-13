import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCouponCandidates} from '../lib/coupon-catalog';
import {cartOfferFromCandidate} from '../lib/cart-offers';
import {evaluateCart,compareAddon,type CartItem,type CartOffer,type CartInput} from '../lib/cart-engine';
import {cartIdentityMatch} from '../lib/cart-identity';
import type {Deal} from '../lib/catalog';
const now=Date.parse('2026-09-13T12:00:00Z');
const deal=(identity:Record<string,string>={itemId:'123',sellerId:'seller-A',variantId:'blue',offerId:'offer-A'})=>({id:'walmart-123',source:'walmart',retailerId:'walmart',retailer:'Walmart',title:'Blue product',category:'home',price:26.98,currency:'USD',condition:'unknown',availability:'unknown',availableAt:null,endsAt:null,firstSeen:new Date(now-10000).toISOString(),lastChecked:new Date(now-1000).toISOString(),validUntil:now+60000,url:'https://www.walmart.com/ip/123',productIdentity:identity,couponCandidates:[{id:'promo-A:promo-offer-A:offer-A',title:'Conditional extra savings',code:null,requirements:['Exact seller: seller-A. Exact offer: offer-A.'],additionalSavingCents:135}]} as unknown as Deal);
const item=(extra:Partial<CartItem>={}):CartItem=>({key:'one',title:'Product',quantity:1,itemId:'123',sellerId:'seller-A',variantId:'blue',listingOfferId:'offer-A',unitPriceCents:2698,...extra});
const input=(items:CartItem[],offers:CartOffer[]):CartInput=>({items,offers,shopper:{channel:'shipping',beforeCharges:{shippingCents:null,taxCents:null,feesCents:null}},now:new Date(now).toISOString()});
const offer=(identity?:Record<string,string>)=>cartOfferFromCandidate(projectCouponCandidates([deal(identity)],{now})[0],now)!;
const assess=(items:CartItem[],selected=offer())=>evaluateCart(input(items,[selected])).offerAssessments[0];

test('Proposal preserves all exact product-identity dimensions through projection and mapper',()=>{
  const row=projectCouponCandidates([deal()],{now})[0];assert.deepEqual(row.productIdentity,deal().productIdentity);
  const mapped=cartOfferFromCandidate(row,now)!;assert.equal(mapped.variantId,'blue');assert.equal(mapped.listingOfferId,'offer-A');assert.equal(mapped.sellerId,'seller-A');assert.equal(mapped.verified,false);
});
test('A matching exact listing still shows conditional savings without adding to verified total',()=>{
  const result=evaluateCart(input([item()],[offer()]));assert.equal(result.offerAssessments[0].potentialSavingCents,135);assert.equal(result.offerAssessments[0].status,'needs_verification');assert.equal(result.bestVerifiedPlan.discountCents,0);
});
for(const [field,wrong] of [['sellerId','seller-B'],['variantId','red'],['listingOfferId','offer-B']] as const){
  test('Known '+field+' contradiction is ineligible, not conditional savings',()=>{const result=assess([item({[field]:wrong})]);assert.equal(result.status,'ineligible');assert.equal(result.potentialSavingCents,null);});
  test('Missing '+field+' under a known restriction has no computed amount',()=>{const result=assess([item({[field]:undefined})]);assert.equal(result.status,'needs_verification');assert.equal(result.potentialSavingCents,null);});
}
test('Known contradiction wins over another missing identity on the same line',()=>{assert.equal(cartIdentityMatch({variantId:'red'},{sellerId:'seller-A',variantId:'blue'}),'mismatch');const result=assess([item({sellerId:undefined,variantId:'red'})]);assert.equal(result.status,'ineligible');assert.equal(result.potentialSavingCents,null);});
test('Unknown price on a foreign variant does not block the known matching line',()=>{const result=assess([item(),item({key:'other',variantId:'red',unitPriceCents:null})]);assert.equal(result.status,'needs_verification');assert.equal(result.potentialSavingCents,135);});
test('Unknown identity on a possible qualifying line withholds the number even beside a matching line',()=>{assert.equal(assess([item(),item({key:'other',variantId:undefined})]).potentialSavingCents,null);});
test('Known exact candidate with missing price still withholds the amount',()=>{assert.equal(assess([item({unitPriceCents:null})]).potentialSavingCents,null);});
test('Known seller with periods is retained and conflicts remain ineligible',()=>{const selected=offer({itemId:'123',sellerId:'seller.A'});assert.equal(selected.sellerId,'seller.A');assert.equal(assess([item({sellerId:'seller-B'})],selected).status,'ineligible');});
test('Malformed present product identity cannot downgrade into unrestricted numeric savings',()=>{
  assert.equal(projectCouponCandidates([deal({itemId:'123',sellerId:'bad seller'})],{now}).length,0);
});
test('An unspecified source variant is unknown qualification, not an invented restriction',()=>{
  const selected=offer({itemId:'123',sellerId:'seller-A'});assert.equal(selected.variantId,undefined);assert.equal(assess([item({variantId:'red'})],selected).potentialSavingCents,135);
});
test('No matching item remains ineligible even when identity dimensions match',()=>{assert.equal(assess([item({itemId:'456'})]).status,'ineligible');});
test('Exact-variant allocation never discounts another same-product variant',()=>{
  const selected={...offer(),verified:true,expiresAt:new Date(now+60000).toISOString(),amountCents:500};
  const result=evaluateCart(input([item({unitPriceCents:1000}),item({key:'foreign',variantId:'red',unitPriceCents:100})],[selected]));
  assert.equal(result.bestVerifiedPlan.discountCents,500);assert.deepEqual(result.bestVerifiedPlan.allocations,[{offerId:selected.id,itemKey:'one',cents:500}]);
});
test('CompareAddon treats original variant or listing-offer edits as changed products',()=>{
  const base=input([item()],[]);base.shopper.beforeCharges={shippingCents:0,taxCents:0,feesCents:0,verified:true};base.items[0].priceVerified=true;
  for(const patch of [{variantId:'red'},{listingOfferId:'offer-B'}]){
    const candidate={...base,items:[{...base.items[0],...patch},item({key:'add',itemId:'456',priceVerified:true,unitPriceCents:0})]};
    const result=compareAddon(base,candidate);assert.equal(result.status,'original_items_changed');assert.equal(result.netImmediateBenefitCents,null);
  }
});
test('Malformed identity values fail validation before calculations',()=>{
  assert.throws(()=>evaluateCart(input([item({variantId:''})],[offer()])));
  assert.throws(()=>evaluateCart(input([item()],[{...offer(),listingOfferId:'bad\nID'}])));
});
