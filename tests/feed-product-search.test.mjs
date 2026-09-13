import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.SEARCH_TEST_SITE||fileURLToPath(new URL('../',import.meta.url));
const {createFeedEngine}=await import(pathToFileURL(site+'/lib/feed-query.ts'));
const {bestCouponPlan}=await import(pathToFileURL(site+'/lib/coupons.ts'));
const {categoryIds}=await import(pathToFileURL(site+'/lib/catalog.ts'));
const {encodeSnapshot,decodeSnapshot}=await import(pathToFileURL(site+'/lib/feed-codec.ts'));
const engine=createFeedEngine({categoryIds,bestCouponPlan}),now=Date.parse('2026-09-13T12:00:00Z');
const item=(id,source,url,title,extra={})=>({id,source,retailerId:source,retailer:source==='amazon'?'Amazon':source==='bestbuy'?'Best Buy':source==='walmart'?'Walmart':'REI',url,title,category:'electronics',price:25,originalPrice:50,currency:'USD',discount:50,image:'',condition:'new',availability:'unknown',firstSeen:new Date(now-2000).toISOString(),lastChecked:new Date(now-1000).toISOString(),availableAt:null,endsAt:null,coupon:null,note:null,reference:'Store reference',validUntil:now+60000,...extra});
const deals=[
 item('amazon-B0ABC12345','amazon','https://www.amazon.com/dp/B0ABC12345','Glossy gaming display'),
 item('amazon-B0ABC12346','amazon','https://www.amazon.com/dp/B0ABC12346','Second gaming display'),
 item('bestbuy-1234567','bestbuy','https://www.bestbuy.com/product/example/sku/1234567','Compact speaker'),
 item('walmart-1234567','walmart','https://www.walmart.com/ip/example/1234567','Kitchen vacuum',{productIdentity:{itemId:'1234567',sellerId:'seller.A',variantId:'variant.A',offerId:'offer.A'}}),
 item('walmart-12345678','walmart','https://www.walmart.com/ip/another/12345678','Outdoor radio'),
 item('rei-captured-42','rei','https://www.rei.com/product/876543/example','Hiking gear',{productIdentity:{itemId:'876543'}}),
 item('literal-control','rei','https://www.rei.com/product/111111/example','Save [10] dollars plus C++ guide'),
];
const catalog={deals,sources:[],updatedAt:new Date(now).toISOString(),scanning:false};
const prepare=()=>engine.prepareCatalog(catalog,{revision:'search-a',asOf:now,storageExpiresAt:new Map(deals.map(d=>[d.id,d.validUntil]))});
function page(prepared,query={},options={}){const snapshot=engine.createQuerySnapshot(prepared,query,{id:'prepared.query'});const result=engine.page(snapshot,{now,limit:24,...options});assert.equal(result.ok,true);return result;}
const ids=result=>result.results.map(d=>d.id).sort();
test('Bare and source-qualified ASIN find the captured item even when title omits it',()=>{
 for(const query of ['B0ABC12345','b0abc12345','amazon-B0ABC12345'])assert.deepEqual(ids(page(prepare(),{query})),['amazon-B0ABC12345'],query);
});
test('Numeric IDs match exact known identifiers across stores and do not match a longer ID prefix',()=>{
 assert.deepEqual(ids(page(prepare(),{query:'1234567'})),['bestbuy-1234567','walmart-1234567']);
 assert.deepEqual(ids(page(prepare(),{query:'123456'})),[]);assert.deepEqual(ids(page(prepare(),{query:'walmart-1234567'})),['walmart-1234567']);
});
test('Known item identity can be searched even when deal record ID is different',()=>{
 assert.deepEqual(ids(page(prepare(),{query:'876543'})),['rei-captured-42']);
});
for(const [query,expected] of [
 ['https://www.amazon.com/dp/B0ABC12345?tag=sample-20','amazon-B0ABC12345'],
 ['https://www.amazon.com/gp/product/B0ABC12345','amazon-B0ABC12345'],
 ['https://www.walmart.com/ip/example/1234567?selectedSellerId=example','walmart-1234567'],
 ['https://www.walmart.com/ip/1234567','walmart-1234567'],
 ['https://www.bestbuy.com/product/example/sku/1234567','bestbuy-1234567'],
 ['https://www.bestbuy.com/site/example/1234567.p?skuId=1234567','bestbuy-1234567'],
])test(`Product URL resolves only its captured retailer item: ${new URL(query).hostname}${new URL(query).pathname}`,()=>{assert.deepEqual(ids(page(prepare(),{query})),[expected]);});
test('Lookalike hosts, credentials, nondefault ports, malformed paths and redirects never become product lookups',()=>{
 for(const query of ['https://www.amazon.com.evil.test/dp/B0ABC12345','https://www.amazon.com@evil.test/dp/B0ABC12345','https://u:p@www.amazon.com/dp/B0ABC12345','https://www.amazon.com:8443/dp/B0ABC12345','http://www.amazon.com/dp/B0ABC12345','https://www.amazon.com/dp/%42%30ABC12345','https://www.amazon.com/s?k=B0ABC12345','https://amzn.to/B0ABC12345','https://www.walmart.com/ip/example/1234567/extra','https://www.bestbuy.com/product/example/sku/1234567?skuId=9999999','https://www.bestbuy.com/site/example/1234567.p?skuId=1234567&skuId=9999999'])assert.deepEqual(ids(page(prepare(),{query})),[],query);
});
test('Literal title/store substring matching stays literal and existing filters still intersect an ID match',()=>{
 assert.deepEqual(ids(page(prepare(),{query:'[10]'})),['literal-control']);assert.deepEqual(ids(page(prepare(),{query:'C++'})),['literal-control']);assert.deepEqual(ids(page(prepare(),{query:'[.*]'})),[]);
 assert.deepEqual(ids(page(prepare(),{query:'Best Buy'})),['bestbuy-1234567']);
 assert.deepEqual(ids(page(prepare(),{query:'1234567',retailer:'walmart'})),['walmart-1234567']);assert.deepEqual(ids(page(prepare(),{query:'B0ABC12345',condition:'used'})),[]);assert.deepEqual(ids(page(prepare(),{query:'B0ABC12345',maxPrice:20})),[]);
});
test('Search-only metadata survives actual gzip encode/decode but stays out of public rows/highlights',async()=>{
 const prepared=await decodeSnapshot(await encodeSnapshot(prepare()));
 const result=page(prepared,{query:'876543'});assert.deepEqual(ids(result),['rei-captured-42']);
 for(const row of [...result.results,...result.highlights]){assert.equal('productIdentity' in row,false);assert.equal('url' in row,false);assert.ok(!JSON.stringify(row).includes('876543'));}
});
test('Older cached rows lacking optional search metadata remain usable for literal text',()=>{
 const prepared=JSON.parse(JSON.stringify(prepare()));
 for(const row of prepared.rows)for(const key of Object.keys(row))if(!['deal','coupon','couponStages','couponText','couponTextUntil','postalCode','validUntil','index'].includes(key))delete row[key];
 assert.deepEqual(ids(page(prepared,{query:'Glossy'})),['amazon-B0ABC12345']);
});
test('Reused preparation preserves exact-ID pagination, expiry skips and no duplicate rows',async()=>{
 const prepared=await decodeSnapshot(await encodeSnapshot(prepare()));const snapshot=engine.createQuerySnapshot(prepared,{query:'1234567',sort:'price'},{id:'retained.query'});
 const first=engine.page(snapshot,{now,limit:1});assert.equal(first.ok,true);assert.ok(first.nextCursor);const second=engine.page(snapshot,{now:now+15000,limit:1,cursor:first.nextCursor});assert.equal(second.ok,true);assert.equal(second.snapshot.id,first.snapshot.id);assert.notEqual(second.results[0].id,first.results[0].id);
 assert.deepEqual([...first.results,...second.results].map(d=>d.id).sort(),['bestbuy-1234567','walmart-1234567']);
 const expired=engine.page(snapshot,{now:now+60001,limit:1});assert.equal(expired.ok,true);assert.equal(expired.totalMatching,0);assert.equal(expired.results.length,0);
});
