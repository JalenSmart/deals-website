import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {SourceError} from '../lib/retailer-core';
import {parseSams as sams} from '../lib/retail-parsers.js';
import {parseRei as rei} from '../lib/retailers';
import {collectNeweggPages,requireRequestedPage} from '../lib/retail-source-integrity.js';
const samProduct=(patch={})=>({__typename:'Product',usItemId:'123',name:'Fixture product',canonicalUrl:'/ip/Fixture/123',sellerId:'SELLER-A',offerId:'OFFER-A',priceInfo:{linePrice:'$10',wasPrice:'$20'},availabilityStatusV2:{value:'IN_STOCK'},isOutOfStock:false,promotionMessages:[],...patch});
const samHtml=(items,patch={})=>'<script id="__NEXT_DATA__">'+JSON.stringify({props:{pageProps:{initialData:{pageMetadata:{location:{postalCode:'10001',city:'New York',stateOrProvinceCode:'NY',storeId:'123',addressLineOne:'DO NOT PUBLISH'}},searchResult:{itemStacks:[{meta:{stackType:'DEFAULT',isSponsored:false,isPartialResult:false},items}],paginationV2:{pageProperties:{page:1,stores:'123'},maxPage:3},...patch}}}}})+'</script>';
const reiProduct=(patch={})=>({prodId:'123',title:'Fixture product',brand:'Fixture',link:'/product/123/fixture',available:true,displayPrice:{min:10,max:10,compareAt:20},...patch});
const reiHtml=(results,patch={})=>'<script id="initial-props">'+JSON.stringify({ProductSearch:{products:{searchResults:{results,searchRequest:{page:'1'},pagination:{totalPages:3,nextPage:{queryString:'?page=2'}},...patch}}}})+'</script>';
const noOutput=batch=>{assert.deepEqual(batch.deals,[]);assert.deepEqual(batch.withdraw,[]);};

test('Sam’s exact price and source location survive without raw address data',()=>{const b=sams(samHtml([samProduct()]));assert.equal(b.deals[0].price,10);assert.equal(b.deals[0].sourceLocation.storeId,'123');assert.equal(b.deals[0].membershipRequired,true);assert.equal(b.deals[0].url,'https://www.samsclub.com/ip/Fixture/123');assert.equal(JSON.stringify(b).includes('DO NOT PUBLISH'),false);});
test('Sam’s only exact observed stock or supported no-markdown evidence withdraws',()=>{
 for(const patch of [{isOutOfStock:true,availabilityStatusV2:null},{isOutOfStock:undefined,availabilityStatusV2:{value:'OUT_OF_STOCK'}},{priceInfo:{linePrice:'$20',wasPrice:'$20'}}])assert.deepEqual(sams(samHtml([samProduct(patch)])).withdraw,['samsclub-123']);
 for(const patch of [{priceInfo:{linePrice:'$20',wasPrice:null}},{priceInfo:{linePrice:'$20',wasPrice:'$20'},promotionMessages:[{message:'Conditional extra savings'}]},{priceInfo:{linePrice:'$20',wasPrice:'$20'},promotionMessages:[{type:'UNKNOWN_PROMO'}]}])assert.deepEqual(sams(samHtml([samProduct(patch)])).withdraw,[]);
 noOutput(sams(samHtml([samProduct({isOutOfStock:true,availabilityStatusV2:{value:'IN_STOCK'}})])));
 noOutput(sams(samHtml([samProduct({isOutOfStock:false,availabilityStatusV2:{value:'OUT_OF_STOCK'}})])));
});
test('Sam’s missing/range/hidden/weight prices do not delete earlier offers',()=>{
 for(const priceInfo of [undefined,{}, {linePrice:'$NaN',wasPrice:'$20'},{linePrice:'$10',wasPrice:'$20',priceRangeString:'$10–$20'},{linePrice:'$10',wasPrice:'$20',finalCostByWeight:true},{linePrice:'$10',wasPrice:'$20',priceDisplayCondition:'SEE_CART'}])noOutput(sams(samHtml([samProduct({priceInfo,isOutOfStock:true})])));
 for(const patch of [{specialCtaType:'SIGN_IN_TO_SEE_PRICE'},{buyBoxSuppression:true}])noOutput(sams(samHtml([samProduct(patch)])));
 assert.equal(sams(samHtml([samProduct({priceInfo:{linePrice:'$10',wasPrice:'$20',submapType:'MEMBER'}})])).deals.length,1,'Public member price retains its explicit membership label');
});
test('Sam’s links must bind exact SKU and safe origin',()=>{
 for(const canonicalUrl of ['/ip/Other/999','https://evil.test/ip/123','https://u@www.samsclub.com/ip/123','https://www.samsclub.com:444/ip/123','javascript:alert(1)'])noOutput(sams(samHtml([samProduct({canonicalUrl,isOutOfStock:true})])));
});
test('Sam’s conflicting seller, price and stock duplicates do not publish or withdraw',()=>{
 for(const patch of [{sellerId:'SELLER-B'},{offerId:'OFFER-B'},{priceInfo:{linePrice:'$11',wasPrice:'$20'}},{isOutOfStock:true},{canonicalUrl:'/ip/Other/999'}])for(const rows of [[samProduct(),samProduct(patch)],[samProduct(patch),samProduct()]])noOutput(sams(samHtml(rows)));
 assert.equal(sams(samHtml([samProduct(),samProduct()])).deals.length,1);
});
test('Sam’s explicit page integrity and primary-stack checks prevent wrong-page refresh',()=>{
 assert.throws(()=>sams(samHtml([samProduct()]),2),/requested/);assert.throws(()=>sams(samHtml([],{errorResponse:{errors:['bad']}})));
 assert.throws(()=>sams(samHtml([],{itemStacks:[{meta:{stackType:'DEFAULT',isSponsored:false,isPartialResult:true},items:[]}]})));
 assert.throws(()=>sams(samHtml([],{itemStacks:[{meta:{stackType:'SPONSORED'},items:[]}]})));
 noOutput(sams(samHtml([]),1));
});
test('REI only exact observed unavailability or explicit no-markdown removes a product',()=>{
 assert.equal(rei(reiHtml([reiProduct()]),1).deals[0].price,10);
 for(const patch of [{available:false},{displayPrice:{min:20,max:20,compareAt:20}}])assert.deepEqual(rei(reiHtml([reiProduct(patch)])).withdraw,['rei-123']);
 noOutput(rei(reiHtml([reiProduct({displayPrice:{min:10,max:10,compareAt:null}})])));
 noOutput(rei(reiHtml([reiProduct({displayPrice:{min:20,max:20,compareAt:20},couponEligibility:{member:true}})])));
});
test('REI ranges, missing/current hidden prices and unknown availability remain ambiguous',()=>{
 for(const patch of [{displayPrice:{min:10,max:20,compareAt:30}},{displayPrice:null},{displayPrice:{min:null,max:null,compareAt:30}},{displayPrice:{min:10,max:10,compareAt:20,isMinAdvertisedPriceActive:true}},{displayPrice:{min:10,max:10,compareAt:20,cartMin:8}},{available:null}])noOutput(rei(reiHtml([reiProduct(patch)])));
 noOutput(rei(reiHtml([reiProduct({available:false,displayPrice:{min:10,max:20,compareAt:30}})])));
});
test('REI exact URL, duplicate price and stock identity are enforced',()=>{
 for(const link of ['/product/999/other','https://evil.test/product/123/fixture','https://u@www.rei.com/product/123/fixture'])noOutput(rei(reiHtml([reiProduct({link,available:false})])));
 for(const patch of [{available:false},{displayPrice:{min:11,max:11,compareAt:20}}])for(const rows of [[reiProduct(),reiProduct(patch)],[reiProduct(patch),reiProduct()]])noOutput(rei(reiHtml(rows)));
 assert.equal(rei(reiHtml([reiProduct(),reiProduct()])).deals.length,1);
 assert.equal(rei(reiHtml([reiProduct({prodId:'C13658',link:'/product/C13658/hoka-clifton'})])).deals[0].id,'rei-C13658','Observed outlet IDs include C-prefixed identifiers');
});
test('REI pagination is confirmed and cannot advance malformed or nonsequential cursors',()=>{
 assert.throws(()=>rei(reiHtml([reiProduct()]),2),/requested/);
 for(const queryString of ['?page=999999','?page=NaN','?page=1','?page=3','?q=x','?page=2&page=2','?page=2&page=3',' '])assert.throws(()=>rei(reiHtml([],{pagination:{totalPages:3,nextPage:{queryString}}})),/continuation/);
 assert.throws(()=>rei(reiHtml([],{pagination:null})),/pagination/);assert.throws(()=>requireRequestedPage(2,undefined,'REI'));
 const empty=rei(reiHtml([]));assert.deepEqual(empty.withdraw,[]);assert.equal(empty.snapshot,false);
});
test('compact archived fixtures preserve 31/34/16 Sam’s and 6 REI exact-price deals through production wrappers',()=>{
 const read=name=>JSON.parse(fs.readFileSync(new URL('./fixtures/'+name,import.meta.url),'utf8'));
 for(const [name,count,page,withdrawals] of [['sams-clearance-p1.json',31,1,6],['sams-clearance-p2.json',34,2,6],['sams-savings-p1.json',16,1,1]]){
  const state={props:{pageProps:{initialData:read(name)}}};
  const b=sams('<script id="__NEXT_DATA__">'+JSON.stringify(state)+'</script>',page);
  assert.equal(b.deals.length,count);assert.equal(b.withdraw.length,withdrawals);assert.ok(b.withdraw.every(id=>!b.deals.some(d=>d.id===id)));
 }
 const state={ProductSearch:{products:{searchResults:read('rei-deals-p1.json')}}};
 const b=rei('<script id="initial-props">'+JSON.stringify(state)+'</script>',1);
 assert.equal(b.deals.length,6);assert.deepEqual(b.withdraw,[]);assert.equal(JSON.parse(b.cursor).page,2);
 assert.ok(b.deals.some(d=>d.id==='rei-C13658'));assert.ok(b.deals.some(d=>d.id==='rei-C13659'));
});
test('Newegg capacity, throttle and verification errors preserve exact identity and stop later URLs',async()=>{
 for(const status of [401,403,408,412,425,429,500,503,520]){
  let calls=0;const error=new SourceError('Source returned HTTP '+status,123456,status);
  await assert.rejects(collectNeweggPages({request:async()=>{calls++;throw error;},parse:()=>[]}),caught=>caught===error&&caught.retryAfterMs===123456&&caught.status===status);assert.equal(calls,1);
 }
});
test('Newegg discards incomplete current work and stops when a later page returns Retry-After',async()=>{
 let calls=0;const error=new SourceError('Source returned HTTP 503',90000,503);
 await assert.rejects(collectNeweggPages({request:async()=>{if(++calls===2)throw error;return new Response('good');},parse:()=>[{id:'newegg-real'}]}),caught=>caught===error);assert.equal(calls,2);
});
test('Newegg retains the concrete first parse error when all layouts fail',async()=>{
 let calls=0;const error=new Error("Newegg's page format changed");await assert.rejects(collectNeweggPages({request:async()=>{calls++;return new Response('bad');},parse:()=>{throw error;}}),caught=>caught===error);assert.equal(calls,3);
});
test('Newegg missing page can retain successful listings without a full snapshot',async()=>{
 let calls=0;const b=await collectNeweggPages({request:async()=>{if(++calls===1)throw new SourceError('Missing event',0,404);return new Response('good');},parse:()=>[{id:'newegg-123'}]});assert.equal(calls,3);assert.equal(b.deals.length,1);assert.equal(b.snapshot,false);
});
test('Newegg valid complete source pages deduplicate without invented error status',async()=>{
 const b=await collectNeweggPages({request:async()=>new Response('good'),parse:()=>[{id:'newegg-123'}]});assert.equal(b.snapshot,true);assert.equal(b.deals.length,1);
});
test('array/object/unsafe numeric IDs and page values cannot coerce into exact identities',()=>{
 for(const id of [[123],{value:123},true,9007199254740992]){noOutput(sams(samHtml([samProduct({usItemId:id})])));noOutput(rei(reiHtml([reiProduct({prodId:id})])));}
 for(const page of [[1],{value:1},true,1.5]){assert.throws(()=>sams(samHtml([],{paginationV2:{pageProperties:{page},maxPage:3}})),/pagination/);assert.throws(()=>rei(reiHtml([],{searchRequest:{page}})),/pagination/);}
});
test('malformed Sam’s promotion scalars cannot be silently ignored or authorize stock removal',()=>{
 for(const promotionMessages of ['terms',[42],[null],[[]],[{message:123}]])for(const stock of [false,true])noOutput(sams(samHtml([samProduct({promotionMessages,isOutOfStock:stock,availabilityStatusV2:{value:stock?'OUT_OF_STOCK':'IN_STOCK'}})])));
 for(const promoDiscount of [true,42,[], 'unknown'])noOutput(sams(samHtml([samProduct({promoDiscount})])));
});
test('different seller names and variant metadata suppress identical-price duplicates',()=>{
 for(const patch of [{sellerName:'Different Seller'},{variantId:'BLUE'},{variantCriteria:[{name:'color',value:'blue'}]},{classType:'VARIANT'}])noOutput(sams(samHtml([samProduct(),samProduct(patch)])));
 for(const patch of [{sellerName:'Different Seller'},{variantId:'BLUE'},{skus:['SKU-B']},{availableColors:[{sku:'SKU-B',color:'Blue'}]}])noOutput(rei(reiHtml([reiProduct(),reiProduct(patch)])));
});
test('REI supplied failure status and malformed coupon/next-page shapes cannot refresh rows',()=>{
 for(const searchStatus of [{responseCode:500},{responseCode:'200'},[],true])assert.throws(()=>rei(reiHtml([reiProduct()],{searchStatus})),/status/);
 for(const couponEligibility of [[],42,'yes',false])noOutput(rei(reiHtml([reiProduct({couponEligibility})])));
 for(const queryString of [{page:'2'},['page','2'],2])assert.throws(()=>rei(reiHtml([],{pagination:{totalPages:3,nextPage:{queryString}}})),/malformed/);
});
test('exact prices reject numeric strings, coercible arrays, negatives and fractional cents',()=>{
 for(const value of [10,['$10'],true,null,'-$1','$0.001'])noOutput(sams(samHtml([samProduct({priceInfo:{linePrice:value,wasPrice:'$20'}})])));
 for(const value of ['10',[10],-1,0.001,true,null])noOutput(rei(reiHtml([reiProduct({displayPrice:{min:value,max:value,compareAt:20}})])));
});
