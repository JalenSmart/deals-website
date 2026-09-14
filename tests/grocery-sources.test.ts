import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createGroceryCollectors,GROCERY} from '../lib/grocery-sources';
import {ALDI_PRICE_DROPS,LIDL_DISCOVERY} from '../lib/grocery-public.mjs';
import {SourceError,retailCategory,validDeal} from '../lib/retailer-core';
import {outbound} from '../lib/affiliate';
import {retailerDirectory,nearbyBrands} from '../lib/stores';
import {createFeedEngine} from '../lib/feed-query';
import {bestCouponPlan} from '../lib/coupons';
import {categoryIds} from '../lib/catalog';
import {createSavedFind,emptySavedFinds,reduceSavedFinds,restoreSavedFinds} from '../lib/saved-finds';

const now=Date.parse('2026-09-14T00:50:46Z');
const aldi=readFileSync(new URL('./fixtures/grocery/aldi.html',import.meta.url),'utf8');
const lidl=readFileSync(new URL('./fixtures/grocery/lidl.html',import.meta.url),'utf8');
const first='https://www.lidl.com/c/aw37-fresh-deals/a10102352';
const second='https://www.lidl.com/c/aw37-lidl-plus-deals/a10012345';
const discovery=`<a href="${first}">Fresh deals</a><a href="${second}">Lidl Plus</a>`;

test('Official source adapters retain area, categories and member qualifiers through normalization',async()=>{
  const seen:string[]=[];
  const collectors=createGroceryCollectors(async url=>{seen.push(url);return new Response(url===ALDI_PRICE_DROPS?aldi:url===LIDL_DISCOVERY?discovery:lidl);},()=>now);
  const a=await collectors.aldi(),l=await collectors.lidl();
  assert.equal(a.deals.length,10);assert.equal(l.deals.length,11);
  assert.deepEqual(seen,[ALDI_PRICE_DROPS,LIDL_DISCOVERY,first]);
  for(const d of [...a.deals,...l.deals]){assert.equal(d.priceContext,'source-location');assert.equal(d.availability,'unknown');assert.equal(retailCategory(d),d.category);assert.equal(outbound(d,undefined),d.url);assert.equal(d.productIdentity,undefined);}
  assert.ok(l.deals.some(d=>d.membershipRequired));assert.ok(l.deals.every(d=>!d.sourceLocation?.postalCode));
  assert.ok(a.deals.every(d=>d.sourceLocation?.postalCode==='28546'));
});
test('Lidl advances only through observed links and never removes unobserved pages as a full snapshot',async()=>{
  const seen:string[]=[];const collect=createGroceryCollectors(async url=>{seen.push(url);return new Response(url===LIDL_DISCOVERY?discovery:lidl);},()=>now).lidl;
  const firstBatch=await collect();const secondBatch=await collect(firstBatch.cursor);await collect(secondBatch.cursor);
  assert.deepEqual(seen,[LIDL_DISCOVERY,first,second,first]);assert.equal(firstBatch.snapshot,false);assert.equal(secondBatch.snapshot,false);
  assert.ok(GROCERY.lidl.ttlMs>12*GROCERY.lidl.intervalMs);
});
test('Expired inventories rediscover actual weekly links and resume after the previous page',async()=>{
  let time=now;const seen:string[]=[];const collect=createGroceryCollectors(async url=>{seen.push(url);return new Response(url===LIDL_DISCOVERY?discovery:lidl);},()=>time).lidl;
  const initial=await collect();time+=900001;await collect(initial.cursor);
  assert.deepEqual(seen,[LIDL_DISCOVERY,first,LIDL_DISCOVERY,second]);
});
test('Malformed or foreign cursor links are discarded before any request',async()=>{
  const seen:string[]=[];const collect=createGroceryCollectors(async url=>{seen.push(url);return new Response(url===LIDL_DISCOVERY?discovery:lidl);},()=>now).lidl;
  await collect(JSON.stringify({v:1,pages:['https://evil.example/'],next:0,discoveredAt:now}));
  assert.deepEqual(seen,[LIDL_DISCOVERY,first]);
});
test('Rate limit and changed source documents propagate without manufacturing a successful empty scan',async()=>{
  const failure=new SourceError('Source returned HTTP 429',60000,429);
  const collectors=createGroceryCollectors(async()=>{throw failure;},()=>now);
  await assert.rejects(collectors.aldi(),e=>e===failure);await assert.rejects(collectors.lidl(),e=>e===failure);
  await assert.rejects(createGroceryCollectors(async()=>new Response('<html>Verification</html>'),()=>now).lidl(),/links were missing/);
});
test('Both source directories are unique and outbound URLs remain bound to their own retailer',()=>{
  for(const id of ['aldi','lidl']){assert.equal(retailerDirectory.filter(s=>s.id===id).length,1);assert.ok(!nearbyBrands.some(s=>s.id===id));}
  assert.equal(outbound({source:'aldi',url:'https://www.lidl.com/p/product/p123'} as any,undefined),null);
  assert.equal(validDeal({source:'lidl',url:'https://evil.example/',title:'Not a deal',price:1} as any),false);
});
test('Weight units survive feed cards, highlights and saved-price target restoration',async()=>{
  const batch=await createGroceryCollectors(async url=>new Response(url===LIDL_DISCOVERY?discovery:lidl),()=>now).lidl();
  const deal=batch.deals.find(d=>d.priceUnit==='per lb')!;assert.ok(deal);
  const engine=createFeedEngine({categoryIds,bestCouponPlan,storeIds:['aldi','lidl']});
  const prepared=engine.prepareCatalog({deals:batch.deals,sources:[],updatedAt:new Date(now).toISOString(),scanning:true},{revision:'grocery-test',asOf:now});
  const page=engine.page(engine.createQuerySnapshot(prepared,{}, {id:'grocery-page'}),{now});assert.equal(page.ok,true);
  if(page.ok){assert.equal(page.results.find(d=>d.id===deal.id)?.priceUnit,'per lb');assert.equal(page.highlights.find(d=>d.id===deal.id)?.priceUnit,'per lb');}
  const saved=createSavedFind({...deal,validUntil:now+GROCERY.lidl.ttlMs},{now,target:{currency:'USD',priceCents:100}});assert.equal(saved.ok,true);
  if(saved.ok){const state=reduceSavedFinds(emptySavedFinds(),{type:'save',item:saved.value},{now});assert.equal(state.ok,true);if(state.ok){const restored=restoreSavedFinds(JSON.stringify(state.value),{now});assert.equal(restored.ok,true);if(restored.ok)assert.equal(restored.value.items[0].priceUnit,'per lb');}}
});
