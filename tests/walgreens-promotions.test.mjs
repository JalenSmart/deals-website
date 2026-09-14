import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {moduleLoader} from './plain-cart-harness.mjs';
const parser=moduleLoader()('lib/walgreens-promotions');
const domain=moduleLoader()('lib/retailer-promotions');
const fixture=fs.readFileSync(new URL('./fixtures/walgreens-promotions.html',import.meta.url),'utf8');
const NOW=Date.parse('2026-09-14T02:50:39.645Z');
const parse=(html=fixture,now=NOW)=>parser.parseWalgreensPromotions(html,now);

test('nine observed official codes retain full eligibility without claiming cart or checkout verification',()=>{
 const rows=parse().entries;assert.equal(rows.length,9);
 assert.deepEqual(rows.map(row=>row.code),['WELL20','PICKUP10','REORDER25','DEAL20','SAVE25','DEAL30','WELCOME20','WAG10','DELIVERY20']);
 for(const row of rows){assert(domain.currentPromotion(row,NOW));assert.equal(row.validFromDate,null);assert.equal(row.sourceTimezone,'America/Chicago');assert.equal(row.validUntil,NOW+1800000);assert.equal(row.checkoutVerified,false);assert.equal(row.cartCalculationAllowed,false);assert.equal(row.price,undefined);}
 const code=value=>rows.find(row=>row.code===value);
 assert.match(code('WELL20').terms.join(' '),/purchase requirement of \$40.*after discounts/);assert.match(code('WELL20').terms.join(' '),/cannot be combined with any other promotional codes on the same product/);
 assert.match(code('WELCOME20').title,/New Customers/);assert.match(code('DELIVERY20').terms.join(' '),/applicable delivery charges/);assert.match(code('DEAL30').terms.join(' '),/valid prescription is required/);
});

test('Central-time deadlines preserve summer and winter offsets without an invented start',()=>{
 const rows=parse().entries;
 assert.equal(rows.find(row=>row.code==='WELL20').expiresAt,'2026-09-27T04:59:00.000Z');
 assert.equal(rows.find(row=>row.code==='DEAL30').expiresAt,'2027-01-01T05:59:00.000Z');
 assert.equal(rows.find(row=>row.code==='WAG10').expiresAt,'2027-09-01T04:59:00.000Z');
 assert.throws(()=>domain.centralPromotionEnd('2026-02-30'));
 const end=Date.parse(rows[0].expiresAt);assert(parse(fixture,end-1).entries.some(row=>row.code==='WELL20'));assert(!parse(fixture,end).entries.some(row=>row.code==='WELL20'));
});

test('source withdrawal removes absent codes while a partial or challenged page fails',()=>{
 const withdrawn=fixture.replace(/with code ([A-Z0-9_-]+)/g,'without a published code');
 assert.equal(parse(withdrawn).entries.length,0);
 for(const html of ['Verify you are human',fixture.replace('offer-details-long-term','missing-section'),fixture.replace('wag-footer-disclaimer-new','missing-footer'),fixture.replace('href="/promotion/offer-details"','href="https://elsewhere.example/"'),fixture+fixture])assert.throws(()=>parse(html));
});

test('mismatched codes, competing dates, incomplete terms and changed markup do not publish an apparently verified campaign',()=>{
 for(const html of [fixture.replace('Code WELL20 is valid','Code OTHER20 is valid'),fixture.replace('with code WAG10','with code WELL20'),fixture.replace('September 26th, 2026','February 30th, 2026'),fixture.replace('Code WELL20 is valid','Offer starts October 1, 2026. Code WELL20 is valid'),fixture.replace('11:59 p.m. Central Time on September 26th','10:59 p.m. Central Time on September 26th'),fixture.replace('<p>Offer available only on Walgreens.com. Code WELL20','<p><script>untrusted()</script>Offer available only on Walgreens.com. Code WELL20')])assert.throws(()=>parse(html));
});

test('freshness and source validation reject extended deadlines, foreign links and mismatched time models',()=>{
 const row=parse().entries[0];
 for(const patch of [{sourceUrl:'https://www.skechers.com/'},{retailer:'Other retailer'},{sourceTimezone:null},{validFromDate:'2026-09-01'},{expiresAt:'2026-09-28T04:59:00.000Z'},{validUntil:NOW+1800001},{observedAt:new Date(NOW+6000).toISOString()}])assert(!domain.currentPromotion({...row,...patch},NOW));
 assert(!domain.currentPromotion(row,NOW+1800000));
});

test('a second deadline without a year cannot be overlooked in current terms',()=>{
 for(const timing of ['Offer ends 9/12.','Valid until 9/12.','Valid through 9/12.','Offer ends tomorrow.'])assert.throws(()=>parse(fixture.replace('Code WELL20 is valid',timing+' Code WELL20 is valid')));
});

test('shared coupon search finds official order restrictions and correctly separates stores',()=>{
 const record=parse();
 for(const q of ['q=WELL20','q=New+Customers','q=delivery+charges','store=walgreens'])assert(domain.retailerPromotionQuery([record],new URLSearchParams(q),NOW).total>0);
 assert.equal(domain.retailerPromotionQuery([record],new URLSearchParams('store=walmart'),NOW).total,0);
 assert.equal(domain.retailerPromotionQuery([record],new URLSearchParams(),NOW+1800000).total,0);
});
