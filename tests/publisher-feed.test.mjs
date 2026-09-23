import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {load} from 'cheerio';
import {collectPublisherFeed,dealNewsProviders} from '../lib/dealnews.ts';
import {createDealNewsParser} from '../lib/dealnews-feed.mjs';
import {publisherQuery} from '../lib/publisher-query.ts';
import {outbound} from '../lib/affiliate.ts';
import {SourceError,retailCategory} from '../lib/retailer-core.ts';
import {compile} from './v25-ux-harness.mjs';
import * as harbor from '../lib/harborfreight-coupons.ts';
import * as lanes from '../lib/scan-lanes.ts';
const now=Date.parse('2026-09-13T23:30:00Z');
const merchant={retailerId:'walmart',name:'Walmart',url:'https://www.dealnews.com/s321/Walmart/?rss=1'};
const offer=(patch={})=>({id:'123',title:'Example headphones for $20',retailer:'Walmart',price:'19.99',description:'<p>Available online. Use coupon code "SAVE20".</p>',published:'Sun, 13 Sep 2026 12:00:00 GMT',expires:'2026-12-01T00:00:00Z',...patch});
const xml=(rows=[offer()])=>`<rss xmlns:dealnews="https://www.dealnews.com/rss" version="2.0"><channel><title>DealNews Walmart</title><link>https://www.dealnews.com/</link>${rows.map(row=>`<item><guid>https://www.dealnews.com/${row.id}.html</guid><title><![CDATA[${row.title}]]></title><link>https://www.dealnews.com/${row.id}.html?iref=rss&amp;x=1</link><pubDate>${row.published}</pubDate><description><![CDATA[${row.description}]]></description><dealnews:retailer>${row.retailer}</dealnews:retailer><dealnews:price currency="USD">${row.price}</dealnews:price><dealnews:dealType>product</dealnews:dealType><dealnews:expires>${row.expires}</dealnews:expires></item>`).join('')}</channel></rss>`;
const collect=(rows)=>collectPublisherFeed(merchant,async()=>new Response(xml(rows)),now);
test('all evidenced feeds have unique fixed identities, bounded cadence and independent refresh state',()=>{
 const providers=dealNewsProviders();assert.ok(providers.length>=43);assert.equal(new Set(providers.map(p=>p.id)).size,providers.length);assert.ok(providers.every(p=>p.intervalMs===600000&&p.ttlMs===1800000&&p.configured));
});
test('priced publisher report preserves original content and exact referral; cannot become a cart verified product',async()=>{
 const {deals,publisherFeed,snapshot}=await collect();assert.equal(snapshot,false);assert.equal(deals.length,1);const deal=deals[0];assert.equal(deal.price,19.99);assert.equal(deal.originalPrice,null);assert.equal(deal.availability,'unknown');assert.equal(deal.condition,'unknown');assert.equal(deal.priceContext,undefined);assert.equal(deal.productIdentity,undefined);assert.equal(deal.promotions,undefined);assert.equal(deal.couponCandidates,undefined);assert.equal(deal.publisherOffer.descriptionHtml,offer().description);assert.equal(outbound(deal,JSON.stringify({walmart:'https://evil.example/{url}'})),'https://www.dealnews.com/123.html?iref=rss&x=1');assert.equal(publisherFeed.entries[0].validUntil,'2026-09-14T00:00:00.000Z');assert.ok(deal.id.length<128);
});
test('broad promotions remain searchable reports without fabricated prices',async()=>{
 const result=await collect([offer({title:'Walmart savings up to $20'})]);assert.equal(result.deals.length,0);assert.equal(result.publisherFeed.entries.length,1);assert.equal(result.publisherFeed.entries[0].reportedPriceCents,null);
});

test('upper and lower promotional price bounds never become exact prices',async()=>{
 for(const ending of ['or less','or more','and under','and up']){
  const result=await collect([offer({title:`Example meals for $20 ${ending}`})]);
  assert.equal(result.deals.length,0);assert.equal(result.publisherFeed.entries.length,1);assert.equal(result.publisherFeed.entries[0].reportedPriceCents,null);
 }
});
test('a different merchant is never relabeled as the selected retailer',async()=>{const result=await collect([offer({retailer:'Target'})]);assert.equal(result.deals.length,0);assert.equal(result.publisherFeed.entries.length,0);assert.equal(result.publisherFeed.rejected,1);});
test('explicit expired description withdraws an earlier saved item despite future RSS expiry',async()=>{const result=await collect([offer({description:'<p>Deal ends September 7.</p>'})]);assert.equal(result.deals.length,0);assert.equal(result.withdraw.length,1);assert.match(result.withdraw[0],/^dealnews-walmart-/);});
test('fixed feed is the only requested endpoint; source errors and Retry-After are preserved',async()=>{let calls=0;const failure=new SourceError('Slow down',120000,429);await assert.rejects(collectPublisherFeed(merchant,async(url)=>{calls++;assert.equal(url,merchant.url);throw failure;},now),error=>error===failure);assert.equal(calls,1);});
test('RSS requests accept the text/xml media type actually returned by the publisher',async()=>{await collectPublisherFeed(merchant,async(_url,init)=>{assert.match(init.headers.Accept,/(?:^|,\s*)text\/xml(?:;|,|$)/);return new Response(xml(),{headers:{'Content-Type':'text/xml; charset=utf-8'}});},now);});
test('unsafe content, duplicate conflicting prices and unknown dollar meaning stay out',()=>{
 const parser=createDealNewsParser(load);for(const input of [xml([offer({description:'<img src="https://evil.example/a" onerror="alert(1)">'})]),xml([offer(),offer({price:'29.99',title:'Example headphones for $30'})])])assert.equal(parser(input,{observedAt:now}).entries.length,0);
});
test('shared reports paginate, filter codes and exclude expiry or future records without retailer calls',async()=>{
 const result=await collect(Array.from({length:15},(_,i)=>offer({id:String(i)})));let data=publisherQuery([result.publisherFeed],new URLSearchParams(),now);assert.equal(data.total,15);assert.equal(data.rows.length,12);assert.equal(data.nextPage,2);data=publisherQuery([result.publisherFeed],new URLSearchParams('page=2&codes=yes&store=walmart&q=headphone'),now);assert.equal(data.rows.length,3);assert.equal(data.stores[0].count,15);assert.equal(publisherQuery([result.publisherFeed],new URLSearchParams(),now+1800000).total,0);assert.equal(publisherQuery([{...result.publisherFeed,observedAt:new Date(now+60000).toISOString()}],new URLSearchParams(),now).total,0);
});
test('invalid publisher queries fail before storage access',()=>{for(const query of ['x=1','page=-1','page=2&page=1','store=bad!','codes=no'])assert.throws(()=>publisherQuery([],new URLSearchParams(query),now));});

test('publisher search matches separated words across report fields and requires every word',async()=>{
 const result=await collect([offer({title:'Almond unsweetened milk for $20',description:'<p>Use coupon code "SAVE20".</p>'})]);
 const search=q=>publisherQuery([result.publisherFeed],new URLSearchParams({store:'walmart',q}),now);
 assert.equal(search('almond milk').total,1);
 assert.equal(search('walmart milk SAVE20').total,1);
 assert.equal(search('milk chocolate').total,0);
 assert.equal(search('target milk').total,0);
 assert.equal(publisherQuery([result.publisherFeed],new URLSearchParams({store:'target',q:'milk'}),now).total,0);
});

test('publisher search normalizes Unicode width, case and repeated whitespace',async()=>{
 const result=await collect([offer({title:'Almond unsweetened milk for $20'})]);
 const data=publisherQuery([result.publisherFeed],new URLSearchParams({q:'  ＡＬＭＯＮＤ\t\nＭＩＬＫ  '}),now);
 assert.equal(data.total,1);
});
test('publisher outbound rules preserve referral and reject alternate hosts or port tricks',()=>{for(const url of ['https://www.dealnews.com.evil.example/x','https://www.dealnews.com:444/x','https://www.dealnews.com\\@evil.example/x'])assert.equal(outbound({source:'dealnews-walmart',url},undefined),null);});
function scannerHarness({limit=true,failure=false}={}){
 const records=new Map(),calls=[],writes=[];class FixedDate extends Date{static now(){return now;}}
 const source=(id)=>({id:`dealnews-${id}`,name:id,configured:true,intervalMs:600000,ttlMs:1800000,run:async()=>{calls.push(id);if(failure)throw new SourceError('rate limited',900000,429);return{deals:[],publisherFeed:{retailerId:id,retailer:id,observedAt:new Date(now).toISOString(),entries:[],feedUrl:merchant.url,rejected:0},snapshot:false};}});
 const scanner=compile('lib/scanner.ts',{'./harborfreight-coupons':harbor,'./scan-lanes':lanes,'./providers':{getProviders:()=>[source('walmart'),source('target')],validDeal:()=>true,SourceError},'./storage':{config:()=>({}),storageName:()=> 'test',readSourceSummaries:async()=>Array.from(records,([key,value])=>key.startsWith('source:')?{...value,id:value.id??key.slice(7)}:null).filter(Boolean),getRecord:async key=>records.get(key),putRecord:async(key,kind,value)=>{records.set(key,value);writes.push({key,kind,value});},consumeLimit:async()=>limit,claim:async key=>key!=='cleanup',release:async()=>{},writeDeals:async()=>{},withdrawDeals:async()=>{}},'./public-collector':{},'./public-images':{}},{Date:FixedDate,crypto:webcrypto});
 return{records,calls,writes,run:()=>scanner.scan('heavy')};
}
test('a publisher rate-limit response pauses sibling merchant feeds',async()=>{const h=scannerHarness({failure:true});await h.run();assert.deepEqual(h.calls,['walmart']);assert.equal(h.records.get('publisher:dealnews:cooldown').until,now+900000);assert.equal(h.records.get('source:dealnews-target').state,'pending');});
test('application request budget queues work without issuing extra source requests',async()=>{const h=scannerHarness({limit:false});await h.run();assert.equal(h.calls.length,0);assert.equal(h.records.get('source:dealnews-walmart').state,'pending');});
test('successful empty feeds persist shared report storage and honest zero counts',async()=>{const h=scannerHarness();await h.run();assert.deepEqual(h.calls,['walmart','target']);assert.equal(h.records.get('source:dealnews-walmart').reportCount,0);assert.ok(h.writes.some(row=>row.kind==='publisher-feed'));});
test('an exact price withdrawn by current promotion data removes its earlier priced row immediately',async()=>{
 const before=await collect([offer()]);
 const after=await collect([offer({title:'Example headphones from $20',price:'0'})]);
 assert.equal(after.deals.length,0);
 assert.equal(after.publisherFeed.entries.length,1);
 assert.equal(after.publisherFeed.entries[0].reportedPriceCents,null);
 assert.deepEqual(after.withdraw,[before.deals[0].id]);
});
test('a rejected duplicate cannot withdraw a current accepted priced row',async()=>{
 const after=await collect([offer(),offer({published:'Invalid'})]);
 assert.equal(after.deals.length,1);
 assert.equal(after.publisherFeed.entries.length,1);
 assert.equal(after.publisherFeed.rejected,1);
 assert.deepEqual(after.withdraw,[]);
});
test('multiple rejected copies withdraw a previously priced GUID exactly once',async()=>{
 const before=await collect([offer()]);
 const after=await collect([offer({description:'<p>Deal ends September 7.</p>'}),offer({published:'Invalid'})]);
 assert.deepEqual(after.withdraw,[before.deals[0].id]);
});
test('a conflicting valid price duplicate still withdraws all prior price certainty',async()=>{
 const before=await collect([offer()]);
 const after=await collect([offer(),offer({price:'29.99',title:'Example headphones for $30'})]);
 assert.equal(after.deals.length,0);
 assert.equal(after.publisherFeed.entries.length,0);
 assert.deepEqual(after.withdraw,[before.deals[0].id]);
});

const fixtures=[['burgerking','Burger King','Crown Nuggets Kids Meal'],['wendys',"Wendy's",'Small Classic Frosty'],['mcdonalds',"McDonald's",'Breakfast Sandwich'],['tacobell','Taco Bell','Crunchwrap Supreme'],['pizzahut','Pizza Hut','Medium Pizza'],['dominos',"Domino's",'Perfect Combo'],['chipotle','Chipotle','Burrito Bowl'],['panera','Panera Bread','Bread Bowl Soup'],['chickfila','Chick-fil-A','Chicken Sandwich'],['starbucks','Starbucks Store','Iced Latte'],['dunkin','Dunkin Donuts Shop','Iced Coffee']];
const restaurantXml=(name,title)=>`<rss xmlns:dealnews="https://www.dealnews.com/rss" version="2.0"><channel><title>DealNews Offers</title><link>https://www.dealnews.com/</link><item><guid>https://www.dealnews.com/123.html</guid><title>${name} ${title} for $4</title><link>https://www.dealnews.com/123.html?iref=rss</link><pubDate>Sun, 13 Sep 2026 12:00:00 GMT</pubDate><description>Participating restaurant offer.</description><dealnews:retailer>${name}</dealnews:retailer><dealnews:price currency="USD">4</dealnews:price><dealnews:dealType>product</dealnews:dealType><dealnews:expires>2026-12-01T00:00:00Z</dealnews:expires></item></channel></rss>`;
for(const [id,name,title] of fixtures)test(`${name} food category survives discovery and stored catalog reclassification`,async()=>{
 const merchant={retailerId:id,name,url:'https://www.dealnews.com/?rss=1'};
 const result=await collectPublisherFeed(merchant,async()=>new Response(restaurantXml(name,title)),now);
 assert.equal(result.deals.length,1);
 assert.equal(result.deals[0].category,'food');
 assert.equal(retailCategory(result.deals[0]),'food');
});
test('restaurant fallback leaves nonrestaurant publisher products correctly classified',()=>{
 assert.equal(retailCategory({source:'dealnews-walmart',retailerId:'walmart',url:'https://www.dealnews.com/123.html',title:'Kids Cotton T-Shirt',category:'other'}),'kids');
 assert.equal(retailCategory({source:'dealnews-target',retailerId:'target',url:'https://www.dealnews.com/123.html',title:'Gaming OLED Television',category:'other'}),'electronics');
});

