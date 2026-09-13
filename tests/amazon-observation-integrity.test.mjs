import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.DISCOVERY_TEST_SITE||path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const {parseAmazonGridPage}=await import(pathToFileURL(path.join(site,'lib/amazon-grid.js')));
const {amazonPublic,amazonState,parseAmazon}=await import(pathToFileURL(path.join(site,'lib/amazon-public.ts')));
const asin='B000000001',id='amazon-'+asin;
const product=(patch={})=>({asin,title:'Synthetic clearance charger',link:'/dp/'+asin,price:{priceToPay:{price:'20.00'},basisPrice:{price:'40.00'}},dealDetails:{state:'AVAILABLE'},...patch});
const html=(products,extra={})=>`<script>x.mountWidget('fixture',${JSON.stringify({currencyIsoCode:'USD',site:'amazon.com',promotionsSearchPageSize:30,productSearchResponse:{products,startIndex:0,nextIndex:30},...extra})})</script>`;
const featured=(price='10.00')=>`<div class="dcl-product-wrapper" data-csa-c-item-id="amzn1.asin.${asin}"><a class="dcl-product-link" href="/dp/${asin}"><span class="dcl-product-label">Synthetic clearance charger</span></a><div class="dcl-product-price-new"><span class="a-offscreen">$${price}</span></div><div class="dcl-product-price-old"><span class="a-offscreen">$40.00</span></div></div>`;
async function oneResponse(page,callback){
 const original=globalThis.fetch;let calls=0;
 globalThis.fetch=async input=>{assert.equal(new URL(String(input)).origin,'https://www.amazon.com');calls++;return page instanceof Response?page:new Response(page);};
 try{await callback(()=>calls);}finally{globalThis.fetch=original;}
}

test('an explicit expired identity withdraws without a current price',async()=>{
 const page=html([product({price:undefined,dealDetails:{state:'EXPIRED'}})]);
 const parsed=parseAmazonGridPage(page);assert.deepEqual(parsed.withdraw,[id]);assert.deepEqual(parsed.deals,[]);assert.deepEqual(parsed.observed,[]);
 await oneResponse(page,async count=>{const batch=await amazonPublic();const retained=new Map([[id,{price:10,lastChecked:'old'}],['amazon-B000000099',{price:11,lastChecked:'old'}]]);for(const gone of batch.withdraw)retained.delete(gone);assert.equal(retained.has(id),false);assert.equal(retained.size,1);assert.equal(batch.snapshot,false);assert.equal(count(),1);});
});
test('terminal evidence is independent of missing title and malformed price',()=>{
 for(const patch of [{title:undefined},{title:''},{price:{priceToPay:{price:'not a price'}}}])assert.deepEqual(parseAmazonGridPage(html([product({...patch,dealDetails:{state:'EXPIRED'}})])).withdraw,[id]);
});
test('a past advertised countdown withdraws an unpriced identity',()=>{
 const p=product({price:undefined,dealDetails:undefined,dealBadge:{messaging:{content:{fragments:[{countdownTimer:{targetTime:'2020-01-01T00:00:00Z'}}]}}}});
 assert.deepEqual(parseAmazonGridPage(html([p])).withdraw,[id]);
});
test('future or malformed countdowns do not invent a terminal state',()=>{
 for(const targetTime of ['2100-01-01T00:00:00Z','invalid']){
  const p=product({price:undefined,dealBadge:{messaging:{content:{fragments:[{countdownTimer:{targetTime}}]}}}});assert.deepEqual(parseAmazonGridPage(html([p])).withdraw,[]);
 }
});
test('a priced AVAILABLE observation missing a reference does not withdraw',async()=>{
 const page=html([product({price:{priceToPay:{price:'20.00'}}})]);
 await oneResponse(page,async count=>{const batch=await amazonPublic();assert.deepEqual(batch.withdraw,[]);assert.deepEqual(batch.deals,[]);assert.equal(count(),1);});
});
test('empty or absent deal states do not invent withdrawal',()=>{
 for(const state of [undefined,null,'','UPCOMING','UNKNOWN','WAITLIST_FULL','NOT_AVAILABLE','ANY_FUTURE_STATE'])assert.deepEqual(parseAmazonGridPage(html([product({price:undefined,dealDetails:{state}})])).withdraw,[]);
});
test('the explicit SOLD_OUT state remains terminal without a price',()=>{
 assert.deepEqual(parseAmazonGridPage(html([product({price:undefined,dealDetails:{state:'SOLD_OUT'}})])).withdraw,[id]);
});
test('priced unknown/upcoming states quarantine new publication without ending retained offers',async()=>{
 for(const state of ['UPCOMING','UNKNOWN','WAITLIST_FULL','NOT_AVAILABLE','ANY_FUTURE_STATE']){
  const page=featured('20.00')+html([product({dealDetails:{state}})]);assert.deepEqual(parseAmazon(page),[]);
  await oneResponse(page,async count=>{const batch=await amazonPublic();assert.deepEqual(batch.deals,[],state);assert.deepEqual(batch.withdraw,[],state);assert.equal(count(),1);});
 }
});
test('unpriced unsupported states cannot revive a featured quote',()=>{
 const page=featured()+html([product({price:undefined,dealDetails:{state:'UPCOMING'}})]);assert.deepEqual(parseAmazon(page),[]);assert.deepEqual(parseAmazonGridPage(page).withdraw,[]);
});
test('an unsupported-state duplicate cannot leave the AVAILABLE copy newly published',()=>{
 for(const products of [[product(),product({dealDetails:{state:'UPCOMING'}})],[product({dealDetails:{state:'UPCOMING'}}),product()]]){
  const parsed=parseAmazonGridPage(html(products));assert.deepEqual(parsed.deals,[]);assert.deepEqual(parsed.withdraw,[]);
 }
});
test('a known terminal state remains a withdrawal on fully priced rows',async()=>{
 for(const state of ['EXPIRED','SOLD_OUT'])await oneResponse(html([product({dealDetails:{state}})]),async count=>{const batch=await amazonPublic();assert.deepEqual(batch.deals,[]);assert.deepEqual(batch.withdraw,[id]);assert.equal(count(),1);});
});
test('expiry evidence requires a trusted exact-ASIN URL, including the complete path segment',()=>{
 for(const link of [undefined,'https://evil.example/dp/'+asin,'https://www.amazon.com:8443/dp/'+asin,'https://name:password@www.amazon.com/dp/'+asin,'/dp/'+asin+'X','/dp/B000000002','/dp/'+asin+'-different']){
  const result=parseAmazonGridPage(html([product({link,price:undefined,dealDetails:{state:'EXPIRED'}})]));assert.deepEqual(result.withdraw,[],String(link));
 }
 for(const link of ['/dp/'+asin,'/dp/'+asin+'/ref=public','https://www.amazon.com/dp/'+asin+'?ref=public'])assert.deepEqual(parseAmazonGridPage(html([product({link,price:undefined,dealDetails:{state:'EXPIRED'}})])).withdraw,[id]);
});
test('a mismatched full ASIN URL cannot become a priced deal either',()=>{
 const result=parseAmazonGridPage(html([product({link:'/dp/'+asin+'X'})]));assert.deepEqual(result.deals,[]);assert.deepEqual(result.observed,[]);
});
test('foreign currency/site widgets cannot withdraw a US listing',()=>{
 for(const extra of [{currencyIsoCode:'EUR'},{site:'amazon.co.uk'}])assert.deepEqual(parseAmazonGridPage(html([product({price:undefined,dealDetails:{state:'EXPIRED'}})],extra)).withdraw,[]);
});
test('a duplicate available copy cannot erase explicit expiry evidence in either order',()=>{
 for(const products of [[product(),product({price:undefined,dealDetails:{state:'EXPIRED'}})],[product({price:undefined,dealDetails:{state:'EXPIRED'}}),product()]]){
  const result=parseAmazonGridPage(html(products));assert.deepEqual(result.withdraw,[id]);assert.deepEqual(result.deals,[]);assert.deepEqual(parseAmazon(html(products)),[]);
 }
});
test('unpriced expiry overrides a contradictory featured card',async()=>{
 const page=featured()+html([product({price:undefined,dealDetails:{state:'EXPIRED'}})]);assert.deepEqual(parseAmazon(page),[]);
 await oneResponse(page,async count=>{const batch=await amazonPublic();assert.deepEqual(batch.deals,[]);assert.deepEqual(batch.withdraw,[id]);assert.equal(count(),1);});
});
test('a different grid price without sale evidence cannot freshly publish the featured price',async()=>{
 const page=featured('10.00')+html([product({price:{priceToPay:{price:'20.00'}}})]);assert.deepEqual(parseAmazon(page),[]);
 await oneResponse(page,async count=>{const batch=await amazonPublic();assert.deepEqual(batch.deals,[]);assert.deepEqual(batch.withdraw,[]);assert.equal(count(),1);});
});
test('a matching price still permits an independently advertised featured discount',()=>{
 const page=featured('20.00')+html([product({price:{priceToPay:{price:'20.00'}}})]);const [deal]=parseAmazon(page);assert.equal(deal.id,id);assert.equal(deal.price,20);assert.equal(deal.originalPrice,40);
});
test('a complete discounted grid quote wins over a conflicting featured price',()=>{
 const [deal]=parseAmazon(featured('10.00')+html([product()]));assert.equal(deal.id,id);assert.equal(deal.price,20);assert.equal(deal.originalPrice,40);
});
test('duplicate grid price conflicts do not publish either quote in either order',async()=>{
 const low=product({price:{priceToPay:{price:'10.00'},basisPrice:{price:'40.00'}}}),high=product();
 for(const products of [[low,high],[high,low]]){
  const page=html(products),parsed=parseAmazonGridPage(page);assert.deepEqual(parsed.conflicts,[id]);assert.deepEqual(parsed.deals,[]);assert.deepEqual(parsed.withdraw,[]);
  await oneResponse(page,async count=>{const batch=await amazonPublic();assert.deepEqual(batch.deals,[]);assert.deepEqual(batch.withdraw,[]);assert.equal(count(),1);});
 }
});
test('a missing reference cannot hide a duplicate current-price conflict',()=>{
 for(const products of [[product(),product({price:{priceToPay:{price:'30.00'}}})],[product({price:{priceToPay:{price:'30.00'}}}),product()]]){
  const result=parseAmazonGridPage(html(products));assert.deepEqual(result.conflicts,[id]);assert.deepEqual(result.deals,[]);assert.deepEqual(result.withdraw,[]);
 }
});
test('a third duplicate cannot undo an earlier price conflict',()=>{
 const result=parseAmazonGridPage(html([product(),product({price:{priceToPay:{price:'30.00'}}}),product()]));assert.deepEqual(result.conflicts,[id]);assert.deepEqual(result.deals,[]);
});
test('a featured quote cannot bypass a duplicate grid price conflict',()=>{
 const page=featured('20.00')+html([product(),product({price:{priceToPay:{price:'30.00'},basisPrice:{price:'40.00'}}})]);assert.deepEqual(parseAmazon(page),[]);
});
test('duplicate identical prices still yield exactly one deal',()=>{
 const result=parseAmazonGridPage(html([product(),product()]));assert.deepEqual(result.conflicts,[]);assert.equal(result.deals.length,1);assert.equal(result.deals[0].price,20);
});
test('explicit expiry wins even when grid prices also conflict',()=>{
 const result=parseAmazonGridPage(html([product(),product({price:{priceToPay:{price:'30.00'}},dealDetails:{state:'EXPIRED'}})]));assert.deepEqual(result.conflicts,[id]);assert.deepEqual(result.withdraw,[id]);assert.deepEqual(result.deals,[]);
});
test('absence of a grid price does not contradict an available featured quote',()=>{
 const [deal]=parseAmazon(featured('10.00')+html([product({price:undefined})]));assert.equal(deal.price,10);
});
test('the hundred-row widget bound also bounds terminal identities',()=>{
 const products=Array.from({length:110},(_,i)=>{const asin='B'+String(i).padStart(9,'0');return product({asin,link:'/dp/'+asin,price:undefined,dealDetails:{state:'EXPIRED'}});});assert.equal(parseAmazonGridPage(html(products)).withdraw.length,100);
});
test('unpriced terminal rows retain raw traversal identity without invented deals',async()=>{
 const p=product({price:undefined,dealDetails:{state:'EXPIRED'}}),page=html([p]);
 await oneResponse(page,async count=>{const batch=await amazonPublic();assert.equal(new URL(amazonState(batch.cursor).targets[0].next).searchParams.get('promotionsSearchStartIndex'),'30');assert.deepEqual(batch.withdraw,[id]);assert.equal(count(),1);});
});
test('a rejected category response cannot withdraw identities from the wrong target',async()=>{
 const state=amazonState();state.tick=2;state.targets.push({key:'bubble:x',kind:'bubble',label:'Different category',url:'https://www.amazon.com/deals?bubble-id=x'});
 await oneResponse(html([product({price:undefined,dealDetails:{state:'EXPIRED'}})]),async count=>{const batch=await amazonPublic(JSON.stringify(state));assert.deepEqual(batch.deals,[]);assert.equal(batch.withdraw,undefined);assert.equal(count(),1);});
});
test('a shared-source 429 still makes one request and propagates the original pause',async()=>{
 await oneResponse(new Response('Busy',{status:429,headers:{'Retry-After':'120'}}),async count=>{await assert.rejects(amazonPublic(),error=>error.status===429&&error.retryAfterMs===120000);assert.equal(count(),1);});
});
