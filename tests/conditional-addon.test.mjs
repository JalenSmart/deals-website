import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL,fileURLToPath} from 'node:url';
const modulePath=process.env.ADDON_ESTIMATE_MODULE??fileURLToPath(new URL('../lib/addon-estimates.ts',import.meta.url));
const {compareAddonEstimate}=await import(pathToFileURL(modulePath).href);
const now='2026-09-13T12:00:00.000Z';
const expiry='2026-09-14T12:00:00.000Z';
const item=(key,price,extra={})=>({key,title:key,quantity:1,unitPriceCents:price,itemId:'123',...extra});
const offer=(id,amount,extra={})=>({id,title:id,kind:'amount',mechanism:'other',scope:{kind:'cart'},amountCents:amount,channel:'any',expiresAt:expiry,verified:false,sourceUrl:'https://www.walmart.com/ip/123',...extra});
const input=(items,offers)=>({items,offers,shopper:{channel:'shipping',beforeCharges:{shippingCents:null,taxCents:null,feesCents:null}},now});
const compare=(items,offers,addon)=>compareAddonEstimate(input(items,offers),addon);
function unknown(result){assert.equal(result.status,'unknown');assert.equal(result.outcome,'unknown');assert.equal(result.netMerchandiseBenefitCents,null);}

test('unidentified original item cannot create a false positive minimum-spend unlock',()=>{
 const offers=[offer('threshold',2500,{scope:{kind:'items',itemIds:['123']},minimumSpendCents:3000})];
 const unresolved=compare([item('known',1000),item('unidentified',2000,{itemId:undefined})],offers,item('extra',2000));
 unknown(unresolved);
 const resolved=compare([item('known',1000),item('unidentified',2000)],offers,item('extra',2000));
 assert.equal(resolved.netMerchandiseBenefitCents,-2000);
});
test('unknown sole baseline item must not be labeled a zero-discount baseline',()=>{
 unknown(compare([item('old',3000,{itemId:undefined})],[offer('target',2500,{scope:{kind:'items',itemIds:['123']}})],item('extra',1000)));
});
test('unknown candidate product cannot support a definite costs-more result',()=>{
 unknown(compare([item('old',2000)],[offer('target',3000,{scope:{kind:'items',itemIds:['123']},minimumSpendCents:3000})],item('extra',1000,{itemId:undefined})));
});
test('known seller contradiction excludes otherwise unknown product identity',()=>{
 const r=compare([item('old',3000,{itemId:undefined,sellerId:'B'})],[offer('target',1000,{scope:{kind:'items',itemIds:['123']},sellerId:'A'})],item('extra',500,{itemId:'999',sellerId:'B'}));
 assert.equal(r.status,'conditional');assert.equal(r.netMerchandiseBenefitCents,-500);
});
for(const [name,fields] of [['expired',{expiresAt:now}],['wrong channel',{channel:'pickup'}]])test(`${name} offer cannot become an unknown comparison blocker`,()=>{
 const r=compare([item('old',3000,{itemId:undefined})],[offer('target',1000,{scope:{kind:'items',itemIds:['123']},...fields})],item('extra',500));
 assert.equal(r.status,'conditional');assert.equal(r.netMerchandiseBenefitCents,-500);
});
test('known baseline coupon is independently chosen before candidate threshold coupon',()=>{
 const r=compare([item('old',3000)],[offer('baseline',1000),offer('threshold',2000,{minimumSpendCents:3500})],item('extra',500));
 assert.equal(r.before.discountCents,1000);assert.equal(r.after.discountCents,2000);
 assert.equal(r.extraImmediateDiscountCents,1000);assert.equal(r.netMerchandiseBenefitCents,500);
 assert.equal(r.before.offerId,'baseline');assert.equal(r.after.offerId,'threshold');
});
test('standalone numeric offers never stack even if adding unlocks several',()=>{
 const r=compare([item('old',1000)],[offer('a',500,{minimumSpendCents:2000}),offer('b',700,{minimumSpendCents:2000})],item('extra',1000));
 assert.equal(r.after.discountCents,700);assert.equal(r.netMerchandiseBenefitCents,-300);
});
test('future Cash is not an immediate discount or net merchandise benefit',()=>{
 const r=compare([item('old',1000)],[offer('cash',10000,{kind:'future_cash',mechanism:'manufacturer_cash',minimumSpendCents:1500,requiresClip:true})],item('extra',500));
 assert.equal(r.before.discountCents,0);assert.equal(r.after.discountCents,0);assert.equal(r.netMerchandiseBenefitCents,-500);
 assert.equal(r.futureCashOffers.length,1);assert.equal(r.immediateOffers.length,0);
});
test('percentage flooring and unit caps use actual engine potential on each side',()=>{
 const r=compare([item('old',101)],[offer('percent',1,{kind:'percent',percentBps:3333,maximumEligibleQuantity:1})],item('extra',50));
 assert.equal(r.before.discountCents,33);assert.equal(r.after.discountCents,16);assert.equal(r.netMerchandiseBenefitCents,-67);
});
test('known variant or listing mismatch prevents a threshold unlock',()=>{
 for(const field of ['variantId','listingOfferId']){
  const r=compare([item('old',1000,{[field]:'A'})],[offer('exact',1500,{minimumSpendCents:2000,[field]:'A'})],item('extra',1000,{[field]:'B'}));
  assert.equal(r.after.discountCents,0);assert.equal(r.netMerchandiseBenefitCents,-1000);
 }
});
test('unknown exact seller, variant and listing make a threshold comparison unknown',()=>{
 for(const field of ['sellerId','variantId','listingOfferId'])unknown(compare([item('old',1000)],[offer('exact',1500,{minimumSpendCents:2000,[field]:'A'})],item('extra',1000,{[field]:'A'})));
});
test('unknown item prices preserve null comparisons despite known discounts',()=>{
 unknown(compare([item('old',null)],[offer('a',500)],item('extra',1000)));
 unknown(compare([item('old',1000)],[offer('a',500)],item('extra',null)));
});
test('comparison never changes original cart, verification flags, prices or offers',()=>{
 const data=input([item('old',3000)],[offer('a',1000)]),addon=item('extra',500);
 const before=JSON.stringify({data,addon});const r=compareAddonEstimate(data,addon);
 assert.equal(JSON.stringify({data,addon}),before);assert.equal(data.offers[0].verified,false);
 assert.equal(r.status,'conditional');assert.match(r.requirements.join(' '),/Shipping, tax/);
});
