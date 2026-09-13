import test from 'node:test';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const candidateRoot=fileURLToPath(new URL('../',import.meta.url));
const site=existsSync(candidateRoot+'/lib/retailers.ts')?candidateRoot:'C:/Users/Jonat/OneDrive/Desktop/Deals Website';
const lib=pathToFileURL(site+'/lib/').href;
const {parseWalmart}=await import(lib+'retail-parsers.js');
const discovery=await import(lib+'walmart-discovery.js');
const core=await import(lib+'retailer-core.ts');
const domain=await import(lib+'product-domain.ts');
const require=createRequire(site+'/package.json'),ts=require('typescript');
const archived=JSON.parse(await readFile(site+'/tests/fixtures/walmart-extra-savings.json','utf8'));
const product=changes=>({__typename:'Product',...structuredClone(archived.selected[0]),...changes});
const html=(products=[product()],result={})=>{
 const initialData={pageMetadata:{location:{}},searchResult:{itemStacks:[{items:products}],paginationV2:{pageProperties:{page:1},maxPage:25},...result}};
 return '<script id="__NEXT_DATA__" type="application/json">'+JSON.stringify({props:{pageProps:{initialData}}})+'</script>';
};

test('Actual archived $1.35 extra saving is cents, not awardValue 5 or a second base markdown',()=>{
 const p=product(),row=parseWalmart(html([p])).deals[0];
 assert.equal(row.price,26.98);assert.equal(row.originalPrice,45.99);assert.equal(row.couponCandidates[0].additionalSavingCents,135);
 assert.equal(row.productIdentity.itemId,p.usItemId);assert.equal(row.productIdentity.sellerId,p.sellerId);assert.equal(row.promotions,undefined);
 assert.match(row.couponCandidates[0].requirements.join(' '),/stacking.*not.*verified/i);
});
test('A source candidate survives missing Was price without inventing a markdown',()=>{
 const p=product();p.priceInfo.wasPrice='';const row=parseWalmart(html([p])).deals[0];
 assert.equal(row.price,26.98);assert.equal(row.originalPrice,null);assert.equal(row.couponCandidates[0].additionalSavingCents,135);
});
test('Regular price with no source candidate is not called a sale',()=>{
 const p=product();p.priceInfo.wasPrice='';p.promoDiscount=null;assert.deepEqual(parseWalmart(html([p])).deals,[]);
});

test('Known promotion expiry is preserved and expired offers never revive as unknown-expiry coupons',()=>{
 const p=product();p.promoDiscount.expiry='2099-01-01T00:00:00.000Z';
 assert.equal(parseWalmart(html([p])).deals[0].couponCandidates[0].expiresAt,p.promoDiscount.expiry);
 for(const expiry of ['2020-01-01T00:00:00Z','invalid']){p.promoDiscount.expiry=expiry;p.priceInfo.wasPrice='';assert.equal(parseWalmart(html([p])).deals.length,0);}
});
test('Quantity and tier offers retain descriptive discovery without inventing one-unit savings',()=>{
 for(const patch of [{min:2},{min:null},{tiers:[{min:3}]}]){const p=product();Object.assign(p.promoDiscount,patch);const candidate=parseWalmart(html([p])).deals[0].couponCandidates[0];assert.equal(candidate.additionalSavingCents,undefined);assert.match(candidate.requirements.join(' '),/not modeled/);}
});
test('Malformed comma groups cannot silently change a Walmart price',()=>{
 for(const price of ['$1,2','$12,34.56','$1,,000']){const p=product();p.priceInfo.linePrice=price;assert.equal(parseWalmart(html([p])).deals.length,0);}
 const p=product();p.priceInfo.linePrice='$1,234.56';p.priceInfo.wasPrice='$1,500.00';assert.equal(parseWalmart(html([p])).deals[0].price,1234.56);
});
test('Shared promotion IDs retain different exact offer candidates',()=>{
 const a=product(),b=product({usItemId:'987654',canonicalUrl:'/ip/Another/987654',offerId:'OFFER-B',sellerId:'SELLER-B'});b.promoDiscount.promoOffer='DIFFERENT-PROMO-OFFER';
 const rows=parseWalmart(html([a,b])).deals;assert.equal(rows.length,2);assert.notEqual(rows[0].couponCandidates[0].id,rows[1].couponCandidates[0].id);assert.equal(rows[1].productIdentity.sellerId,'SELLER-B');
});
test('Unsupported bulk mechanics, another eligible variant, and unknown seller remain unquantified',()=>{
 for(const change of [{promoDiscount:{...product().promoDiscount,type:'BUY_MORE_SAVINGS'}},{promoDiscount:{...product().promoDiscount,discountEligibleVariantPresent:true}},{sellerId:null},{offerId:null}]){
  const p=product(change);p.priceInfo.wasPrice='';assert.equal(parseWalmart(html([p])).deals.length,0);
 }
});
test('Unsafe or different-ID product links cannot bind a candidate to the wrong item',()=>{
 for(const canonicalUrl of ['/ip/Other/999','http://www.walmart.com/ip/7560869745','https://user@www.walmart.com/ip/7560869745','https://www.walmart.com:444/ip/7560869745','https://www.walmart.com.evil.test/ip/7560869745','http://[bad']) assert.equal(parseWalmart(html([product({canonicalUrl})])).deals.length,0,canonicalUrl);
 const row=parseWalmart(html()).deals[0];assert.equal(new URL(row.url).search,'');assert.equal(new URL(row.url).hash,'');
});
test('Missing exact prices, weight prices and out-of-stock states never produce deals',()=>{
 for(const fields of [{linePrice:''},{linePrice:'$NaN'},{finalCostByWeight:true},{priceDisplayCondition:'SEE_CART'},{submapType:'MAP'}]){const p=product();Object.assign(p.priceInfo,fields);assert.equal(parseWalmart(html([p])).deals.length,0);}
 assert.equal(parseWalmart(html([product({availabilityStatusV2:{value:'OUT_OF_STOCK'}})])).deals.length,0);
});
test('Explicit partial-result flags and error responses fail instead of refreshing prices',()=>{
 assert.throws(()=>parseWalmart(html(undefined,{errorResponse:{message:'partial'}})));
 assert.throws(()=>parseWalmart(html(undefined,{itemStacks:[{meta:{isPartialResult:true},items:[product()]}]})));
 assert.throws(()=>parseWalmart(html(undefined,{itemStacks:[{}]})));
});
test('Complete Walmart listings accept empty diagnostics without dropping priced products',()=>{
 for(const errorResponse of [null,undefined,{}, {source:'sis',errorCodes:null,errors:[]},{source:'sis',correlationId:'fixture',errorCodes:[],errors:[]}]){
  const parsed=parseWalmart(html(undefined,{errorResponse}));
  assert.equal(parsed.deals.length,1);assert.equal(parsed.deals[0].price,26.98);assert.equal(parsed.deals[0].couponCandidates[0].additionalSavingCents,135);
 }
});
test('Actual diagnostic errors and unfamiliar error shapes remain failed scans',()=>{
 for(const errorResponse of [{errors:['failed']},{errorCodes:['E123']},{errors:'failed'},{errorCodes:500},{partial:true},{source:1},true,[]])assert.throws(()=>parseWalmart(html(undefined,{errorResponse})),/partial listing/);
 assert.throws(()=>parseWalmart(html(undefined,{errorResponse:{source:'sis',errorCodes:null,errors:[]},itemStacks:[{meta:{isPartialResult:true},items:[product()]}]})),/partial listing/);
});
test('Discovery schedules all four heads, then one deep page per route',()=>{
 let cursor;const requests=[];for(let i=0;i<8;i++){const plan=discovery.walmartDiscoveryRequest(cursor);requests.push(plan);cursor=discovery.walmartDiscoveryCursor(plan,{page:plan.page,maxPage:25});}
 assert.deepEqual(requests.map(p=>p.index),[0,1,2,3,0,1,2,3]);assert.deepEqual(requests.map(p=>p.page),[1,1,1,1,2,2,2,2]);assert.deepEqual(JSON.parse(cursor).pages,[3,3,3,3]);
});
test('Untrusted saved cursor never changes origin or exceeds page bound',()=>{
 for(const cursor of ['bad','null','[]','{"phase":-1,"pages":[9999,0,"4",-1]}','{"phase":99,"url":"https://evil.test"}']){const plan=discovery.walmartDiscoveryRequest(cursor);const url=new URL(plan.url);assert.equal(url.origin,'https://www.walmart.com');assert.ok(plan.page>=1&&plan.page<=100);}
 const plan=discovery.walmartDiscoveryRequest(JSON.stringify({phase:4,pages:[100,2,2,2]}));assert.equal(JSON.parse(discovery.walmartDiscoveryCursor(plan,{page:100,maxPage:101})).pages[0],2);
});
test('Ignored or missing deep-page offset is rejected by the actual provider and advances retry scope',async()=>{
 class SourceError extends Error {constructor(message,retryAfterMs,status,nextCursor){super(message);Object.assign(this,{retryAfterMs,status,nextCursor});}}
 const exports={};let responsePage=1;
 const stubs={'cheerio':require('cheerio'),'./retailer-core':{request:async()=>new Response(html(undefined,{paginationV2:{pageProperties:{page:responsePage},maxPage:25}})),normalize:core.normalize,classify:core.classify,SourceError},'./retail-parsers.js':{parseWalmart},'./woot':{},'./retail-validity.js':{},'./walmart-discovery.js':discovery,'./product-domain':domain};
 Function('require','exports',ts.transpileModule(await readFile(site+'/lib/retailers.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(key=>stubs[key],exports);
 const cursor=JSON.stringify({phase:4,pages:[2,2,2,2]});
 for(const page of [1,undefined]){responsePage=page;await assert.rejects(exports.walmart(cursor),error=>error instanceof SourceError&&error.retryAfterMs===30000&&JSON.parse(error.nextCursor).phase===5);}
 responsePage=2;const accepted=await exports.walmart(cursor);assert.equal(accepted.deals.length,1);assert.equal(JSON.parse(accepted.cursor).pages[0],3);
});


async function realProvider(bodyOrFailure){
 const exports={},calls=[];
 const stubs={'./retail-source-integrity.js':{},'./retailer-core':{...core,request:async url=>{calls.push(url);if(bodyOrFailure instanceof Error)throw bodyOrFailure;return new Response(bodyOrFailure);}},'./retail-parsers.js':{parseWalmart},'./woot':{},'./retail-validity.js':{},'./walmart-discovery.js':discovery,'./product-domain':domain};
 Function('require','exports',ts.transpileModule(await readFile(site+'/lib/retailers.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(key=>{if(!(key in stubs))throw Error('Unmocked provider dependency '+key);return stubs[key];},exports);
 return {run:exports.walmart,calls};
}
const areaHtml=(p,location)=>{const state=JSON.parse(html([p]).match(/>(.*)<\/script>/s)[1]);state.props.pageProps.initialData.pageMetadata.location=location;return '<script id="__NEXT_DATA__">'+JSON.stringify(state)+'</script>';};

test('Actual provider captures a regular-price item from its only existing response without manufacturing a sale',async()=>{
 const p=product();p.priceInfo.wasPrice='';p.promoDiscount=null;
 const provider=await realProvider(html([p])),batch=await provider.run();
 assert.equal(provider.calls.length,1);assert.equal(batch.deals.length,0);assert.equal(batch.productObservations.length,1);assert.equal(batch.snapshot,false);
 const observation=batch.productObservations[0];assert.equal(observation.product.price,26.98);assert.equal(observation.product.originalPrice,null);assert.equal(observation.product.discount,null);assert.match(observation.listingKey,/^wm1_[a-f0-9]{64}$/);
});
test('Observed source area is normalized without retaining unrelated location data',async()=>{
 const provider=await realProvider(areaHtml(product(),{postalCode:'34231',city:'Sarasota',stateOrProvinceCode:'FL',storeId:2459,pickupStore:'2459',deliveryStore:'2459',intent:'SHIPPING',addressLineOne:'',storeFrontIds:[]}));
 const batch=await provider.run();assert.deepEqual(batch.productObservations[0].identity.sourceLocation,{postalCode:'34231',city:'Sarasota',state:'FL',storeId:'2459'});assert.equal(provider.calls.length,1);
});
test('Empty optional source-area fields do not reject an otherwise valid response',async()=>{
 const provider=await realProvider(areaHtml(product(),{postalCode:'',city:null,stateOrProvinceCode:undefined,storeId:null}));
 const batch=await provider.run();assert.equal(batch.productObservations.length,1);assert.equal(batch.productObservations[0].identity.sourceLocation,undefined);
});
test('Explicit unavailable product retains the same exact listing key without needing a current deal',async()=>{
 const p=product(),first=await (await realProvider(html([p]))).run();
 p.availabilityStatusV2={value:'OUT_OF_STOCK'};p.priceInfo.linePrice='';
 const provider=await realProvider(html([p])),next=await provider.run();assert.equal(next.deals.length,0);assert.equal(next.productObservations.length,1);assert.equal(next.productObservations[0].state,'out-of-stock');assert.equal(next.productObservations[0].listingKey,first.productObservations[0].listingKey);assert.equal(provider.calls.length,1);
});
test('Conflicting same-item seller cards are conservatively suppressed, not aliased into one listing',async()=>{
 const p=product(),other=product({sellerId:'DIFFERENT-SELLER',offerId:'DIFFERENT-OFFER'});
 const provider=await realProvider(html([p,other])),batch=await provider.run();assert.equal(batch.productObservations.length,0);assert.equal(batch.deals.length,0);assert.deepEqual(batch.withdraw,[]);
});
test('An upstream backoff error is preserved without a second product request',async()=>{
 const error=new core.SourceError('Source returned HTTP 412',90000,412),provider=await realProvider(error);
 await assert.rejects(provider.run(),failure=>failure===error);assert.equal(provider.calls.length,1);
});
test('A malformed present source-area value fails rather than being converted into a different listing identity',async()=>{
 const provider=await realProvider(areaHtml(product(),{postalCode:{unexpected:'34231'},storeId:'2459'}));await assert.rejects(provider.run(),/Invalid Walmart source area/);assert.equal(provider.calls.length,1);
});
