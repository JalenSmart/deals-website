import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
// Run from the checkout; override for an external proposed implementation.
const modulePath=process.env.SAVED_FINDS_MODULE||resolve(process.cwd(),'lib/saved-finds.ts');
const m=await import(pathToFileURL(modulePath));
const start=Date.parse('2026-09-13T09:00:00.000Z'),day=86400000,iso=t=>new Date(t).toISOString();
const unwrap=r=>{assert.equal(r.ok,true,r.ok?'':JSON.stringify(r.error));return r.value;};
const deal=(at,patch={})=>({id:'walmart-123',source:'walmart',retailerId:'walmart',retailer:'Walmart',title:'SYNTHETIC saved listing',price:12.5,currency:'USD',condition:'new',availability:'unknown',url:'https://www.walmart.com/ip/123',lastChecked:iso(at-1000),endsAt:null,validUntil:at+3600000,productIdentity:{itemId:'123',sellerId:'s1',variantId:'v1',offerId:'o1'},...patch});
const saved=()=>unwrap(m.createSavedFind(deal(start),{now:start,target:{currency:'USD',priceCents:1000}}));
const state=()=>unwrap(m.reduceSavedFinds(m.emptySavedFinds(),{type:'save',item:saved()},{now:start}));
const okCheck=(d,at)=>({status:'ok',deal:d,receivedAt:at});
const later=start+183*day;
test('saved records restore intact after a week, month, six months and year',()=>{
 const original=state(),raw=JSON.stringify(original);
 for(const age of [8,31,183,366]){const restored=unwrap(m.restoreSavedFinds(raw,{now:start+age*day}));assert.deepEqual(restored,original);assert.equal(restored.items[0].observedAt,start-1000);}
});
test('months-old restored items can edit/remove targets and remove the listing',()=>{
 const original=state(),item=original.items[0];
 const updated=unwrap(m.reduceSavedFinds(original,{type:'target',identityKey:item.identityKey,target:{currency:'USD',priceCents:900}},{now:later}));
 assert.equal(updated.items[0].target.priceCents,900);assert.equal(updated.items[0].savedAt,start);
 const cleared=unwrap(m.reduceSavedFinds(updated,{type:'target',identityKey:item.identityKey,target:null},{now:later}));assert.equal(cleared.items[0].target,null);
 assert.equal(unwrap(m.reduceSavedFinds(cleared,{type:'remove',identityKey:item.identityKey},{now:later})).items.length,0);
});
test('a genuinely newer current source observation can reach a six-month-old target',()=>{
 const item=saved(),result=m.assessSavedFind(item,okCheck(deal(later,{price:9}),later),later);
 assert.equal(result.status,'current');assert.equal(result.targetMet,true);assert.equal(result.currentPriceCents,900);assert.equal(item.priceCents,1250);
});
test('old source data is never fresh merely because the passive response arrived today',()=>{
 const item=saved();
 for(const patch of [{lastChecked:iso(start-1000)},{lastChecked:iso(later-8*day)},{validUntil:later}]){
  const result=m.assessSavedFind(item,okCheck(deal(later,{price:1,...patch}),later),later);
  assert.equal(result.targetMet,false);assert.equal(result.currentPriceCents,null);
 }
 assert.equal(item.savedAt,start);
});
test('offer expiry after a successful response immediately clears target reached',()=>{
 const item=saved(),response=okCheck(deal(later,{price:9,validUntil:later+5000}),later);
 assert.equal(m.assessSavedFind(item,response,later).targetMet,true);
 assert.equal(m.assessSavedFind(item,response,later+5000).targetMet,false);
});
test('future promotion end is independent of local saved age and current storage expiry',()=>{
 const result=m.assessSavedFind(saved(),okCheck(deal(later,{price:9,endsAt:'2028-01-01T00:00:00Z'}),later),later);
 assert.equal(result.status,'current');assert.equal(result.targetMet,true);
});
test('404, failed checks, and changed seller retain the months-old original without target success',()=>{
 const item=saved();
 for(const check of [{status:'not-found',deal:deal(later,{price:1}),receivedAt:later},{status:'error',deal:deal(later,{price:1}),receivedAt:later},okCheck(deal(later,{price:1,productIdentity:{itemId:'123',sellerId:'s2',variantId:'v1',offerId:'o1'}}),later)])assert.equal(m.assessSavedFind(item,check,later).targetMet,false);
 assert.deepEqual(item,saved());
});
test('quota failure months later preserves previous saved data, with a usable in-tab reducer',async()=>{
 let raw=JSON.stringify(state()),fail=false;const before=raw;
 const port={getItem(){return raw;},setItem(_key,value){if(fail)throw Error('quota');raw=value;}};
 const locks={request(_name,_options,callback){return Promise.resolve().then(callback);}};
 const adapter=m.createSavedFindsStorage(port,{locks,now:()=>later});const loaded=adapter.read();assert.equal(loaded.status,'restored');fail=true;
 const action={type:'target',identityKey:saved().identityKey,target:{currency:'USD',priceCents:800}};
 const result=await adapter.mutate(action,loaded.state.revision);assert.equal(result.ok,false);assert.equal(result.error.code,'storage_write_failed');assert.equal(raw,before);
 const inTab=unwrap(m.reduceSavedFinds(loaded.state,action,{now:later}));assert.equal(inTab.items[0].target.priceCents,800);assert.equal(raw,before);
});
test('a price conflicting at the exact saved source timestamp cannot establish a target transition',()=>{
 const item=saved(),response=okCheck(deal(start,{price:9}),start);
 const result=m.assessSavedFind(item,response,start);
 assert.equal(result.targetMet,false,'Same observedAt as the saved $12.50 quote, but a contradictory $9 quote must not meet the $10 target.');
 assert.equal(result.currentPriceCents,null);
});
test('the exact saved source timestamp and same price remains a valid observation',()=>{
 const original=saved(),item={...original,target:{currency:'USD',priceCents:1250}};
 const result=m.assessSavedFind(item,okCheck(deal(start),start),start);
 assert.equal(result.status,'current');assert.equal(result.targetMet,true);assert.equal(result.currentPriceCents,1250);
});
test('expired receipt after a successful target match requires another passive check',()=>{
 const item=saved(),response=okCheck(deal(later,{price:9}),later);
 assert.equal(m.assessSavedFind(item,response,later).targetMet,true);
 const result=m.assessSavedFind(item,response,later+60001);assert.equal(result.status,'unchecked');assert.equal(result.targetMet,false);assert.equal(result.currentPriceCents,null);
});
test('storage becoming unreadable months later preserves prior serialized finds',()=>{
 const raw=JSON.stringify(state());let unavailable=false,writes=0;
 const adapter=m.createSavedFindsStorage({getItem(){if(unavailable)throw Error('disabled');return raw;},setItem(){writes++;}},{now:()=>later});
 const previous=adapter.read();assert.equal(previous.status,'restored');unavailable=true;
 const failed=adapter.read();assert.equal(failed.status,'unavailable');assert.equal(failed.state,null);assert.equal(writes,0);assert.equal(previous.state.items[0].savedAt,start);
});
