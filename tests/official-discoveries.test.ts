import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {load} from 'cheerio';
import {collectHarborCoupons,parseHarborCouponRss,parseHarborCouponCampaign,canRetryHarborRuntimeFix,HARBOR_COLLECTOR_REVISION} from '../lib/harborfreight-coupons';
import {officialDiscoveryQuery,validateOfficialDiscoveryFeed,validateOfficialDiscoveryPage} from '../lib/official-coupon-discoveries';
import {HARBOR_COUPON_FEED,HARBOR_COUPON_PAGE2} from '../lib/official-coupon-discoveries';
import {SourceError} from '../lib/retailer-core';
const observed=Date.parse('2026-09-14T07:04:11.903Z'),rss=readFileSync(new URL('./fixtures/harborfreight-coupons.xml',import.meta.url),'utf8');
const parsed=parseHarborCouponRss(rss,observed);
const feeds=parsed.campaigns.map(c=>parseHarborCouponCampaign(c.content,c,parsed.products,new Date(observed).toISOString(),true));
const head=readFileSync(new URL('./fixtures/harborfreight-coupons-updated.xml',import.meta.url),'utf8'),page2=readFileSync(new URL('./fixtures/harborfreight-coupons-page2.xml',import.meta.url),'utf8'),freshAt=Date.parse('2026-09-14T08:12:00Z');

test('one supplemental official page completes24 Dollar Days coupons with exact page provenance',async()=>{
 const urls:string[]=[];const batch=await collectHarborCoupons(async url=>{urls.push(url);return new Response(url===HARBOR_COUPON_FEED?head:page2);},freshAt);
 assert.deepEqual(urls,[HARBOR_COUPON_FEED,HARBOR_COUPON_PAGE2]);const rows=batch.discoveryFeeds.flatMap(feed=>feed.entries);assert.equal(rows.length,118);assert.equal(rows.filter(row=>row.discoveryUrl===HARBOR_COUPON_PAGE2).length,20);
 for(const feed of batch.discoveryFeeds)validateOfficialDiscoveryFeed(feed,freshAt);
 const ids:string[]=[];for(let page=1;page<=10;page++){const response=officialDiscoveryQuery(batch.discoveryFeeds,new URLSearchParams({page:String(page)}),freshAt);validateOfficialDiscoveryPage(response,false,freshAt);assert.equal(response.total,118);ids.push(...response.rows.map(row=>row.id));}assert.equal(new Set(ids).size,118);
});

test('a whole campaign moving beyond the first page is still discovered',async()=>{
 const $=load(head,{xml:true}),next=load(page2,{xml:true});
 const nodes=$('channel > item').filter((_,item)=>$(item).children('category').toArray().some(c=>$(c).text()==='Product Coupon')&&$(item).children('category').toArray().some(c=>$(c).text()==='Promo Dollar Days'));
 assert.equal(nodes.length,4);for(const node of nodes.toArray())next('channel').append($.xml(node));nodes.remove();
 const batch=await collectHarborCoupons(async url=>new Response(url===HARBOR_COUPON_FEED?$.xml():next.xml()),freshAt);assert.equal(batch.discoveryFeeds.flatMap(feed=>feed.entries).length,118);
});

test('contradictory overlap does not republish its campaign while independent coupons remain available',async()=>{
 const $=load(head,{xml:true}),next=load(page2,{xml:true});const product=$('channel > item').filter((_,item)=>$(item).children('link').text().endsWith('184678-59818/')).first();assert.equal(product.length,1);
 next('channel').append($.xml(product[0]).replace('coupon code 79680438','coupon code 12345678'));
 const batch=await collectHarborCoupons(async url=>new Response(url===HARBOR_COUPON_FEED?head:next.xml()),freshAt);assert.equal(batch.discoveryFeeds.length,1);assert.equal(batch.discoveryFeeds[0].entries.length,24);assert.match(batch.message,/1 campaign awaiting/);
});

test('supplemental source rate limits propagate unchanged and stop further requests',async()=>{
 const failure=new SourceError('Source returned HTTP 429',3600000,429),urls:string[]=[];
 await assert.rejects(collectHarborCoupons(async url=>{urls.push(url);if(url===HARBOR_COUPON_PAGE2)throw failure;return new Response(head);},freshAt),error=>error===failure);assert.equal(urls.length,2);
});

test('expired overlap evidence prevents extending the affected head campaign',async()=>{
 const $=load(head,{xml:true}),next=load(page2,{xml:true});const product=$('channel > item').filter((_,item)=>$(item).children('link').text().endsWith('184678-59818/')).first();
 next('channel').append($.xml(product[0]).replace('valid through September 27, 2026','valid through September 1, 2026'));
 const batch=await collectHarborCoupons(async url=>new Response(url===HARBOR_COUPON_FEED?head:next.xml()),freshAt);assert.equal(batch.discoveryFeeds.length,1);assert.equal(batch.discoveryFeeds[0].entries.length,24);assert.match(batch.message,/1 campaign awaiting/);
});

test('a rejected supplemental merge cannot erase an already observed overlap conflict',async()=>{
 const $=load(head,{xml:true}),next=load(page2,{xml:true});const product=$('channel > item').filter((_,item)=>$(item).children('link').text().endsWith('184678-59818/')).first();
 next('channel').append($.xml(product[0]).replace('coupon code 79680438','coupon code 12345678'));
 const other=$('channel > item').filter((_,item)=>$(item).children('link').text().endsWith('184678-58710/')).first();
 next('channel > item').first().children('guid').text(other.children('guid').text());
 await assert.rejects(collectHarborCoupons(async url=>new Response(url===HARBOR_COUPON_FEED?head:next.xml()),freshAt),/complete source check/);
});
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
