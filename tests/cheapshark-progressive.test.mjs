import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CHEAPSHARK,cheapSharkCents,cheapSharkToken,cheapSharkIdentity,cheapSharkRedirect,parseCheapSharkStores,parseCheapSharkPage,readCheapSharkCursor,cheapSharkRequest,createCheapSharkCollector} from '../lib/cheapshark-progressive';
import {normalize,validDeal} from '../lib/retailer-core';

const fixture=name=>JSON.parse(readFileSync(new URL('./fixtures/cheapshark/'+name,import.meta.url),'utf8'));
const registryRaw=fixture('stores.json'),registry=parseCheapSharkStores(registryRaw),realRows=fixture('recent-page.json');
const now=Date.parse('2026-09-13T11:00:00Z');
const row={dealID:'TqWfr%2BsirRbP0JC43fT2AajznFkHHfjKgoQZlRHfQoQ%3D',storeID:'11',gameID:'161370',title:'Phase Edge',salePrice:'10.79',normalPrice:'11.99',isOnSale:'1',lastChange:1477950828,steamAppID:null,thumb:'https://hb.imgix.net/example.jpg'};
const active=[{id:'11',name:'Humble Store',active:true}];
const response=(body,headers={})=>new Response(JSON.stringify(body),{status:200,headers:{'content-type':'application/json',...headers}});
const cursor=(patch={})=>JSON.stringify({v:1,phase:'head',depthPage:1,maxDepth:3,storesAt:now,stores:active,...patch});
const parse=(rows)=>parseCheapSharkPage(rows,active,now);

test('real sanitized API fixture retains USD prices, source times and exact merchant names',()=>{
  assert.equal(registryRaw.length,35);assert.equal(registry.filter(s=>s.active).length,14);assert.equal(realRows.length,60);
  const got=parseCheapSharkPage(realRows,registry,now);
  assert.ok(got.drafts.length>0);assert.equal(got.conflicts,0);
  for(const draft of got.drafts){
    const original=realRows.find(r=>cheapSharkIdentity(r.dealID)===draft.id);
    assert.equal(draft.price,Number(original.salePrice));
    assert.equal(draft.currency,'USD');assert.equal(draft.availability,'unknown');
    assert.equal(draft.retailer,registry.find(s=>s.id===original.storeID).name);
    assert.equal(new URL(draft.url).searchParams.get('dealID'),decodeURIComponent(original.dealID));
    assert.equal(draft.availableAt,new Date(original.lastChange*1000).toISOString());
  }
});
test('money accepts exact decimal strings, including free, and rejects coerced or ambiguous values',()=>{
  for(const [value,cents] of [['0',0],['0.00',0],['10.79',1079],['7.5',750],['999999.99',99999999]])assert.equal(cheapSharkCents(value),cents);
  for(const value of [null,undefined,'',' ',' 0','0 ',0,NaN,Infinity,'NaN','Infinity','1e2','-1','+1','01','1,000','1.001','1000000.00'])assert.equal(cheapSharkCents(value),null,String(value));
  assert.equal(parse([{...row,salePrice:'0.00'}]).drafts[0].price,0);
  for(const salePrice of [null,'',' ',0,'0.000'])assert.equal(parse([{...row,salePrice}]).drafts.length,0);
});
test('only explicit active stores and consistent sale flags are accepted',()=>{
  assert.equal(parseCheapSharkStores([{storeID:'1',storeName:'Steam',isActive:'0'}])[0].active,false);
  assert.throws(()=>parseCheapSharkStores([{storeID:'1',storeName:'Steam',isActive:'false'}]));
  assert.throws(()=>parseCheapSharkStores([{storeID:'01',storeName:'Steam',isActive:1}]));
  assert.throws(()=>parseCheapSharkStores([{storeID:'1',storeName:'Steam',isActive:1},{storeID:'1',storeName:'Steam',isActive:1}]));
  for(const isOnSale of [null,undefined,'',2,'false'])assert.deepEqual(parse([{...row,isOnSale}]).drafts,[]);
  assert.deepEqual(parseCheapSharkPage([row],[{...active[0],active:false}],now).drafts,[]);
});
test('source timestamp errors affect only that field, not the entire page',()=>{
  for(const lastChange of [null,'bad','Infinity',-1,1.2,now/1000+301,Number.MAX_SAFE_INTEGER]){
    const got=parse([{...row,lastChange}]);assert.equal(got.drafts.length,1);assert.equal(got.drafts[0].availableAt,null);
  }
  assert.equal(parse([{...row,lastChange:'1477950828'}]).drafts[0].availableAt,'2016-10-31T21:53:48.000Z');
});
test('source deal token is encoded once for outbound links, bounded for local share IDs',()=>{
  const token=decodeURIComponent(row.dealID);
  for(const raw of [row.dealID,token,row.dealID.toLowerCase().replace('tqwfr','TqWfr')]){
    if(!cheapSharkToken(raw))continue;
    assert.equal(new URL(cheapSharkRedirect(raw)).searchParams.get('dealID'),decodeURIComponent(raw));
  }
  assert.equal(cheapSharkIdentity(row.dealID),cheapSharkIdentity(token));
  assert.ok(!cheapSharkRedirect(row.dealID).includes('%252B'));
  for(const invalid of ['http://example.com','short','A'.repeat(281),'A'.repeat(20)+'%252F','/'.repeat(256),'A'.repeat(12)+'%20','A'.repeat(12)+'\\'])assert.equal(cheapSharkToken(invalid),null);
});
test('contradictory duplicated prices, stock flag, game or Steam identity publish and retire nothing',()=>{
  for(const change of [{salePrice:'9.99'},{isOnSale:'0',salePrice:'11.99'},{salePrice:null},{gameID:'999'},{steamAppID:'111'}]){
    const got=parse([row,{...row,...change}]);assert.equal(got.conflicts,1);assert.deepEqual(got.drafts,[]);assert.deepEqual(got.withdraw,[]);
  }
  const aliases=parse([row,{...row,dealID:decodeURIComponent(row.dealID)}]);
  assert.equal(aliases.conflicts,0);assert.equal(aliases.drafts.length,1);assert.ok(!aliases.withdraw.includes(aliases.drafts[0].id));
});
test('explicit regular price retires canonical and legacy aliases in either cross-batch encoding direction',()=>{
  for(const [first,second] of [[row.dealID,decodeURIComponent(row.dealID)],[decodeURIComponent(row.dealID),row.dealID]]){
    const sale=parse([{...row,dealID:first}]);const regular=parse([{...row,dealID:second,isOnSale:'0',salePrice:'11.99'}]);
    assert.equal(sale.drafts.length,1);assert.equal(regular.drafts.length,0);assert.ok(regular.withdraw.includes(sale.drafts[0].id));
    assert.ok(regular.withdraw.includes('cheapshark-'+first));
  }
  for(const ambiguous of [{isOnSale:'0'},{salePrice:'11.99'},{isOnSale:'0',normalPrice:null},{isOnSale:'0',salePrice:''}])assert.deepEqual(parse([{...row,...ambiguous}]).withdraw,[]);
  assert.deepEqual(parse([]).withdraw,[]);
});
test('corrupt cursors cannot choose arbitrary URLs, huge pages or invalid registry identities',()=>{
  for(const input of ['bad',cursor({phase:'bad'}),cursor({depthPage:999999}),cursor({maxDepth:4}),cursor({url:'https://example.com'}),cursor({stores:[{id:'01',name:'Wrong',active:true}]}),'界'.repeat(24000)]){
    const got=readCheapSharkCursor(input,now);assert.equal(got.phase,'head');assert.equal(got.stores.length,0);
    assert.equal(new URL(cheapSharkRequest(got).url).origin,'https://www.cheapshark.com');
  }
});
test('one request per run rotates head/recent/depth with a 90-minute depth revisit',async()=>{
  const calls=[];let clock=now,current;
  const collect=createCheapSharkCollector({now:()=>clock,normalize:d=>d,request:async url=>{calls.push(url);return url.endsWith('/stores')?response(registryRaw):response([row],{'X-Total-Page-Count':'50'});}});
  for(let i=0;i<12;i++){
    const priorCount=calls.length;const result=await collect(current);current=result.cursor;
    assert.equal(calls.length-priorCount,i===0?2:1);assert.equal(result.snapshot,false);assert.equal(result.intervalMs,600000);
    assert.ok(!result.withdraw.includes(result.deals[0].id));clock+=CHEAPSHARK.intervalMs;
  }
  const pageCalls=calls.filter(url=>!url.endsWith('/stores')).map(url=>{const q=new URL(url).searchParams;return [q.get('sortBy'),q.get('onSale'),Number(q.get('pageNumber'))]});
  assert.deepEqual(pageCalls,[['DealRating','1',0],['Recent','0',0],['DealRating','1',1],['DealRating','1',0],['Recent','0',0],['DealRating','1',2],['DealRating','1',0],['Recent','0',0],['DealRating','1',3],['DealRating','1',0],['Recent','0',0],['DealRating','1',1]]);
  assert.equal(CHEAPSHARK.ttlMs-9*CHEAPSHARK.intervalMs,30*60000);
});
test('terminal and empty depth pages reset only bounded cursor, never absent offers',async()=>{
  for(const [depthPage,body,header] of [[3,[row],'50'],[2,[],'50'],[2,[row],'2']]){
    let count=0;const collect=createCheapSharkCollector({now:()=>now,normalize:d=>d,request:async()=>{count++;return response(body,{'X-Total-Page-Count':header});}});
    const got=await collect(cursor({phase:'depth',depthPage}));assert.equal(count,1);assert.equal(got.snapshot,false);
    assert.equal(JSON.parse(got.cursor).depthPage,1);assert.equal(JSON.parse(got.cursor).phase,'head');
    if(body.length===0)assert.deepEqual(got.withdraw,[]);
  }
});
test('a known zero maximum avoids requesting page one while maintaining one-request cycles',async()=>{
  const calls=[];const collect=createCheapSharkCollector({now:()=>now,normalize:d=>d,request:async url=>{calls.push(url);return response([] ,{'X-Total-Page-Count':'0'});}});
  const got=await collect(cursor({phase:'depth',maxDepth:0}));assert.equal(calls.length,1);assert.equal(new URL(calls[0]).searchParams.get('pageNumber'),'0');assert.equal(got.snapshot,false);
});
test('fresh registry avoids a second request; stale registry refreshes once and updates metadata',async()=>{
  for(const [storesAt,expected] of [[now,1],[now-CHEAPSHARK.storesTtlMs,2]]){
    const calls=[];const collect=createCheapSharkCollector({now:()=>now,normalize:d=>d,request:async url=>{calls.push(url);return url.endsWith('/stores')?response(registryRaw):response([row]);}});
    const got=await collect(cursor({storesAt}));assert.equal(calls.length,expected);assert.equal(JSON.parse(got.cursor).storesAt,now);
  }
});
test('malformed or unavailable required registry stops before deals, without stale fallback',async()=>{
  for(const result of [[],[{storeID:'11',storeName:'Humble',isActive:'unknown'}]]){
    const calls=[];const collect=createCheapSharkCollector({now:()=>now,normalize:d=>d,request:async url=>{calls.push(url);return response(result);}});
    await assert.rejects(()=>collect(cursor({storesAt:0})));assert.equal(calls.length,1);assert.ok(calls[0].endsWith('/stores'));
  }
});
test('429 preserves exact source error, Retry-After, and cursor; no immediate retry or page advance',async()=>{
  const sourceError=Object.assign(new Error('CheapShark HTTP 429'),{status:429,retryAfterMs:3600000});
  const input=cursor({phase:'depth',depthPage:2});const calls=[];let fail=true;
  const collect=createCheapSharkCollector({now:()=>now,normalize:d=>d,request:async url=>{calls.push(url);if(fail)throw sourceError;return response([row]);}});
  await assert.rejects(()=>collect(input),error=>error===sourceError&&error.retryAfterMs===3600000);assert.equal(calls.length,1);
  assert.equal(JSON.parse(input).depthPage,2);fail=false;await collect(input);assert.equal(calls[0],calls[1]);
});
test('non-array and oversized pages fail closed without a batch',async()=>{
  for(const body of [{error:'temporary'},Array.from({length:61},()=>row)]){
    const collect=createCheapSharkCollector({now:()=>now,normalize:d=>d,request:async()=>response(body)});
    await assert.rejects(()=>collect(cursor()),/bounded page/);
  }
});
test('actual production normalizer accepts real parsed rows and preserves source evidence',()=>{
  const parsed=parseCheapSharkPage(realRows,registry,now);
  for(const draft of parsed.drafts){
    const deal=normalize(draft);assert.equal(validDeal(deal),true);assert.equal(deal.id,cheapSharkIdentity(realRows.find(r=>cheapSharkIdentity(r.dealID)===draft.id).dealID));
    assert.equal(deal.endsAt,null);assert.equal(deal.lastChecked,new Date(now).toISOString());assert.equal(deal.availableAt,draft.availableAt);assert.equal(deal.coupon,null);
  }
});
