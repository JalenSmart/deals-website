import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {moduleLoader} from './plain-cart-harness.mjs';
const load=moduleLoader(),parser=load('lib/jcpenney-promotions'),domain=load('lib/retailer-promotions');
const fixture=fs.readFileSync(new URL('./fixtures/jcpenney-promotions.html',import.meta.url),'utf8');
const now=Date.parse('2026-09-14T03:13:46Z');
const parse=(html=fixture,at=now)=>parser.parseJCPenneyPromotions(html,at);
function change(mutator){
 const begin=fixture.indexOf('"irisData":')+'"irisData":'.length;
 let depth=0,quoted=false,escaped=false,end=begin;
 for(;end<fixture.length;end++){const char=fixture[end];if(quoted){if(escaped)escaped=false;else if(char==='\\')escaped=true;else if(char==='"')quoted=false;continue;}if(char==='"')quoted=true;else if(char==='{')depth++;else if(char==='}'&&--depth===0){end++;break;}}
 const iris=JSON.parse(fixture.slice(begin,end));mutator(iris.content.rows[1].columns[0].components[2].content.items,iris);
 return fixture.slice(0,begin)+JSON.stringify(iris)+fixture.slice(end);
}
test('all four published online codes preserve offer tiers, exclusions, exact timestamps and links',()=>{
 const rows=parse().entries;assert.deepEqual(rows.map(r=>r.code),['BEDROOM','LV2TEACH','4U2SAVE','4BLUSH']);
 for(const row of rows){assert(domain.currentPromotion(row,now));assert.equal(row.checkoutVerified,false);assert.equal(row.cartCalculationAllowed,false);assert.equal(row.sourceTimezone,'UTC-05:00');assert.equal(row.validUntil,now+1800000);assert(!row.terms.join(' ').includes('\\u002F'));}
 const jewelry=rows.find(r=>r.code==='4U2SAVE');assert.match(jewelry.title,/30% OFF WITH YOUR JCPENNEY CREDIT CARD.*25% OFF ANY OTHER WAY YOU PAY/);assert.match(jewelry.terms.join(' '),/Full amount of purchase must be on the JCPenney Credit Card/);
 const furniture=rows[0];assert.match(furniture.terms.join(' '),/contiguous United States/);assert.match(furniture.terms.join(' '),/in combination with other coupon/);assert.equal(furniture.expiresAt,'2026-09-13T23:59:59-05:00');assert.match(furniture.shopUrl,/^https:\/\/www.jcpenney.com\/g\/home-store\//);
});
test('exact expiry and scheduled-but-active publication windows are respected',()=>{
 assert.equal(parse().entries.length,4);
 const end=Date.parse('2026-09-13T23:59:59-05:00');assert.equal(parse(fixture,end-1).entries.length,4);assert.deepEqual(parse(fixture,end).entries.map(r=>r.code),['4U2SAVE','4BLUSH']);
 assert(!parse(change(items=>{items[0].active=false;})).entries.some(r=>r.code==='BEDROOM'));
 assert(!parse(change(items=>{items[0].publishingStartDate='2026-09-13T23:50:00.000-05:00';})).entries.some(r=>r.code==='BEDROOM'));
});
test('unrecognized, duplicate, empty or partially displayed source data cannot clear prior coupons',()=>{
 for(const [index,html] of ['Check your browser',fixture+fixture,fixture.replace(/<title\b[^>]*>[^<]*<\/title>/,'<title>Loading…</title>'),fixture.replace('>Online<','>Not available<'),change(items=>{items.length=0;}),change(items=>{items.pop();}),change(items=>{items[0].content.promoCode='OTHER';})].entries())assert.throws(()=>parse(html),`Rejected invalid source ${index}`);
});
test('visible offer mismatch, foreign shop URL, missing disclaimer and mismatched dates fail closed',()=>{
 for(const modify of [items=>{items[0].content.offers[0].headLine='90% off';},items=>{items[0].content.linkUrl='https://elsewhere.example/';},items=>{items[0].content.disclaimer='';},items=>{items[0].content.disclaimer=items[0].content.disclaimer.replace('Enter online code BEDROOM','Enter online code OTHER');},items=>{items[0].content.offerEndDate='2026-09-20T23:59:59-05:00';},items=>{items[0].content.offerEndDate='2026-02-30T23:59:59-05:00';}])assert.throws(()=>parse(change(modify)));
});
test('source offset is preserved in readable times without guessing a named zone',()=>{
 assert.match(domain.formatOffsetPromotionTime('2026-09-13T23:59:59-05:00'),/September 13, 2026.*11:59:59 PM UTC-05:00/);
 assert.equal(domain.offsetPromotionTime('2026-11-01T01:30:00-05:00').at,Date.parse('2026-11-01T06:30:00Z'));
 assert.equal(domain.offsetPromotionTime('2026-11-01T01:30:00-06:00').at,Date.parse('2026-11-01T07:30:00Z'));
 for(const value of ['2026-02-30T23:59:59-05:00','2026-09-13T24:00:00-05:00','2026-09-13T23:59:59','2026-09-13T23:59:59+14:30'])assert.throws(()=>domain.offsetPromotionTime(value));
});
test('stored JCPenney rows retain strict source, freshness and timestamp validation',()=>{
 const row=parse().entries[0];
 for(const patch of [{retailer:'Walmart'},{sourceUrl:'https://www.walmart.com/'},{datePrecision:'minute'},{sourceTimezone:'America/Chicago'},{validFromDate:'2026-09-01'},{startsAt:'2026-09-15T00:00:00-05:00'},{validUntil:now+1800001},{checkoutVerified:true}])assert(!domain.currentPromotion({...row,...patch},now));
 assert(!domain.currentPromotion(row,now+1800000));
 assert.equal(domain.retailerPromotionQuery([parse()],new URLSearchParams('store=jcpenney&q=4U2SAVE'),now).total,1);
});
