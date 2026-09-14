import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {load} from 'cheerio';
import {parseKohlsPromotions,discoverKohlsPromotions,collectKohlsPromotions,KOHLS_PROMOTIONS} from '../lib/kohls-promotions.ts';
import {calendarBounds,currentPromotion,retailerPromotionQuery} from '../lib/retailer-promotions.ts';
import {validatePublicPromotions} from '../lib/public-promotions.ts';
import {getProviders} from '../lib/providers.ts';
import {externallyCollected} from '../lib/public-collector.ts';
import {configuredSources} from '../scripts/public-collector.mjs';
const listing=fs.readFileSync(new URL('./fixtures/kohls-listing.html',import.meta.url),'utf8'),details=fs.readFileSync(new URL('./fixtures/kohls-printpass.html',import.meta.url),'utf8');
const DETAILS_URL='https://www.kohls.com/ecom/PrintPass/GENERIC_CUSTOMERAPPRECIATION/20260910.html',NOW=Date.parse('2026-09-14T06:20:00Z');
const parse=(l=listing,d=details,now=NOW,url=DETAILS_URL)=>parseKohlsPromotions(l,d,url,now);
function mutate(html,change){const $=load(html),before=$.html();change($);assert.notEqual($.html(),before,'Mutation must change its source evidence');return $.html();}

test('three official codes retain full terms, distinct eligibility, date precision and search',()=>{
  const feed=parse();assert.equal(feed.entries.length,3);assert.deepEqual(feed.entries.map(row=>row.code),['KOHLS30','REWARDS20','SAVING15']);
  for(const row of feed.entries){assert(currentPromotion(row,NOW));assert.equal(row.terms.length,2);assert.match(row.terms[1],/including age-specific discounts/);assert.match(row.terms[1],/Sephora/);assert.equal(row.datePrecision,'date-only');assert.equal(row.sourceTimezone,null);assert.equal(row.validUntil,NOW+1800000);assert.equal(row.expiresAt,undefined);assert.equal(row.checkoutVerified,false);assert.equal(row.cartCalculationAllowed,false);assert.equal(row.detailsUrl,DETAILS_URL);}
  assert.match(feed.entries[0].title,/with a Kohl's Card/);assert.match(feed.entries[1].subtitle,/Rewards membership required/);assert.doesNotMatch(feed.entries[2].title+' '+feed.entries[2].subtitle,/membership required|Pay with/);
  assert.equal(retailerPromotionQuery([feed],new URLSearchParams('store=kohls&q=SAVING15'),NOW).total,1);
  assert.equal(retailerPromotionQuery([feed],new URLSearchParams('store=walmart'),NOW).total,0);
});

test('date-only visibility and observation TTL use exact conservative bounds',()=>{
  const bounds=calendarBounds('2026-09-10','2026-09-20');
  assert.equal(parse(listing,details,bounds.start-1).entries.length,0);assert.equal(parse(listing,details,bounds.start).entries.length,3);
  assert.equal(parse(listing,details,bounds.end-1).entries.length,3);assert.equal(parse(listing,details,bounds.end).entries.length,0);
  const row=parse().entries[0];assert(currentPromotion(row,NOW+1799999));assert(!currentPromotion(row,NOW+1800000));
  assert(parse(listing,details,bounds.end-1).entries.every(row=>row.validUntil===bounds.end));
});

for(const [label,change] of [
  ['missing coupon', $=>$('.stackable__custapp-gpo').last().remove()],
  ['unknown coupon card', $=>$('#kcoupStack').append('<div class="kcoups-tile">Code: NEW50</div>')],
  ['unknown code without colon', $=>$('#kcoupStack').append('<div class="kcoups-tile">Use code NEW25</div>')],
  ['hidden ancestor', $=>$('#kcoupStack').wrap('<div style="display:none"></div>')],
  ['extra minimum spend on card', $=>$('.stackable__custapp-gpo').last().append('<p>Spend $500.</p>')],
  ['duplicate main root', $=>$('body').append($('#kcoupStack').clone())],
  ['missing generic link', $=>$('.stackable__custapp-hero a[href*="PrintPass"]').remove()],
  ['foreign details link', $=>$('.stackable__custapp-hero a[href*="PrintPass"]').attr('href','https://example.test/ecom/PrintPass/GENERIC_CUSTOMERAPPRECIATION/20260910.html')],
  ['aria code disagrees', $=>$('.stackable__custapp-gpo .absolute-link').first().attr('aria-label',(_,s)=>s.replace('KOHLS30','OTHER30'))],
  ['aria audience disagrees', $=>$('.stackable__custapp-gpo .absolute-link').first().attr('aria-label',(_,s)=>s.replace('Kohl’s Card Holders','Nonmembers'))],
  ['display percentage disagrees', $=>$('.stackable__percent-off .digit').first().text('90')],
  ['hidden card', $=>$('.stackable__custapp-gpo').first().attr('hidden','')],
  ['conflicting footer', $=>$('.exclusive-credit').html((_,s)=>s.replace('30%','90%'))],
  ['extra footer condition', $=>$('.exclusive-credit').append('<p>Minimum spend $500.</p>')],
  ['changed canonical', $=>$('link[rel=canonical]').attr('href','https://www.kohls.com/')],
])test('listing rejects '+label,()=>assert.throws(()=>parse(mutate(listing,change))));

for(const [label,change] of [
  ['missing disclosure', $=>$('.dw-disclosure').first().remove()],
  ['duplicate disclosure', $=>$('body').append($('.dw-disclosure').first().clone())],
  ['intervening condition', $=>$('article').first().after('<p>Only on Mondays.</p>')],
  ['intervening raw text condition', $=>$('article').last().after(' Only on Mondays. ')],
  ['condition outside offer', $=>$('article').first().append('<p>Only on Mondays.</p>')],
  ['unknown offer heading', $=>$('.dw-offer').first().append('<h4>Only on Mondays.</h4>')],
  ['missing exclusions', $=>$('.dw-disclosure--fine-type').first().remove()],
  ['extra hidden terms', $=>$('.dw-disclosure').first().append('<p hidden>Only on Mondays.</p>')],
  ['hidden article', $=>$('article').last().attr('style','display:none')],
  ['hidden terms paragraph', $=>$('.dw-disclosure--medium-type').last().attr('style','display:none')],
  ['hidden code paragraph', $=>$('#end .dw-offer p').filter((i,n)=>$(n).text().includes('Code:')).attr('style','display:none')],
  ['membership appended to public code', $=>$('#end .dw-offer p').filter((i,n)=>$(n).text().includes('Code:')).append(' Rewards membership required.')],
  ['minimum spend appended to date', $=>$('#end .dw-offer p').filter((i,n)=>$(n).text().includes('Ends')).append(' Spend $500.')],
  ['minimum spend in percentage container', $=>$('#end .dw-offer__percent-off').append('<p>Spend $500.</p>')],
  ['condition in shop CTA', $=>$('#end .dw-offer > a').append('<p>Spend $500.</p>')],
  ['missing year', $=>$('.dw-disclosure--medium-type').first().html((_,s)=>s.replace(', 2026.', '.'))],
  ['invalid date', $=>$('.dw-disclosure--medium-type').first().html((_,s)=>s.replace('09/10-09/20','02/30-09/20'))],
  ['reverse dates', $=>$('.dw-disclosure--medium-type').first().html((_,s)=>s.replace('09/10-09/20','09/21-09/20'))],
  ['different listing end', $=>$('.dw-disclosure--medium-type').first().html((_,s)=>s.replace('09/10-09/20','09/10-09/19'))],
  ['additional time', $=>$('.dw-disclosure--fine-type').first().append(' Ends at 9:00 PM ET.')],
  ['additional weekday restriction', $=>$('.dw-disclosure--fine-type').first().append(' Weekends only.')],
  ['named month restriction', $=>$('.dw-disclosure--fine-type').first().append(' Valid September 19 only.')],
  ['abbreviated month restriction', $=>$('.dw-disclosure--fine-type').first().append(' Valid Sept. 19 only.')],
  ['changed code', $=>$('.dw-offer p').filter((i,n)=>$(n).text().includes('Code: KOHLS30')).text('Code: CHANGED')],
  ['wrong benefit', $=>$('.dw-offer__percent-off h2').first().text('90% off')],
  ['missing card requirement', $=>$('.dw-offer > h3').first().text('Customer appreciation event Take an extra')],
  ['missing member rule', $=>$('.dw-disclosure--medium-type').first().html((_,s)=>s.replace(/Member must[\s\S]*?Rewards Account\./,''))],
  ['foreign shopping link', $=>$('.dw-offer > a').first().attr('href','https://example.test/')],
])test('linked terms reject '+label+' even after campaign expiry',()=>{
  const changed=mutate(details,change);assert.throws(()=>parse(listing,changed));assert.throws(()=>parse(listing,changed,Date.parse('2026-09-21T12:00Z')));
});

test('stored and external date-only rows reject invented identity, links, precision and TTL',()=>{
  const feed=parse(),row=feed.entries[0],lease={source:'kohls',lease:'b535bd55-505d-47a6-b49d-27132e124c6b',mode:'promotions-v1',claimedAt:NOW-1000};
  assert.deepEqual(validatePublicPromotions(feed,lease,NOW),feed);
  for(const patch of [{retailer:'JCPenney'},{id:'kohls:OTHER:2026-09-10:2026-09-20'},{sourceTimezone:'America/Chicago'},{expiresAt:new Date(NOW+1000).toISOString()},{startsAt:new Date(NOW).toISOString()},{validFromDate:null},{validUntil:NOW+1800001},{detailsUrl:DETAILS_URL+'?x=1'},{detailsUrl:DETAILS_URL+'#start'},{detailsUrl:DETAILS_URL.replace('20260910','20260230')},{shopUrl:'https://www.kohls.com/elsewhere'},{checkoutVerified:true},{cartCalculationAllowed:true}]){
    assert(!currentPromotion({...row,...patch},NOW));assert.throws(()=>validatePublicPromotions({...feed,entries:[{...row,...patch}]},lease,NOW));
  }
  for(const url of [DETAILS_URL.replace('https:','http:'),DETAILS_URL.replace('www.kohls.com','www.kohls.com:8443'),DETAILS_URL.replace('www.kohls.com','user@www.kohls.com'),DETAILS_URL.replace('GENERIC_CUSTOMERAPPRECIATION','OTHER'),DETAILS_URL+'?next=https://example.test/'])assert.throws(()=>parse(listing,details,NOW,url));
});

test('Kohls is registered once, supports explicit external assignment and preserves its publisher source',()=>{
  const providers=getProviders({});assert.equal(providers.filter(p=>p.id==='kohls').length,1);assert(providers.some(p=>p.id==='dealnews-kohls'));
  const p=providers.find(p=>p.id==='kohls');assert.equal(p.run,collectKohlsPromotions);assert.equal(p.intervalMs,900000);assert(p.configured);
  assert(externallyCollected('kohls',{EXTERNAL_COLLECTOR_SOURCES:'bestbuy,kohls'}));assert(!externallyCollected('kohls',{}));
  assert.deepEqual(configuredSources({PUBLIC_COLLECTOR_SOURCES:'bestbuy,kohls'}),['bestbuy','kohls']);
});

test('collector fetches the discovered terms exactly once and stops on upstream failure',async()=>{
  const original=globalThis.fetch,calls=[];
  try{
    globalThis.fetch=async(url,init)=>{calls.push({url,redirect:init.redirect});return new Response(url===KOHLS_PROMOTIONS.url?listing:details,{headers:{'content-type':'text/html'}});};
    const result=await collectKohlsPromotions();assert.equal(result.deals.length,0);assert.equal(result.promotionFeed.entries.length,3);
    assert.deepEqual(calls,[{url:KOHLS_PROMOTIONS.url,redirect:'manual'},{url:DETAILS_URL,redirect:'manual'}]);
    calls.length=0;globalThis.fetch=async(url)=>{calls.push(url);return new Response('Rate limited',{status:429,headers:{'retry-after':'3600'}});};
    await assert.rejects(collectKohlsPromotions(),e=>e.status===429&&e.retryAfterMs===3600000);assert.equal(calls.length,1);
  }finally{globalThis.fetch=original;}
});
