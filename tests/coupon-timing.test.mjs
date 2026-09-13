import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.SITE_DIR||fileURLToPath(new URL('../',import.meta.url));
const {discoverPromotions,bestCouponPlan}=await import(pathToFileURL(path.join(site,'lib/coupons.ts')).href);
const {cartOfferFromCandidate}=await import(pathToFileURL(path.join(site,'lib/cart-offers.ts')).href);
const {projectCouponCandidates}=await import(pathToFileURL(path.join(site,'lib/coupon-catalog.ts')).href);
const NOW=Date.parse('2026-09-13T12:00:00Z'),iso=offset=>new Date(NOW+offset).toISOString();
const deal=(patch={})=>({id:'oldnavy-123',source:'oldnavy',retailerId:'oldnavy',retailer:'Old Navy',title:'Example hoodie',category:'clothing',price:100,originalPrice:120,currency:'USD',discount:17,image:'',url:'https://oldnavy.gap.com/browse/product.do?pid=123',condition:'new',availability:'unknown',firstSeen:iso(-2000),lastChecked:iso(-1000),availableAt:null,endsAt:null,coupon:null,note:null,reference:'Advertised regular price',validUntil:NOW+120000,...patch});
const promotion=(patch={})=>({id:'extra',code:'SAVE20',label:'Extra 20% off',type:'percent',value:20,requirements:[],stackWith:[],expiresAt:iso(60000),...patch});
for(const text of [
 'Extra 20% off your next purchase with code NEXT20',
 'Extra 20% off a future order with code NEXT20',
 'Get +$10 off your next order with code NEXT10',
 'Extra 20% off with code SAVE20 after mail-in rebate',
])test('deferred offer stays out of current-item arithmetic: '+text,()=>{
 assert.deepEqual(discoverPromotions('oldnavy',text),[]);assert.equal(bestCouponPlan(deal({coupon:text}),NOW),null);
 const rows=projectCouponCandidates([deal({coupon:text})],{now:NOW});assert.equal(rows.length,1);assert.equal(rows[0].offerType,'text');assert.equal(rows[0].label,text);
});
test('structured promotion requirements cannot silently turn a later benefit into immediate savings',()=>{
 for(const requirements of [['Redeem on your next purchase.'],['Reward is a statement credit after purchase.'],['Receive the discount as a mail-in rebate.']])assert.equal(bestCouponPlan(deal({promotions:[promotion({requirements})]}),NOW),null,requirements.join(' '));
});
test('ordinary immediate, cardholder and membership coupons remain usable with their qualifications',()=>{
 for(const text of ['Extra 20% off with code SAVE20','Card Perk! Extra 20% off with code VIP20','Member extra 20% off with code MEMBER20']){
  const plan=bestCouponPlan(deal({coupon:text}),NOW);assert.equal(plan?.price,80,text);assert.ok(plan.requirements.length>0);
 }
});
test('a known Walmart later reward is not adapted into an immediate cart discount',()=>{
 const row={id:'walmart-123:cash',candidateId:'cash',dealId:'walmart-123',source:'walmart',retailerId:'walmart',retailer:'Walmart',title:'Example product',category:'home',price:20,currency:'USD',checkedAt:iso(-1000),expiresAt:iso(60000),validUntil:NOW+60000,code:null,label:'Earn $5 Walmart Cash after purchase',requirements:['Claim before purchase. Reward is credited after fulfillment.'],scope:'deal',evidence:'needs-verification',origin:'source-candidate',offerType:'text',value:null,additionalSavingCents:500,sourceLabel:'Saved listing'};
 assert.equal(cartOfferFromCandidate(row,NOW),null);
});
test('an immediate Walmart extra saving remains modeled without inventing later rewards',()=>{
 const row={id:'walmart-123:extra',candidateId:'extra',dealId:'walmart-123',source:'walmart',retailerId:'walmart',retailer:'Walmart',title:'Example product',category:'home',price:20,currency:'USD',checkedAt:iso(-1000),expiresAt:iso(60000),validUntil:NOW+60000,code:null,label:'Conditional $5 extra saving',requirements:['Confirm exact seller and variant.'],scope:'deal',evidence:'needs-verification',origin:'source-candidate',offerType:'text',value:null,additionalSavingCents:500,sourceLabel:'Saved listing'};
 assert.equal(cartOfferFromCandidate(row,NOW)?.kind,'amount');assert.equal(cartOfferFromCandidate(row,NOW)?.amountCents,500);
});
