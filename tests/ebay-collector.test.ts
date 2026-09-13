import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {getProviders,validDeal,SourceError} from '../lib/providers';
import {ebayFeaturedSales} from '../lib/ebay-collector';
import {outbound} from '../lib/affiliate';
const fixture=readFileSync(new URL('./fixtures/ebay-featured-with-images.html',import.meta.url),'utf8');

test('eBay importer stays disconnected until its source access is explicitly configured',()=>{
 for(const value of [undefined,'','false','1','yes'])assert.equal(getProviders({EBAY_FEATURED_ACCESS_CONFIRMED:value}).find(p=>p.id==='ebay')?.configured,false);
 const source=getProviders({EBAY_FEATURED_ACCESS_CONFIRMED:'true'}).find(p=>p.id==='ebay')!;
 assert.equal(source.configured,true);assert.equal(source.intervalMs,600000);assert.equal(source.ttlMs,1800000);assert.equal(source.external,false);
});

test('eBay collector preserves exact featured prices and photo bindings without claiming a complete catalog',async()=>{
 const original=globalThis.fetch;let calls=0;
 globalThis.fetch=async input=>{calls++;assert.equal(String(input),'https://www.ebay.com/deals');return new Response(fixture,{headers:{'content-type':'text/html'}});};
 try{
  const before=Date.now(),batch=await ebayFeaturedSales();assert.equal(calls,1);assert.equal(batch.deals.length,69);assert.equal(batch.snapshot,false);assert.deepEqual(batch.withdraw,[]);
  assert.ok(batch.deals.every(d=>validDeal(d)&&d.availability==='unknown'&&Date.parse(d.lastChecked)>=before));
  assert.equal(batch.deals.filter(d=>d.image).length,22);
  for(const deal of batch.deals){assert.equal(outbound(deal,undefined),deal.url);assert.equal(outbound({...deal,url:deal.url.replace('www.ebay.com','www.ebay.com.evil.test')},undefined),null);}
 }finally{globalThis.fetch=original;}
});

test('rate-limited eBay responses preserve Retry-After and cannot become fresh empty successes',async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>new Response('',{status:429,headers:{'Retry-After':'600'}});
 try{await assert.rejects(ebayFeaturedSales(),error=>error instanceof SourceError&&error.status===429&&error.retryAfterMs===600000);}finally{globalThis.fetch=original;}
});
