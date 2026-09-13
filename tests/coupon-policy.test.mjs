import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const site=process.env.SITE_DIR||fileURLToPath(new URL('../',import.meta.url));
const {bestCouponPlan,discoverPromotions,additionalCouponTerms}=await import(pathToFileURL(path.join(site,'lib/coupons.ts')));
const {cartOfferFromCandidate}=await import(pathToFileURL(path.join(site,'lib/cart-offers.ts')));
const NOW=Date.parse('2026-09-13T16:00:00Z'),iso=offset=>new Date(NOW+offset).toISOString();
const promotion=(patch={})=>({id:'save',code:'SAVE20',label:'Extra 20% off',type:'percent',value:20,requirements:[],stackWith:[],expiresAt:iso(60000),...patch});
const deal=(patch={})=>({price:100,source:'oldnavy',coupon:'Extra 20% off with code SAVE20',...patch});
const walmart=(patch={})=>({id:'walmart-123:reward',dealId:'walmart-123',source:'walmart',retailerId:'walmart',currency:'USD',validUntil:NOW+60000,expiresAt:iso(60000),label:'Conditional $5 extra saving',requirements:['Confirm seller and variant.'],offerType:'text',value:null,additionalSavingCents:500,...patch});

test('known later requirement remains visible, including its code',()=>{
 const later=promotion({requirements:['Valid only on a later order.']});
 assert.deepEqual(additionalCouponTerms(deal({promotions:[later]}),NOW),[{id:'save',code:'SAVE20',label:'Extra 20% off',requirements:['Valid only on a later order.']}]);
});
test('regression: later-order eligibility alone excludes current-price arithmetic',()=>{
 assert.equal(bestCouponPlan(deal({promotions:[promotion({requirements:['Valid only on a later order.']})]}),NOW),null);
});
test('regression: next online order does not become an immediate coupon',()=>{
 const text='Extra 20% off your next online order with code NEXT20';
 assert.deepEqual(discoverPromotions('oldnavy',text),[]);
 assert.equal(bestCouponPlan(deal({coupon:text}),NOW),null);
});
test('regression: next eligible purchase does not become an immediate coupon',()=>{
 assert.equal(bestCouponPlan(deal({promotions:[promotion({requirements:['Redeem only on your next eligible purchase.']})]}),NOW),null);
});
test('regression: hyphenated cash-back is not subtracted at checkout',()=>{
 const text='Extra 20% off as cash-back with code SAVE20';
 assert.deepEqual(discoverPromotions('oldnavy',text),[]);
 assert.equal(bestCouponPlan(deal({coupon:text}),NOW),null);
});
test('regression: Walmart Cash without an earn/receive verb stays out of immediate cart math',()=>{
 assert.equal(cartOfferFromCandidate(walmart({label:'Get $5 Walmart Cash',requirements:['Credited after fulfillment.']}),NOW),null);
});
test('expired or empty authoritative collections do not revive the old raw coupon',()=>{
 for(const patch of [{promotions:[]},{couponCandidates:[]},{promotions:[promotion({expiresAt:iso(-1)})]},{couponCandidates:[{id:'gone',title:'Expired coupon',code:'SAVE20',requirements:[],expiresAt:iso(-1)}]}]){
  assert.deepEqual(additionalCouponTerms(deal(patch),NOW),[]);
  assert.equal(bestCouponPlan(deal(patch),NOW),null);
 }
});
test('current unmodeled candidate preserves code and requirements',()=>{
 const candidate={id:'gift',title:'Free gift with eligible purchase',code:'GIFT',requirements:['Choose the qualifying item.'],expiresAt:iso(60000)};
 assert.deepEqual(additionalCouponTerms(deal({couponCandidates:[candidate]}),NOW),[{id:'gift',label:candidate.title,code:'GIFT',requirements:candidate.requirements}]);
 assert.equal(bestCouponPlan(deal({couponCandidates:[candidate]}),NOW),null);
});
test('ordinary immediate coupon, membership qualification and cart saving remain intact',()=>{
 for(const text of ['Extra 20% off with code SAVE20','Rewards members extra 20% off with code MEMBER20','Cardholder extra 20% off with code CARD20'])assert.equal(bestCouponPlan(deal({coupon:text}),NOW)?.price,80);
 assert.equal(cartOfferFromCandidate(walmart(),NOW)?.amountCents,500);
});
