import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {load as loadHTML} from 'cheerio';
import {validatePublicPromotions} from '../lib/public-promotions.ts';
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
 const rows=parse().entries.filter(row=>row.code!==null);assert.deepEqual(rows.map(r=>r.code),['BEDROOM','LV2TEACH','4U2SAVE','4BLUSH']);
 for(const row of rows){assert(domain.currentPromotion(row,now));assert.equal(row.checkoutVerified,false);assert.equal(row.cartCalculationAllowed,false);assert.equal(row.sourceTimezone,'UTC-05:00');assert.equal(row.validUntil,now+1800000);assert(!row.terms.join(' ').includes('\\u002F'));}
 const jewelry=rows.find(r=>r.code==='4U2SAVE');assert.match(jewelry.title,/30% OFF WITH YOUR JCPENNEY CREDIT CARD.*25% OFF ANY OTHER WAY YOU PAY/);assert.match(jewelry.terms.join(' '),/Full amount of purchase must be on the JCPenney Credit Card/);
 const furniture=rows[0];assert.match(furniture.terms.join(' '),/contiguous United States/);assert.match(furniture.terms.join(' '),/in combination with other coupon/);assert.equal(furniture.expiresAt,'2026-09-13T23:59:59-05:00');assert.match(furniture.shopUrl,/^https:\/\/www.jcpenney.com\/g\/home-store\//);
});
test('exact expiry and scheduled-but-active publication windows are respected',()=>{
 assert.equal(parse().entries.filter(row=>row.code!==null).length,4);
 const end=Date.parse('2026-09-13T23:59:59-05:00');assert.equal(parse(fixture,end-1).entries.filter(row=>row.code!==null).length,4);assert.deepEqual(parse(fixture,end).entries.filter(row=>row.code!==null).map(r=>r.code),['4U2SAVE','4BLUSH']);
 assert(!parse(change(items=>{items[0].active=false;})).entries.some(r=>r.code==='BEDROOM'));
 assert(!parse(change(items=>{items[0].publishingStartDate='2026-09-13T23:50:00.000-05:00';})).entries.some(r=>r.code==='BEDROOM'));
});

const current=Date.parse('2026-09-14T09:30:00Z');
const inStore=(html=fixture,at=current)=>parse(html,at).entries.filter(row=>row.code===null);
function instoreChange(update=()=>{},dom=()=>{}){
 const html=change((_,iris)=>update(iris.content.rows[1].columns[0].components,iris));
 const $=loadHTML(html);dom($);return $.html();
}
function salonDuplicate(update=()=>{},hidden=false){
 let index;
 return instoreChange(components=>{const items=components[4].content.items,row=structuredClone(items[0]);index=items.length;row.index=index;update(row);items.push(row);},$=>{
  const card=$('#comp_couponlist_4 li[data-automation-id="list-item-0"]').clone().attr('data-automation-id',`list-item-${index}`);
  if(hidden)card.attr('hidden','');$('#comp_couponlist_4 li[data-automation-id="list-item-0"]').parent().append(card);
 });
}

test('teacher and salon offers preserve original terms, distinct redemption and source publication bounds',()=>{
 const rows=inStore();assert.equal(rows.length,2);
 const [teacher,salon]=rows;
 assert.equal(teacher.inStoreRedemption,'teacher-id');assert.match(teacher.terms.join(' '),/Valid Teacher ID must be presented with purchase\./);
 assert.equal(salon.inStoreRedemption,'original-barcode');assert.match(salon.subtitle,/New salon clients only.*\$30 or more/);
 assert.match(salon.terms.join(' '),/Cannot be combined with any other coupon or discount offer/);
 assert.equal(salon.expiresAt,'2026-09-30T23:59:59-05:00');
 for(const row of rows){assert(domain.currentPromotion(row,current));assert.equal(row.code,null);assert.equal(row.channel,'in-store');assert.equal(row.cartCalculationAllowed,false);assert.equal(row.checkoutVerified,false);assert(!JSON.stringify(row).includes('MC4641380003000000195120'));assert.equal(row.detailsUrl,'https://www.jcpenney.com/m/jcpenney-coupons');}
 const end=Date.parse('2026-09-20T23:59:59.999-05:00'),near=inStore(fixture,end-500);
 assert.equal(near.length,1);assert.equal(near[0].inStoreRedemption,'original-barcode');assert.equal(near[0].validUntil,end);
 const earlier=instoreChange(components=>{components[4].publishingEndDate='2026-09-14T04:40:00.000-05:00';});
 assert.equal(inStore(earlier)[1].validUntil,Date.parse('2026-09-14T09:40:00Z'));
});

test('changed eligibility, dates, template, links and barcode evidence omit only the affected in-store offer',()=>{
 const modifications=[
  row=>{row.content.disclaimer=row.content.disclaimer.replace('New clients only.','Existing clients only.');},
  row=>{row.content.disclaimerTemplate='Existing clients only.';},
  row=>{row.content.promoCode='UNCONFIRMED';},
  row=>{row.content.offers[0].barCode='12345';},
  row=>{row.content.offerEndDate='2026-10-31T23:59:59-05:00';},
  row=>{row.content.linkUrl='https://elsewhere.example/';},
  row=>{row.active=false;},
  row=>{row.publishingStartDate='2026-09-15T00:00:00.000-05:00';},
 ];
 for(const update of modifications){const html=instoreChange(components=>update(components[4].content.items[0]));assert.deepEqual(inStore(html).map(row=>row.inStoreRedemption),['teacher-id']);assert.deepEqual(parse(html,current).entries.filter(row=>row.code!==null),parse(fixture,current).entries.filter(row=>row.code!==null));}
 const noId=instoreChange(components=>{const c=components[3].content.items[2].content;c.disclaimer=c.disclaimer.replace('Valid Teacher ID must be presented with purchase.','');c.disclaimerTemplate=c.disclaimer;});
 assert.deepEqual(inStore(noId).map(row=>row.inStoreRedemption),['original-barcode']);
});

test('visible names, empty descriptions, barcode action and find-store link must agree with source data',()=>{
 for(const update of [card=>card.attr('hidden',''),card=>card.find('[data-automation-id="at-coupon-name"]').text('Different offer'),card=>card.find('[data-automation-id="at-coupon-description"]').remove(),card=>card.find('[data-automation-id="at-show-barcode-btn"]').remove(),card=>card.find('[data-automation-id="at-coupon-findStore"]').attr('href','https://example.test'),card=>card.find('[data-automation-id="at-coupon-code"]').text('SAVE20')]){
  const html=instoreChange(()=>{},$=>update($('#comp_couponlist_4 li[data-automation-id="list-item-0"]')));assert.deepEqual(inStore(html).map(row=>row.inStoreRedemption),['teacher-id']);
 }
});

test('hidden conflicts never suppress a visible offer; identical visible copies appear once',()=>{
 assert.equal(inStore(salonDuplicate(row=>{row.content.disclaimer+=' Extra restriction.';},true)).length,2);
 assert.equal(inStore(salonDuplicate()).length,2);
 assert.equal(inStore(salonDuplicate(row=>{row.id='00000000-0000-4000-8000-000000000000';})).length,2);
});

test('visible conflicting versions quarantine the offer even when a duplicate fails early validation',()=>{
 for(const update of [row=>{row.content.promoCode='CONFLICT';},row=>{row.content.disclaimerTemplate='Existing clients only.';},row=>{row.id='00000000-0000-4000-8000-000000000000';row.content.disclaimer+=' Extra restriction.';}])assert.deepEqual(inStore(salonDuplicate(update)).map(row=>row.inStoreRedemption),['teacher-id']);
});

test('both null-code offers pass strict collector ingress while forged subtype and eligibility data reject',()=>{
 const feed=parse(fixture,current),lease={lease:'d6dc2f22-0eb5-40ca-b932-a3c661955ebd',source:'jcpenney',claimedAt:current-1000,mode:'promotions-v1'};
 assert.deepEqual(validatePublicPromotions(feed,lease,current),feed);
 const [teacher,salon]=inStore();
 for(const patch of [{code:'SAVE20'},{sourceItemId:'00000000-0000-4000-8000-000000000000'},{inStoreRedemption:'teacher-id'},{benefit:'future-rewards'},{channel:'online'},{cartCalculationAllowed:true},{validUntil:current+1800001},{terms:[]}]){
  assert.throws(()=>validatePublicPromotions({...feed,entries:[{...salon,...patch}]},lease,current));
 }
 const invalidTeacher={...teacher,terms:teacher.terms.map(t=>t.replace('Valid Teacher ID must be presented with purchase.',''))};
 assert.throws(()=>validatePublicPromotions({...feed,entries:[invalidTeacher]},lease,current));
 assert.throws(()=>validatePublicPromotions({...feed,entries:[salon,salon]},lease,current));
 assert.throws(()=>validatePublicPromotions({...feed,entries:[{...feed.entries[0],code:null}]},lease,current));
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
