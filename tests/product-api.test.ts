import test from 'node:test';
import assert from 'node:assert/strict';
import {productFilters,encodeProductCursor,decodeProductCursor,presentProduct,ProductCursorError,PRODUCT_CURSOR_MS} from '../lib/product-api';
import {productQueryKey} from '../lib/product-sql';
import {createProductObservation} from '../lib/product-domain';
import {validateProduct,prepareProductLine} from '../lib/product-selection';
import {normalize} from '../lib/retailer-core';
const now=Date.now(),secret='Synthetic pagination key for tests only';
const query={query:'coffee maker',retailer:'walmart'},cursor={version:1 as const,key:productQueryKey(query),before:50,ceiling:100};
const fixture=async(overrides={})=>createProductObservation({state:'observed',product:normalize({id:'walmart-123',source:'walmart',retailer:'Walmart',retailerId:'walmart',title:'Regular price coffee maker',price:10,originalPrice:null,url:'https://www.walmart.com/ip/Coffee/123',firstSeen:new Date(now).toISOString(),lastChecked:new Date(now).toISOString(),productIdentity:{itemId:'123',sellerId:'A'},...overrides})},{now});

test('product query accepts only bounded supported filters and literal search words',()=>{
  assert.equal(productFilters(new URLSearchParams('q=coffee+maker')).limit,12);
  for(const input of ['retailer=amazon','q=x&q=y','limit=25','limit=01','offset=10','q=***','q=one+two+three+four+five+six+seven'])assert.throws(()=>productFilters(new URLSearchParams(input)),TypeError);
});
test('exact SKU and long Walmart canonical URLs use item index without truncating identity',()=>{
  for(const value of ['123','https://www.walmart.com/ip/'+('a'.repeat(180))+'/123?selectedSellerId=0'])assert.equal(productFilters(new URLSearchParams({q:value})).query.itemId,'123');
  for(const value of ['https://evil.test/ip/123','https://walmart.com.evil.test/ip/123','https://www.walmart.com/account'])assert.throws(()=>productFilters(new URLSearchParams({q:value})),TypeError);
});
test('signed pagination preserves insertion ceiling and query scope',async()=>{
  const encoded=await encodeProductCursor(cursor,12,now+PRODUCT_CURSOR_MS,secret);
  assert.deepEqual(await decodeProductCursor(encoded,query,12,secret,now),{cursor,expiresAt:now+PRODUCT_CURSOR_MS});
});

test('signed cursors created before plural search require a fresh first page',async()=>{
  const legacy={...cursor,key:JSON.stringify([1,query.query,query.retailer,null,null])};
  const encoded=await encodeProductCursor(legacy,12,now+PRODUCT_CURSOR_MS,secret);
  await assert.rejects(()=>decodeProductCursor(encoded,query,12,secret,now),ProductCursorError);
});
test('tampered, expired, wrong-size and wrong-query product cursors require reset',async()=>{
  const encoded=await encodeProductCursor(cursor,12,now+1000,secret);
  for(const [value,q,limit,time] of [[encoded+'0',query,12,now],[encoded,{query:'shoes',retailer:'walmart'},12,now],[encoded,query,24,now],[encoded,query,12,now+1000]] as const)await assert.rejects(()=>decodeProductCursor(value,q,limit,secret,time),ProductCursorError);
});
test('regular products present exact cents without a invented sale or product image',async()=>{
  const row=presentProduct(await fixture(),now)!;
  assert.equal(row.priceCents,1000);assert.equal(row.originalPriceCents,null);assert.equal(row.sellerId,'A');assert.ok(!('image' in row));
  assert.equal(validateProduct(row,now),row);
  const line=prepareProductLine(row,{...row,priceCents:900},now,'local-key');assert.equal(line.unitPriceCents,900);assert.deepEqual(line.referenceIds,[row.id]);
});
test('detail selection rejects another seller and expired or out-of-stock observations',async()=>{
  const row=presentProduct(await fixture(),now)!;
  for(const patch of [{sellerId:'B'},{validUntil:now},{availability:'out-of-stock'},{priceCents:1.5},{itemId:'999'},{id:'walmart-123'}])assert.throws(()=>prepareProductLine(row,{...row,...patch},now,'local-key'));
});
test('a product read cannot extend its observation lifetime',async()=>{
  const observation=await fixture(),before=presentProduct(observation,now)!;
  assert.equal(presentProduct(observation,now+120000)!.checkedAt,before.checkedAt);
  assert.equal(presentProduct(observation,now+120000)!.validUntil,before.validUntil);
  assert.equal(presentProduct(observation,observation.expiresAt),null);
});
test('explicit advertised-price end hides the product while a coupon expiry alone does not',async()=>{
  assert.equal(presentProduct(await fixture({endsAt:new Date(now-1).toISOString()}),now),null);
  const observed=await fixture({couponCandidates:[{id:'expired',title:'Old coupon',code:null,requirements:[],expiresAt:new Date(now-1).toISOString()}]});
  assert.equal(presentProduct(observed,now)!.priceCents,1000);
});
