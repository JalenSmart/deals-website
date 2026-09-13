import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
const site=process.env.SITE_DIR||process.env.PERSONALIZATION_TEST_SITE||fileURLToPath(new URL('../',import.meta.url));
const feedModule=await import(pathToFileURL(path.join(site,'lib/feed-query.ts')).href);
const {bestCouponPlan}=await import(pathToFileURL(path.join(site,'lib/coupons.ts')).href);
const {FeedCoordinator,feedQueryKey,readFeedState}=await import(pathToFileURL(path.join(site,'lib/feed-coordinator.ts')).href);
const storeIds=['amazon','walmart','bestbuy','nike'],categoryIds=['electronics','shoes'];
const engine=feedModule.createFeedEngine({categoryIds,storeIds,bestCouponPlan});
const now=Date.parse('2026-09-13T12:00:00Z'),iso=value=>new Date(value).toISOString();
const baseQuery={query:'',category:'all',retailer:'all',condition:'all',maxPrice:null,minDiscount:0,sort:'best',includeCoupons:true,sourceZip:null};
const row=(i,patch={})=>({id:'item-'+String(i).padStart(3,'0'),source:i>=40?'nike':'amazon',retailer:i>=40?'Nike':'Amazon',retailerId:i>=40?'nike':'amazon',title:'Observed item '+i,category:i>=40?'shoes':'electronics',price:100,originalPrice:200,currency:'USD',discount:50,image:'',url:'https://example.test/item/'+i,condition:'new',availability:'unknown',firstSeen:iso(now-10000),lastChecked:iso(now-1000),availableAt:null,endsAt:null,coupon:null,note:null,reference:'Advertised reference',...patch});
const catalog=rows=>({deals:rows,sources:[],updatedAt:iso(now),scanning:false});
const prepare=rows=>engine.prepareCatalog(catalog(rows),{revision:'revision-a',asOf:now,storageExpiresAt:new Map(rows.map(row=>[row.id,row.validUntil||now+120000]))});
const snapshot=(rows,query={},id='snapshot-a')=>engine.createQuerySnapshot(prepare(rows),query,{id});
const page=(snapshot,options={})=>{const result=engine.page(snapshot,{now,...options});assert.equal(result.ok,true);return result;};
const ids=rows=>rows.map(row=>row.id);
const resultIds=snapshot=>ids(page(snapshot,{limit:48}).results);

test('known favorite stores canonicalize sorted/deduped without mutating input',()=>{
 const input=['nike','amazon','nike'];const query=engine.normalizeQuery({preferredStores:input});assert.deepEqual(query.preferredStores,['amazon','nike']);assert.deepEqual(input,['nike','amazon','nike']);assert.equal(typeof feedModule.canonicalPreferredStores,'function');assert.deepEqual(feedModule.canonicalPreferredStores(input,new Set(storeIds)),['amazon','nike']);
 assert.deepEqual(engine.normalizeQuery({preferredStores:[]}),engine.normalizeQuery({}));
 assert.equal(feedQueryKey({...baseQuery,preferredStores:input}),feedQueryKey({...baseQuery,preferredStores:['amazon','nike']}));
});
test('invalid preference shapes and unknown IDs reject before ranking',()=>{
 for(const preferredStores of ['nike',{},null,[42],['unknown-store'],['Nike'],['nike,amazon'],['a'.repeat(65)],Array(31).fill('nike')])assert.throws(()=>engine.normalizeQuery({preferredStores}),JSON.stringify(preferredStores));
 for(const query of ['preferredStores=nike&preferredStores=amazon','preferredStores=nike,,amazon','preferredStores=unknown-store'])assert.throws(()=>engine.queryFromParams(new URLSearchParams(query)),query);
 assert.throws(()=>engine.queryFromParams(new URLSearchParams('preferredStores=')));
 assert.deepEqual(engine.queryFromParams(new URLSearchParams('preferredStores=nike,amazon,nike')).query.preferredStores,['amazon','nike']);
});
test('explicit search/category/retailer and every nonrecommended sort remove effective preferences',()=>{
 for(const patch of [{query:'Observed'},{query:' '},{category:'electronics'},{retailer:'nike'},...['newest','discount','savings','price','price-desc','ending-soon'].map(sort=>({sort}))]){
  assert.deepEqual(engine.normalizeQuery({...patch,preferredStores:['nike']}),engine.normalizeQuery(patch));
  assert.equal(feedQueryKey({...baseQuery,...patch,preferredStores:['nike']}),feedQueryKey({...baseQuery,...patch}));
 }
});
test('an unseen preferred item beyond page one reaches the home recommendation page',()=>{
 const rows=Array.from({length:60},(_,i)=>row(i)),plain=page(snapshot(rows),{limit:24}),personal=page(snapshot(rows,{preferredStores:['nike']}),{limit:24});
 assert.ok(!plain.results.some(row=>row.retailerId==='nike'));assert.equal(personal.results[0].retailerId,'nike');assert.equal(personal.personalized,true);assert.equal(personal.totalMatching,60);assert.equal(personal.summary.totalCurrent,60);
});
test('discovery slots are global and complete across seven-item pages',()=>{
 const rows=Array.from({length:60},(_,i)=>row(i)),s=snapshot(rows,{preferredStores:['nike']}),seen=[];let cursor=null;
 do{const result=page(s,{limit:7,cursor});seen.push(...result.results);cursor=result.nextCursor;}while(cursor);
 assert.equal(seen.length,60);assert.equal(new Set(ids(seen)).size,60);assert.deepEqual([...ids(seen)].sort(),ids(rows));
 for(let index=4;index<60;index+=5)assert.notEqual(seen[index].retailerId,'nike');
 assert.deepEqual(ids(seen),ids(s.rows.map(row=>row.row.deal)));
});
test('explicit sorts preserve full normal ordering and public counts',()=>{
 const rows=Array.from({length:60},(_,i)=>row(i,{price:20+i,originalPrice:100,discount:80-i,firstSeen:iso(now-i*1000),endsAt:iso(now+120000-i*1000)}));
 for(const sort of ['newest','discount','savings','price','price-desc','ending-soon']){
  const plain=page(snapshot(rows,{sort}),{limit:48}),personal=page(snapshot(rows,{sort,preferredStores:['nike']}),{limit:48});assert.deepEqual(ids(personal.results),ids(plain.results));assert.equal(personal.personalized,false);assert.equal(personal.totalMatching,plain.totalMatching);
 }
});
test('discovery and preferred boosts never escape condition/price/location constraints',()=>{
 const rows=Array.from({length:60},(_,i)=>row(i,{price:20+i,condition:i%2?'new':'used',priceContext:'source-location',sourceLocation:{postalCode:i%3?'01001':'90210'}}));
 const filtered={condition:'new',maxPrice:72,sourceZip:'01001',priceContext:'source-location',preferredStores:['nike']},s=snapshot(rows,filtered),seen=[];let cursor=null;
 do{const result=page(s,{limit:7,cursor});seen.push(...result.results);cursor=result.nextCursor;}while(cursor);
 assert.deepEqual(ids(seen).sort(),ids(rows.filter(r=>r.condition==='new'&&r.price<=72&&r.sourceLocation.postalCode==='01001')).sort());
});
test('ranking uses conditional coupon price and its toggle, not raw displayed item price',()=>{
 const rows=[row(1,{price:95,originalPrice:100,discount:5,promotions:[{id:'extra',code:'SAVE75',label:'Conditional savings',type:'amount',value:75,requirements:['Apply code'],stackWith:[]}]}),row(40,{price:90,originalPrice:100,discount:10})];
 assert.equal(resultIds(snapshot(rows,{preferredStores:['nike']}))[0],rows[0].id);
 assert.equal(resultIds(snapshot(rows,{preferredStores:['nike'],includeCoupons:false}))[0],rows[1].id);
 const result=page(snapshot(rows,{preferredStores:['nike']}));assert.equal(result.results[0].price,95);assert.equal(result.results[0].filterPrice,20);assert.equal(result.results[0].coupon.requiresEligibility,true);
});
test('expired preferred rows are skipped while snapshot ordering remains stable',()=>{
 const rows=Array.from({length:60},(_,i)=>row(i,{validUntil:i>=50?now+1000:now+120000})),s=snapshot(rows,{preferredStores:['nike']}),first=page(s,{limit:7}),seen=[];let cursor=first.nextCursor;
 do{const result=page(s,{limit:7,cursor,now:now+2000});seen.push(...result.results);cursor=result.nextCursor;}while(cursor);
 const expected=s.rows.slice(7).filter(r=>r.row.validUntil>now+2000).map(r=>r.row.deal.id);assert.deepEqual(ids(seen),expected);assert.equal(new Set([...ids(first.results),...ids(seen)]).size,first.results.length+seen.length);
});
test('no eligible preferred store keeps truthful unpersonalized metadata',()=>{
 const rows=Array.from({length:20},(_,i)=>row(i)),plain=snapshot(rows),personal=snapshot(rows,{preferredStores:['nike']});assert.deepEqual(resultIds(personal),resultIds(plain));assert.equal(page(personal).personalized,false);
});
const deferred=()=>{let resolve;const promise=new Promise(yes=>{resolve=yes;});return{promise,resolve};};
const transportPage=(id,items)=>({ok:true,snapshot:{id,revision:'revision-a',asOf:now,expiresAt:now+120000,hasNewerRevision:false},totalMatching:items.length,summary:{totalCurrent:items.length,categories:[],retailers:[],localZipCounts:[],sources:[],updatedAt:iso(now),scanning:false},highlights:[],results:items.map(id=>({id,title:id,price:10,validUntil:now+120000})),offset:0,nextCursor:null,personalized:id!=='plain'});
test('preference changes and logout cancel older work and immediately hide its rows',async()=>{
 const pending=deferred(),calls=[];const coordinator=new FeedCoordinator({now:()=>now,fetch:async(url,init)=>{calls.push({url,init});return calls.length===1?Response.json(transportPage('nike',['nike-item'])):calls.length===2?pending.promise:Response.json(transportPage('plain',['public-item']));}});
 await coordinator.setQuery({...baseQuery,preferredStores:['nike']});assert.equal(readFeedState(coordinator.getState(),baseQuery).data,null);
 const changing=coordinator.setQuery({...baseQuery,preferredStores:['amazon']});assert.equal(coordinator.getState().results.length,0);await coordinator.setQuery(baseQuery);assert.equal(calls[1].init.signal.aborted,true);pending.resolve(Response.json(transportPage('amazon',['late-favorite'])));await changing;
 assert.deepEqual(ids(coordinator.getState().results),['public-item']);assert.equal(new URL(calls.at(-1).url,'https://example.test').searchParams.has('preferredStores'),false);coordinator.cancel();
});
