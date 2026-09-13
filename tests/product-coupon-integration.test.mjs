import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
const parent=fileURLToPath(new URL('../',import.meta.url));
const site=fs.existsSync(parent+'/lib/product-coupons.ts')?parent:'C:/Users/Jonat/OneDrive/Desktop/Deals Website';
const lib=pathToFileURL(site+'/lib/').href,require=createRequire(site+'/package.json'),ts=require('typescript');
const domain=await import(lib+'product-domain.ts'),catalog=await import(lib+'coupon-catalog.ts'),core=await import(lib+'retailer-core.ts'),security=await import(lib+'security.ts'),engine=await import(lib+'cart-engine.ts'),mapper=await import(lib+'cart-offers.ts');
function load(name,dependencies){
  const exports={},source=ts.transpileModule(fs.readFileSync(site+'/lib/'+name+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  Function('require','exports',source)(key=>{if(!(key in dependencies))throw Error('Unmocked dependency '+key);return dependencies[key];},exports);return exports;
}
async function observation(seller='seller-A',couponId='coupon-A'){
  const now=Date.now();
  const product=core.normalize({id:'walmart-123',source:'walmart',retailerId:'walmart',retailer:'Walmart',title:'Synthetic regular-price product',category:'home',price:20,originalPrice:null,currency:'USD',image:'',url:'https://www.walmart.com/ip/123',condition:'unknown',availability:'unknown',firstSeen:new Date(now).toISOString(),lastChecked:new Date(now).toISOString(),priceContext:'source-location',productIdentity:{itemId:'123',sellerId:seller,offerId:'offer-'+seller},couponCandidates:[{id:couponId,title:'Conditional extra saving',code:null,requirements:['Confirm the source listing'],additionalSavingCents:500}],coupon:'Conditional extra saving'});
  return domain.createProductObservation({state:'observed',product},{now});
}
function harness(observations){
  const log={keys:[],legacyReads:0,waits:0,writes:0};
  const productCoupons=load('product-coupons',{'./product-repository':{readProductObservations:async keys=>{log.keys.push([...keys]);return observations.filter(o=>keys.includes(o.listingKey));}},'./product-domain':domain,'./coupon-catalog':catalog,'./security':security});
  const feed=load('coupon-feed',{'cloudflare:workers':{waitUntil:promise=>{log.waits++;void promise;}},'./storage':{readDeals:async()=>{log.legacyReads++;return observations.slice(0,1).map(o=>o.product);},getRecord:async()=>null,putRecord:async()=>{log.writes++;},claim:async()=>true,release:async()=>{}},'./feed-codec':{encodeSnapshot:async x=>x,decodeSnapshot:async x=>x},'./coupon-catalog':catalog,'./security':security,'./scanner':{revision:async()=> 'fixture-revision'},'./product-coupons':productCoupons});
  return {...productCoupons,feed:feed.couponFeed,log};
}
test('listing-only coupon query reads only its requested observations and no broad legacy deal catalog',async()=>{
  const a=await observation(),b=await observation('seller-B'),h=harness([a,b]);
  const result=await h.feed(new URLSearchParams({retailer:'walmart',listingIds:a.listingKey,page:'1'}));
  assert.deepEqual(h.log.keys,[[a.listingKey]]);assert.equal(h.log.legacyReads,0);assert.equal(h.log.writes,0);
  assert.equal(result.rows.length,1);assert.equal(result.rows[0].catalogListingId,a.listingKey);assert.equal(result.rows[0].productIdentity.sellerId,'seller-A');
});
test('same-item sellers retain unique bounded coupon row IDs and exact engine allocation scopes',async()=>{
  const a=await observation(),b=await observation('seller-B'),h=harness([a,b]),now=Date.now();
  const rows=await h.projectProductCoupons([a,b],now);assert.equal(rows.length,2);assert.notEqual(rows[0].id,rows[1].id);
  for(const row of rows){assert(row.id.length<=290);assert.match(row.id,/^wm1_[a-f0-9]{64}:[a-f0-9]{64}$/);assert.equal(row.dealId,'walmart-123');}
  const selected=mapper.cartOfferFromCandidate(rows[0],now);assert(selected);assert.equal(selected.catalogListingId,a.listingKey);
  const input={items:[{key:'wrong',itemId:'123',title:'Different seller',sellerId:'seller-B',listingOfferId:'offer-seller-B',catalogListingId:b.listingKey,quantity:1,unitPriceCents:2000}],offers:[selected],shopper:{channel:'shipping',beforeCharges:{shippingCents:null,taxCents:null,feesCents:null}},now:new Date(now).toISOString()};
  const result=engine.evaluateCart(input);assert.equal(result.offerAssessments[0].status,'ineligible');assert.equal(result.offerAssessments[0].potentialSavingCents,null);
});
test('long but valid source candidate identity survives bounded hashed row identity without truncation',async()=>{
  const sourceId='P'.repeat(80)+':'+'O'.repeat(80)+':'+'X'.repeat(30),a=await observation('seller-A',sourceId),h=harness([a]);
  const rows=await h.projectProductCoupons([a],Date.now());assert.equal(rows.length,1);assert.equal(rows[0].candidateId,sourceId);assert.equal(rows[0].id.length,133);assert(mapper.cartOfferFromCandidate(rows[0],Date.now()));
  const again=await h.projectProductCoupons([a],Date.now());assert.equal(again[0].id,rows[0].id);
});
test('expired product or withdrawn exact listing cannot supply current coupon candidates',async()=>{
  const a=await observation(),h=harness([a]);assert.deepEqual(await h.projectProductCoupons([a],a.expiresAt),[]);
  const tombstone=await domain.createProductObservation({state:'out-of-stock',identity:a.identity,observedAt:a.observedAt},{now:Date.now()});
  assert.deepEqual(await h.projectProductCoupons([tombstone],Date.now()),[]);
});
test('duplicate listing requests are coalesced and malformed queries fail before any repository read',async()=>{
  const a=await observation(),h=harness([a]);const repeated=await h.feed(new URLSearchParams({retailer:'walmart',listingIds:[a.listingKey,a.listingKey].join(',')}));assert.equal(repeated.rows.length,1);assert.deepEqual(h.log.keys,[[a.listingKey]]);
  for(const params of [new URLSearchParams({retailer:'target',listingIds:a.listingKey}),new URLSearchParams({retailer:'walmart',listingIds:'wm1_bad'}),new URLSearchParams('retailer=walmart&listingIds='+a.listingKey+'&listingIds='+a.listingKey),new URLSearchParams({retailer:'walmart',listingIds:Array(51).fill(a.listingKey).join(',')}),new URLSearchParams({retailer:'walmart',listingIds:a.listingKey,url:'https://example.test'})])await assert.rejects(h.feed(params),TypeError);
  assert.equal(h.log.keys.length,1);assert.equal(h.log.legacyReads,0);
});
test('combined legacy/manual and scoped listing queries preserve both scopes without aliasing coupon IDs',async()=>{
  const a=await observation(),h=harness([a]);const result=await h.feed(new URLSearchParams({retailer:'walmart',listingIds:a.listingKey,dealIds:'walmart-123'}));
  assert.equal(h.log.legacyReads,1);assert.equal(result.rows.length,2);assert.equal(new Set(result.rows.map(row=>row.id)).size,2);
  assert.equal(result.rows.filter(row=>row.catalogListingId===a.listingKey).length,1);assert.equal(result.rows.filter(row=>row.catalogListingId===undefined).length,1);
});
