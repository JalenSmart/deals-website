import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import{createRequire}from'node:module';import{createDealNewsParser,dealNewsDescriptionDeadline}from'../lib/dealnews-feed.mjs';
const require=createRequire(process.env.PRICE_DEALS_SITE?process.env.PRICE_DEALS_SITE+'/package.json':new URL('../package.json',import.meta.url)),{load}=require('cheerio'),parse=createDealNewsParser(load),root=new URL('./fixtures/dealnews/',import.meta.url),now=Date.parse('2026-09-13T23:35:00Z');
const deadline=(text,date='2026-08-28T16:29:03Z')=>dealNewsDescriptionDeadline(text,Date.parse(date));
test('actual expired REI LABORDAY26 report cannot use the RSS ninety-day expiry',()=>{
 const result=parse(fs.readFileSync(new URL('rei-expired.xml',root),'utf8'),{observedAt:now});
 assert.ok(!result.entries.some(e=>e.title.includes('Katmai')));assert.ok(result.rejected.some(e=>e.reason==='expired-description'));
});
test('actual B&H today-only report from August 31 is expired in September',()=>{
 const result=parse(fs.readFileSync(new URL('bh-today-only.xml',root),'utf8'),{observedAt:now});
 assert.ok(!result.entries.some(e=>e.title.includes('Deal Zone Deals')));assert.ok(result.rejected.some(e=>e.reason==='expired-description'));
});
test('a no-year month/day is anchored near publication, never silently moved to next year after expiry',()=>{
 assert.equal(deadline('Deal ends September 7.').deadline,Date.parse('2026-09-08T10:00:00Z'));
 assert.equal(deadline('Deal ends September 7.','2026-09-10T12:00:00Z').deadline,Date.parse('2026-09-08T10:00:00Z'));
});
test('year rollover resolves to the nearest publication year and preserves explicit years',()=>{
 assert.equal(deadline('Offer expires January 7.','2026-12-28T12:00:00Z').deadline,Date.parse('2027-01-08T10:00:00Z'));
 assert.equal(deadline('Offer expires December 31.','2027-01-03T12:00:00Z').deadline,Date.parse('2027-01-01T10:00:00Z'));
 assert.equal(deadline('Offer expires September 7, 2027.').deadline,Date.parse('2027-09-08T10:00:00Z'));
});
test('today-only uses publication calendar day in Eastern time and a bounded US end-of-day',()=>{
 assert.equal(deadline('Today only, save on this item.','2026-09-14T02:00:00Z').deadline,Date.parse('2026-09-14T10:00:00Z'));
 assert.equal(deadline('Offer ends tonight.','2026-09-13T23:00:00Z').deadline,Date.parse('2026-09-14T10:00:00Z'));
});
test('numeric and abbreviated dates are supported without interpreting arbitrary product numbers',()=>{
 for(const text of ['Deal ends 9/7.','Valid through Sept. 7.','Expires on Sep 7th.'])assert.equal(deadline(text).deadline,Date.parse('2026-09-08T10:00:00Z'));
 assert.equal(deadline('Model 9/7 has a September 7 display.').deadline,null);
});
test('conflicting dates, unsupported relative deadlines and invalid dates fail closed',()=>{
 for(const text of ['Deal ends September 7. Coupon expires September 9.','Sale ends Monday.','Offer ends next week.','Offer expires February 30, 2026.','Deal ends 13/7.'])assert.equal(deadline(text).ambiguous,true,text);
});
test('a holiday coupon name by itself never fabricates an expiry date',()=>{
 const result=deadline('Use coupon code "LABORDAY26" to save.');assert.equal(result.ambiguous,false);assert.equal(result.deadline,null);
});
test('duplicate mentions of the same deadline remain unambiguous',()=>{
 const result=deadline('Deal ends September 7. Coupon expires Sep 7.');assert.equal(result.ambiguous,false);assert.equal(result.deadline,Date.parse('2026-09-08T10:00:00Z'));
});
test('the Under Armour brand is not a price-range qualifier',()=>{
 const result=parse(fs.readFileSync(new URL('underarmour-priced.xml',root),'utf8'),{observedAt:now});
 assert.ok(result.entries.some(e=>e.title.startsWith('Under Armour')&&e.reportedPriceCents!==null));
});
