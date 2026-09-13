import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.SEARCH_TEST_SITE||fileURLToPath(new URL('../',import.meta.url));
const {createFeedEngine}=await import(pathToFileURL(site+'/lib/feed-query.ts'));
const {bestCouponPlan}=await import(pathToFileURL(site+'/lib/coupons.ts'));
const engine=createFeedEngine({categoryIds:['electronics'],bestCouponPlan}),now=Date.parse('2026-09-13T12:00:00Z');
function results(extra,query){
 const deal={id:'walmart-123',source:'walmart',retailerId:'walmart',retailer:'Walmart',url:'https://www.walmart.com/ip/123',title:'Ordinary product',category:'electronics',price:25,originalPrice:50,currency:'USD',discount:50,image:'',condition:'new',availability:'unknown',firstSeen:new Date(now-1000).toISOString(),lastChecked:new Date(now).toISOString(),availableAt:null,endsAt:null,coupon:null,note:null,reference:'Store reference',validUntil:now+60000,...extra};
 const prepared=engine.prepareCatalog({deals:[deal],sources:[],updatedAt:new Date(now).toISOString(),scanning:false},{revision:'conflict-a',asOf:now,storageExpiresAt:new Map([[deal.id,deal.validUntil]])});
 return engine.page(engine.createQuerySnapshot(prepared,{query},{id:'conflict.query'}),{now,limit:24}).results.map(d=>d.id);
}
test('Contradictory URL cannot assign a second product alias to a known record/item identity',()=>{
 const extra={url:'https://www.walmart.com/ip/999',productIdentity:{itemId:'123'}};
 assert.deepEqual(results(extra,'https://www.walmart.com/ip/999'),[]);assert.deepEqual(results(extra,'999'),[]);
 assert.deepEqual(results(extra,'Ordinary'),['walmart-123']);
});
test('A source-qualified pasted URL cannot match another retailer opaque item identifier',()=>{
 assert.deepEqual(results({productIdentity:{itemId:'amazon:B0ABC12345'}},'https://www.amazon.com/dp/B0ABC12345'),[]);
});
test('A source-qualified pasted URL cannot match another retailer opaque record identifier',()=>{
 assert.deepEqual(results({id:'amazon:B0ABC12345'},'https://www.amazon.com/dp/B0ABC12345'),[]);
});
