import test from 'node:test';
import assert from 'node:assert/strict';
import {compareAddonEstimate} from '../lib/addon-estimates';
import {evaluateCart,type CartInput,type CartItem,type CartOffer} from '../lib/cart-engine';

const NOW='2026-09-13T12:00:00Z';
const line=(key='a',price:number|null=1000,quantity=1,changes:Partial<CartItem>={}):CartItem=>({key,title:'Synthetic '+key,itemId:key==='a'?'123':'456',quantity,unitPriceCents:price,priceVerified:false,...changes});
const offer=(id='x',changes:Partial<CartOffer>={}):CartOffer=>({id,title:'Synthetic '+id,kind:'amount',mechanism:'seller_code',amountCents:200,scope:{kind:'cart'},channel:'any',expiresAt:null,verified:false,...changes});
const input=(items:CartItem[]=[line()],offers:CartOffer[]=[]):CartInput=>({items,offers,now:NOW,shopper:{channel:'shipping',beforeCharges:{shippingCents:null,taxCents:null,feesCents:null,verified:false}}});
function check(basket:CartInput,addon:CartItem){
 const original=structuredClone(basket),extra=structuredClone(addon);
 const result=compareAddonEstimate(basket,addon);
 assert.deepEqual(basket,original);assert.deepEqual(addon,extra);
 if(result.status==='conditional'){
  assert.equal(result.netMerchandiseBenefitCents,result.extraImmediateDiscountCents!-result.extraItemCostCents!);
  assert.equal(result.netMerchandiseBenefitCents,result.before.merchandiseAfterCents!-result.after.merchandiseAfterCents!);
 }
 return result;
}

test('manual threshold unlock counts the full addition cost and remains conditional',()=>{
 const basket=input([line('a',9000)],[offer('threshold',{amountCents:2000,minimumSpendCents:10000})]);
 const r=check(basket,line('b',1000));
 assert.equal(evaluateCart(basket).bestVerifiedPlan.discountCents,0);
 assert.equal(r.status,'conditional');assert.equal(r.outcome,'may_reduce_merchandise');
 assert.equal(r.before.kind,'none');assert.equal(r.before.merchandiseAfterCents,9000);
 assert.equal(r.after.offerId,'threshold');assert.equal(r.after.merchandiseAfterCents,8000);
 assert.equal(r.extraItemCostCents,1000);assert.equal(r.extraImmediateDiscountCents,2000);assert.equal(r.netMerchandiseBenefitCents,1000);
 assert.match(r.requirements.join(' '),/unverified/);assert.match(r.requirements.join(' '),/Shipping, tax and other fees are excluded/);
});
test('already available baseline coupon reduces incremental benefit',()=>{
 const r=check(input([line('a',9000)],[offer('old',{amountCents:1500}),offer('new',{amountCents:2000,minimumSpendCents:10000})]),line('b',1000));
 assert.equal(r.before.offerId,'old');assert.equal(r.after.offerId,'new');assert.equal(r.netMerchandiseBenefitCents,-500);assert.equal(r.outcome,'increases_merchandise');
});
test('different best single offers are selected independently on both baskets',()=>{
 const r=check(input([line('a',1000)],[offer('item',{amountCents:600,scope:{kind:'items',itemIds:['123']}}),offer('half',{kind:'percent',percentBps:5000,minimumSpendCents:1500})]),line('b',500));
 assert.equal(r.before.offerId,'item');assert.equal(r.after.offerId,'half');assert.equal(r.extraImmediateDiscountCents,150);assert.equal(r.netMerchandiseBenefitCents,-350);
});
test('no coupon still compares merchandise honestly',()=>{
 const r=check(input(),line('b',299,2));assert.equal(r.before.discountCents,0);assert.equal(r.after.discountCents,0);assert.equal(r.netMerchandiseBenefitCents,-598);
});
test('quantities and zero-cent additions are real numbers',()=>{
 const r=check(input([line('a',100,2)],[offer('qty',{minimumQuantity:3,amountCents:50})]),line('b',0));
 assert.equal(r.extraItemCostCents,0);assert.equal(r.extraImmediateDiscountCents,50);assert.equal(r.netMerchandiseBenefitCents,50);
 assert.equal(r.immediateOffers[0].before.threshold.quantityGap,1);assert.equal(r.immediateOffers[0].after.threshold.quantityGap,0);
});
test('discount equal to added cost is no merchandise improvement',()=>{
 const r=check(input([line('a',1000)],[offer('x',{minimumSpendCents:1200,amountCents:200})]),line('b',200));assert.equal(r.netMerchandiseBenefitCents,0);assert.equal(r.outcome,'same_merchandise');
});
test('rounding reuses the real percent assessment without float dollars',()=>{
 const r=check(input([line('a',199,3)],[offer('third',{kind:'percent',percentBps:3333})]),line('b',1));
 assert.equal(r.before.discountCents,198);assert.equal(r.after.discountCents,199);assert.equal(r.netMerchandiseBenefitCents,0);
});
test('never invents stacking even when mutual stacking is permitted',()=>{
 const offers=[offer('a',{amountCents:500,allowedWith:['b'],applyOrder:0,verified:true,sourceUrl:'https://www.walmart.com/',expiresAt:'2026-09-14T00:00:00Z'}),offer('b',{amountCents:400,allowedWith:['a'],applyOrder:1,verified:true,sourceUrl:'https://www.walmart.com/',expiresAt:'2026-09-14T00:00:00Z'})];
 const basket=input([line('a',2000)],offers);assert.equal(evaluateCart(basket).bestVerifiedPlan.discountCents,900);
 const r=check(basket,line('b',100));assert.equal(r.before.discountCents,500);assert.equal(r.after.discountCents,500);assert.equal(r.status,'conditional');
});
test('ties choose eligible before conditional, then stable ID independent of offer order',()=>{
 const good=offer('z',{verified:true,expiresAt:'2026-09-14T00:00:00Z',sourceUrl:'https://www.walmart.com/'}),pending=offer('a');
 assert.equal(check(input(undefined,[pending,good]),line('b')).before.offerId,'z');
 for(const offers of [[offer('z'),offer('a')],[offer('a'),offer('z')]])assert.equal(check(input(undefined,offers),line('b')).before.offerId,'a');
});
test('zero maximum saving selects no offer',()=>{
 const r=check(input(undefined,[offer('zero',{maximumSavingCents:0})]),line('b'));assert.equal(r.before.kind,'none');assert.equal(r.immediateOffers[0].before.potentialSavingCents,0);
});
test('maximum eligible quantity uses engine cheapest-unit cap on each basket',()=>{
 const r=check(input([line('a',199)],[offer('cap',{amountCents:150,maximumEligibleQuantity:1})]),line('b',99));
 assert.equal(r.before.discountCents,150);assert.equal(r.after.discountCents,99);assert.equal(r.extraImmediateDiscountCents,-51);assert.equal(r.netMerchandiseBenefitCents,-150);
});
test('an unknown original price blocks net even when the coupon targets a different priced item',()=>{
 const r=check(input([line('a',1000),line('x',null,1,{itemId:'999'})],[offer('exact',{scope:{kind:'items',itemIds:['123']}})]),line('b',100));
 assert.equal(r.status,'unknown');assert.equal(r.netMerchandiseBenefitCents,null);
});
test('unknown add-on price blocks both net and extra item cost',()=>{
 const r=check(input(),line('b',null));assert.equal(r.status,'unknown');assert.equal(r.extraItemCostCents,null);assert.equal(r.extraImmediateDiscountCents,null);
});
test('missing baseline item ID cannot manufacture an exact-item threshold unlock',()=>{
 const basket=input([line('a',1000),line('u',2000,1,{itemId:undefined})],[offer('exact',{amountCents:2500,minimumSpendCents:3000,scope:{kind:'items',itemIds:['123']}})]);
 assert.equal(evaluateCart(basket).offerAssessments[0].status,'ineligible');
 const r=check(basket,line('b',2000,1,{itemId:'123'}));
 assert.equal(r.before.kind,'unknown');assert.equal(r.after.kind,'unknown');assert.equal(r.netMerchandiseBenefitCents,null);
 assert.equal(r.immediateOffers[0].before.status,'needs_verification');assert.equal(r.immediateOffers[0].before.potentialSavingCents,null);assert.equal(r.immediateOffers[0].after.potentialSavingCents,null);
 assert.equal(r.immediateOffers[0].before.threshold.spendGapCents,null);
});
test('missing item ID blocks even when some known scoped items yield an engine amount',()=>{
 const basket=input([line(),line('u',2000,1,{itemId:undefined})],[offer('exact',{scope:{kind:'items',itemIds:['123']},kind:'percent',percentBps:5000})]);
 assert.equal(evaluateCart(basket).offerAssessments[0].potentialSavingCents,500);
 const r=check(basket,line('b',100));assert.equal(r.before.discountCents,null);assert.equal(r.immediateOffers[0].before.potentialSavingCents,null);
});
for(const field of ['sellerId','variantId','listingOfferId'] as const)test('required unknown '+field+' has no conditional amount',()=>{
 const r=check(input(undefined,[offer('exact',{[field]:'required'})]),line('b',100));
 assert.equal(r.netMerchandiseBenefitCents,null);assert.equal(r.before.kind,'unknown');assert.deepEqual(r.before.unresolvedOfferIds,['exact']);assert.equal(r.immediateOffers[0].before.potentialSavingCents,null);
});
for(const field of ['sellerId','variantId','listingOfferId'] as const)test('known conflicting '+field+' on unidentified item is irrelevant',()=>{
 const basket=input([line('a',1000,1,{[field]:'yes'}),line('u',2000,1,{itemId:undefined,[field]:'no'})],[offer('exact',{scope:{kind:'items',itemIds:['123']},[field]:'yes'})]);
 const r=check(basket,line('b',100,1,{itemId:'999',[field]:'yes'}));assert.equal(r.status,'conditional');assert.equal(r.before.discountCents,200);assert.equal(r.immediateOffers[0].before.threshold.hasUnknownIdentity,false);
});
for(const changes of [{channel:'pickup' as const},{expiresAt:NOW},{mechanism:'paper_manufacturer' as const}] )test('decisive channel/expiry restriction remains ineligible with unknown item ID '+JSON.stringify(changes),()=>{
 const r=check(input([line('u',1000,1,{itemId:undefined})],[offer('exact',{scope:{kind:'items',itemIds:['123']},...changes})]),line('b',100,1,{itemId:'123'}));
 assert.equal(r.status,'conditional');assert.equal(r.before.kind,'none');assert.equal(r.after.kind,'none');assert.equal(r.immediateOffers[0].before.status,'ineligible');assert.equal(r.immediateOffers[0].before.potentialSavingCents,null);
});
test('known wrong item IDs and known incompatible seller remain ineligible, never amounts',()=>{
 for(const basket of [input([line('a',1000,1,{itemId:'999'})],[offer('x',{scope:{kind:'items',itemIds:['123']}})]),input([line('a',1000,1,{sellerId:'no'})],[offer('x',{sellerId:'yes'})])]){
  const r=check(basket,line('b',100,1,{itemId:'999',sellerId:'no'}));assert.equal(r.before.kind,'none');assert.equal(r.immediateOffers[0].before.status,'ineligible');assert.equal(r.immediateOffers[0].before.potentialSavingCents,null);
 }
});
test('claim, account, source and expiry requirements remain visible on a conditional amount',()=>{
 const r=check(input(undefined,[offer('x',{requiresClip:true,requiresAccountEligibility:true})]),line('b',100));
 assert.equal(r.before.discountCents,200);assert.equal(r.immediateOffers[0].before.status,'needs_verification');
 for(const word of ['Claim','account','HTTPS','expiry','exact rules'])assert.ok(r.before.requirements.some(x=>x.includes(word)),word);
});
test('threshold gaps count only exact eligible merchandise and units',()=>{
 const r=check(input([line('a',400,2),line('x',9000,2,{itemId:'999'})],[offer('x',{scope:{kind:'items',itemIds:['123']},minimumSpendCents:1000,minimumQuantity:3})]),line('b',200,1,{itemId:'123'}));
 const t=r.immediateOffers[0];assert.equal(t.before.threshold.eligibleSpendCents,800);assert.equal(t.before.threshold.spendGapCents,200);assert.equal(t.before.threshold.quantityGap,1);assert.equal(t.after.threshold.spendGapCents,0);assert.equal(t.after.threshold.quantityGap,0);
});
test('a future reward never pays for the added item today',()=>{
 const r=check(input([line('a',1000)],[offer('cash',{kind:'future_cash',mechanism:'manufacturer_cash',amountCents:5000,minimumSpendCents:1100})]),line('b',100));
 assert.equal(r.before.discountCents,0);assert.equal(r.after.discountCents,0);assert.equal(r.netMerchandiseBenefitCents,-100);assert.equal(r.futureCashOffers[0].after.potentialSavingCents,5000);assert.equal(r.immediateOffers.length,0);
});
test('unknown future Cash does not block an otherwise known immediate comparison',()=>{
 const r=check(input(undefined,[offer('cash',{kind:'future_cash',sellerId:'unknown'}),offer('now')]),line('b',100));assert.equal(r.status,'conditional');assert.equal(r.netMerchandiseBenefitCents,-100);assert.equal(r.futureCashOffers[0].before.potentialSavingCents,null);
});
test('paper and Cash on one item are standalone alternatives, not stacked earnings',()=>{
 const basket=input([line()],[offer('paper',{mechanism:'paper_manufacturer',scope:{kind:'items',itemIds:['123']},channel:'in_store'}),offer('cash',{mechanism:'manufacturer_cash',kind:'future_cash',scope:{kind:'items',itemIds:['123']},amountCents:500})]);basket.shopper.channel='in_store';
 const r=check(basket,line('b',100));assert.equal(r.before.offerId,'paper');assert.equal(r.before.discountCents,200);assert.equal(r.futureCashOffers[0].before.potentialSavingCents,500);assert.match(r.requirements.join(' '),/not rewards combined/);
});
test('fees and quotes never leak into merchandise-only arithmetic',()=>{
 const basket=input(undefined,[offer()]);basket.shopper.beforeCharges={shippingCents:100000,taxCents:123,feesCents:321,verified:true};basket.shopper.afterQuote={shippingCents:0,taxCents:0,feesCents:0,verified:true,immediateOfferIds:['x']};
 const r=check(basket,line('b',100));assert.equal(r.netMerchandiseBenefitCents,-100);assert.equal(r.before.merchandiseAfterCents,800);assert.equal(r.status,'conditional');
});
test('bounds allow exactly 50 lines and 500 total units with exact large cents',()=>{
 const items=Array.from({length:49},(_,i)=>line('k'+i,100000000,10));
 const r=check(input(items),line('last',100000000,10));assert.equal(r.extraItemCostCents,1000000000);assert.equal(r.after.subtotalCents,50000000000);assert.equal(r.netMerchandiseBenefitCents,-1000000000);
});
test('bounds reject a 51st line, 501st unit, quantity100 and duplicated item key',()=>{
 const fifty=Array.from({length:50},(_,i)=>line('k'+i));assert.throws(()=>compareAddonEstimate(input(fifty),line('extra')));
 const five=Array.from({length:5},(_,i)=>line('k'+i,1,99));assert.throws(()=>compareAddonEstimate(input([...five,line('f',1,5)]),line('extra',1)));
 assert.throws(()=>compareAddonEstimate(input(),line('extra',1,100)));assert.throws(()=>compareAddonEstimate(input(),line('a')));
});
test('ten offers are bounded and an eleventh is rejected',()=>{
 const offers=Array.from({length:10},(_,i)=>offer('x'+i,{amountCents:i+1}));assert.equal(check(input(undefined,offers),line('b')).before.discountCents,10);assert.throws(()=>compareAddonEstimate(input(undefined,[...offers,offer('extra')]),line('b')));
});
test('rejects invalid cents, quantities, item ID, timestamp and offer metadata through actual engine validation',()=>{
 for(const price of [-1,0.5,NaN,Infinity,100000001])assert.throws(()=>compareAddonEstimate(input(),line('b',price)));
 assert.throws(()=>compareAddonEstimate(input(),line('b',1,0)));assert.throws(()=>compareAddonEstimate(input(),line('b',1,1,{itemId:'not-an-id'})));
 assert.throws(()=>compareAddonEstimate({...input(),now:'yesterday'},line('b')));assert.throws(()=>compareAddonEstimate(input(undefined,[offer('bad',{kind:'percent',percentBps:10001})]),line('b')));
});
