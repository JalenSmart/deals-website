import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {load} from 'cheerio';
import {collectHarborCoupons,parseHarborCouponRss,parseHarborCouponCampaign,canRetryHarborRuntimeFix,HARBOR_COLLECTOR_REVISION} from '../lib/harborfreight-coupons';
import {officialDiscoveryQuery,validateOfficialDiscoveryFeed,validateOfficialDiscoveryPage} from '../lib/official-coupon-discoveries';
const observed=Date.parse('2026-09-14T07:04:11.903Z'),rss=readFileSync(new URL('./fixtures/harborfreight-coupons.xml',import.meta.url),'utf8');
const parsed=parseHarborCouponRss(rss,observed);
const feeds=parsed.campaigns.map(c=>parseHarborCouponCampaign(c.content,c,parsed.products,new Date(observed).toISOString(),true));
test('the pre-fetch redirect exception can recover without bypassing retailer response cooldowns',()=>{
  const message='Invalid redirect value, must be one of "follow" or "manual" ("error" won\'t be implemented since it does not make sense at the edge; use "manual" and check the response status code).';
  assert.equal(canRetryHarborRuntimeFix({id:'harborfreight',state:'error',message}),true);
  for(const message of ['Source returned HTTP 429','Source returned HTTP 403','Source returned HTTP 503','timeout','Harbor Freight coupon evidence changed'])assert.equal(canRetryHarborRuntimeFix({id:'harborfreight',state:'error',message}),false);
  assert.equal(canRetryHarborRuntimeFix({id:'officedepot',state:'error',message}),false);assert.equal(canRetryHarborRuntimeFix({id:'harborfreight',state:'live',message}),false);
  const recognition='Harbor Freight coupon evidence changed; a complete source check is needed';
  assert.equal(canRetryHarborRuntimeFix({id:'harborfreight',state:'error',message:recognition}),true);
  assert.equal(canRetryHarborRuntimeFix({id:'harborfreight',state:'error',message:recognition,collectorRevision:HARBOR_COLLECTOR_REVISION}),false);
});
test('a newly partial campaign does not suppress an independently complete campaign or publish its four-row subset',async()=>{
  const fresh=readFileSync(new URL('./fixtures/harborfreight-coupons-updated.xml',import.meta.url),'utf8'),at=Date.parse('2026-09-14T07:56:16.515Z');
  const parsed=parseHarborCouponRss(fresh,at);assert.equal(parsed.products.length,98);assert.equal(parsed.products.filter(row=>row.price===100).length,4);
  const batch=await collectHarborCoupons(async()=>new Response(fresh),at);assert.equal(batch.discoveryFeeds.length,1);assert.equal(batch.discoveryFeeds[0].entries.length,94);assert.match(batch.message,/1 campaign awaiting/);
});

test('official source supplies all 94 coupons in one request, with original evidence and unknown checkout eligibility',async()=>{
  const calls:unknown[]=[];
  const batch=await collectHarborCoupons(async(url,init)=>{calls.push([url,init]);return new Response(rss);},observed);
  assert.equal(calls.length,1);assert.equal((calls[0] as any[])[1].redirect,'manual');assert.equal(batch.deals.length,0);assert.equal(batch.snapshot,false);
  assert.equal(feeds.length,1);assert.equal(feeds[0].entries.length,94);
  for(const row of feeds[0].entries){assert.equal(row.cartCalculationAllowed,false);assert.equal(row.checkoutVerified,false);assert.equal(row.redemptionChannel,'unknown');assert.equal(row.stacking,'unknown');assert.equal(row.quantityLimit,null);assert(row.couponArtwork.url.includes(row.publishedCode));}
  const gordon=feeds[0].entries.find(row=>row.primaryItemId==='03359')!;
  assert(gordon);assert.equal(gordon.productUrl,null);assert(gordon.qualityNotes.length>0);
});
test('incomplete campaigns and conflicting source prices never become a smaller successful feed',()=>{
  for(const change of [($:ReturnType<typeof load>)=>$('item').filter((_,el)=>$(el).children('category').toArray().some(c=>$(c).text()==='Product Coupon')).last().remove(),
    ($:ReturnType<typeof load>)=>$('item > title').filter((_,el)=>$(el).text().includes('$209.99')).first().text('U.S. GENERAL cart for $1.00')]){
    const $=load(rss,{xml:true});change($);const mutated=$.xml();assert.notEqual(mutated,rss);
    assert.throws(()=>{const p=parseHarborCouponRss(mutated,observed);p.campaigns.map(c=>parseHarborCouponCampaign(c.content,c,p.products,new Date(observed).toISOString(),true));});
  }
});
test('94 unique discoveries span eight pages and expire at the exact freshness deadline',()=>{
  const ids:string[]=[];
  for(let page=1;page<=8;page++){
    const result=officialDiscoveryQuery(feeds,new URLSearchParams({page:String(page)}),observed);
    validateOfficialDiscoveryPage(result,false,observed);
    assert.equal(result.total,94);assert.equal(result.totalPages,8);assert.equal(result.rows.length,page===8?10:12);ids.push(...result.rows.map(row=>row.id));
  }
  assert.equal(new Set(ids).size,94);
  const counts=officialDiscoveryQuery(feeds,new URLSearchParams({counts:'1'}),observed);
  validateOfficialDiscoveryPage(counts,true,observed);assert.equal(counts.rows.length,0);assert.equal(counts.stores[0].count,94);
  const expired=officialDiscoveryQuery(feeds,new URLSearchParams(),observed+1800000);assert.equal(expired.total,0);assert.deepEqual(expired.stores,[]);
});
test('newest observation wins without extending other coupons and retains strict unverified flags',()=>{
  const next=structuredClone(feeds[0]);next.entries=next.entries.slice(0,1);next.observedAt=new Date(observed+900000).toISOString();
  next.entries[0].observedAt=next.observedAt;next.entries[0].validUntil=observed+2700000;
  validateOfficialDiscoveryFeed(next,observed+900000);
  for(const docs of [[...feeds,next],[next,...feeds]]){const result=officialDiscoveryQuery(docs,new URLSearchParams(),observed+1800000);assert.equal(result.total,1);assert.equal(result.rows[0].observedAt,next.observedAt);}
  const unsafe=structuredClone(next) as any;unsafe.entries[0].cartCalculationAllowed=true;assert.throws(()=>validateOfficialDiscoveryFeed(unsafe,observed+900000));
});
