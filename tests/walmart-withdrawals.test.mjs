import test from 'node:test';
import assert from 'node:assert/strict';

import {parseWalmart} from '../lib/retail-parsers.js';
const product=(patch={})=>({__typename:'Product',usItemId:'123',name:'Fixture product',canonicalUrl:'/ip/Fixture/123',sellerId:'SELLER-A',sellerName:'Fixture seller',offerId:'OFFER-A',availabilityStatusV2:{value:'IN_STOCK'},priceInfo:{linePrice:'$10',wasPrice:'$20'},...patch});
const html=(items,result={})=>'<script id="__NEXT_DATA__">'+JSON.stringify({props:{pageProps:{initialData:{searchResult:{itemStacks:[{items}],...result}}}}})+'</script>';
const parse=items=>parseWalmart(html(items));
test('explicit supported no-markdown and out-of-stock observations withdraw exact IDs',()=>{
 for(const p of [product({priceInfo:{linePrice:'$20',wasPrice:'$20'}}),product({priceInfo:{linePrice:'$21',wasPrice:'$20'}}),product({availabilityStatusV2:{value:'OUT_OF_STOCK'}})]){const batch=parse([p]);assert.deepEqual(batch.withdraw,['walmart-123']);assert.deepEqual(batch.deals,[]);assert.deepEqual(batch.observedIds,['walmart-123']);}
});
test('missing, malformed, hidden and weight prices never publish or withdraw, even for stock labels',()=>{
 for(const priceInfo of [undefined,{}, {linePrice:'$NaN',wasPrice:'$20'}, {linePrice:'$20',wasPrice:'$20',priceDisplayCondition:'SEE_CART'},{linePrice:'$20',wasPrice:'$20',submapType:'MAP'},{linePrice:'$20',wasPrice:'$20',finalCostByWeight:true}])for(const value of ['IN_STOCK','OUT_OF_STOCK']){const batch=parse([product({priceInfo,availabilityStatusV2:{value}})]);assert.deepEqual(batch.withdraw,[]);assert.deepEqual(batch.deals,[]);}
});
test('missing Was or any unsupported promotion is not evidence a prior discount ended',()=>{
 for(const p of [product({priceInfo:{linePrice:'$10',wasPrice:null}}),product({priceInfo:{linePrice:'$20',wasPrice:'$20'},promoDiscount:{type:'BUY_MORE_SAVINGS'}}),product({priceInfo:{linePrice:'$20',wasPrice:'$20'},promoDiscount:{}})]){assert.deepEqual(parse([p]).withdraw,[]);}
});
test('exact safe SKU links are required for withdrawals and publications',()=>{
 for(const canonicalUrl of ['/ip/Other/999','http://www.walmart.com/ip/123','https://evil.test/ip/123','https://x@www.walmart.com/ip/123','https://www.walmart.com:444/ip/123','https:\\www.walmart.com\\ip\\123',null])for(const value of ['IN_STOCK','OUT_OF_STOCK']){const b=parse([product({canonicalUrl,availabilityStatusV2:{value}})]);assert.deepEqual(b.withdraw,[]);assert.deepEqual(b.deals,[]);}
});
test('contradictory seller, offer, variant, current/Was price or stock duplicates suppress the entire ID',()=>{
 for(const patch of [{sellerId:'SELLER-B'},{sellerId:null},{offerId:'OFFER-B'},{variantId:'V-B'},{priceInfo:{linePrice:'$11',wasPrice:'$20'}},{priceInfo:{linePrice:'$10',wasPrice:'$30'}},{priceInfo:{linePrice:'$NaN',wasPrice:'$20'}},{availabilityStatusV2:{value:'OUT_OF_STOCK'}}]){
  for(const rows of [[product(),product(patch)],[product(patch),product()]]){const b=parse(rows);assert.deepEqual(b.deals,[]);assert.deepEqual(b.withdraw,[]);}
 }
 const b=parse([product({availabilityStatusV2:{value:'OUT_OF_STOCK'}}),product({availabilityStatusV2:{value:'OUT_OF_STOCK'},sellerId:'SELLER-B'})]);assert.deepEqual(b.withdraw,[]);
});
test('equivalent duplicated products publish once, with coupon candidates preserved',()=>{
 const p=product({promoDiscount:{type:'CONFIG_PROMO',promotionId:'PROMO',promoOffer:'P-OFFER',discountEligible:true,min:1,discount:1,expiry:'2099-01-01T00:00:00Z'}});const b=parse([p,structuredClone(p)]);assert.equal(b.deals.length,1);assert.equal(b.deals[0].couponCandidates[0].additionalSavingCents,100);assert.deepEqual(b.withdraw,[]);
});
test('bad duplicate link suppresses a valid counterpart; omission never causes blanket deletion',()=>{
 assert.deepEqual(parse([product(),product({canonicalUrl:'/ip/Other/999'})]).deals,[]);
 assert.deepEqual(parse([]).withdraw,[]);assert.equal(parse([]).snapshot,false);
});
test('actual errors and partial responses fail, empty diagnostics remain accepted',()=>{
 const errors={source:'sis',errors:[],errorCodes:null};assert.equal(parseWalmart(html([product()],{errorResponse:errors})).deals.length,1);
 assert.throws(()=>parseWalmart(html([product()],{errorResponse:{errors:['failure']}})));
 assert.throws(()=>parseWalmart(html([product()],{itemStacks:[{items:[product()],meta:{isPartialResult:true}}]})));
});
