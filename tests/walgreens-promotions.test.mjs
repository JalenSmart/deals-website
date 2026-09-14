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
 const rows=parse().entries.filter(row=>row.code!==null);assert.equal(rows.length,9);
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
 assert.equal(parse(withdrawn).entries.filter(row=>row.code!==null).length,0);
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

test('six dated future-reward offers retain complete terms and distinct redemption without invented codes',()=>{
 const rows=parse().entries.filter(row=>row.code===null);assert.equal(rows.length,6);
 assert.equal(new Set(rows.map(row=>row.id)).size,6);assert.equal(rows.filter(row=>row.title.includes('Old Spice')).length,2);
 for(const row of rows){assert(domain.currentPromotion(row,NOW));assert.equal(row.benefit,'future-reward');assert.equal(row.cartCalculationAllowed,false);assert.equal(row.checkoutVerified,false);assert.equal(row.expiresAt,undefined);assert.equal(row.price,undefined);assert.equal(row.datePrecision,'date-only');assert.match(row.terms.join(' '),/Walgreens Cash rewards good on future purchases/);}
 const clipped=rows.find(row=>row.rewardRedemption==='clip');assert.equal(clipped.validFromDate,'2026-09-13');assert.equal(clipped.validThroughDate,'2026-09-19');assert.match(clipped.subtitle,/single use/);assert.match(clipped.terms.join(' '),/clip offer.*in store and online/);
 for(const row of rows.filter(row=>row.rewardRedemption==='account')){assert.equal(row.validFromDate,null);assert.match(row.subtitle,/entire order.*shipped or picked up/);assert.doesNotMatch(row.subtitle,/clip|single use/i);assert.match(row.timingNote,/omits AM or PM/);}
 assert.match(rows.find(row=>row.title.includes('Beauty')).terms.join(' '),/Excludes gift sets, Design Essentials/);
 assert(!rows.some(row=>/vaccin|vitamin/i.test(row.title)));
 for(const q of ['Pampers','Old Spice','Beauty'])assert(domain.retailerPromotionQuery([parse()],new URLSearchParams({q}),NOW).rows.some(row=>row.code===null));
 assert.equal(domain.retailerPromotionQuery([parse()],new URLSearchParams({q:'null'}),NOW).total,0);
});

test('reward earning windows use conservative calendar boundaries without treating them as earned-cash expiration',()=>{
 const rows=parse().entries.filter(row=>row.code===null),clip=rows.find(row=>row.rewardRedemption==='clip'),end=domain.calendarBounds('2026-09-19','2026-09-19').end;
 assert(!parse(fixture,Date.parse('2026-09-13T11:59:59Z')).entries.some(row=>row.id===clip.id));
 assert(parse(fixture,Date.parse('2026-09-13T12:00:00Z')).entries.some(row=>row.id===clip.id));
 assert.equal(parse(fixture,end-1).entries.filter(row=>row.code===null&&row.validThroughDate==='2026-09-19').length,5);
 assert.equal(parse(fixture,end).entries.filter(row=>row.code===null&&row.validThroughDate==='2026-09-19').length,0);
 for(const row of rows)assert.equal(row.rewardExpiresAt,undefined);
});

test('unsupported or partial rewards do not remove the nine unchanged valid code offers',()=>{
 const baseline=parse().entries.filter(row=>row.code!==null);
 const rewardBlock=fixture.match(/<h3><span[^>]*>Buy 3\+ select Pampers[\s\S]*?<\/p>/)[0];
 const changes=[
  block=>block.replace('select Pampers','select Wrong Brand'),
  block=>block.replace('good on future purchases','available as immediate cash'),
  block=>block.replace('September 19th, 2026 at 11:59 CT','February 30th, 2026 at 11:59 CT'),
  block=>block.replace('September 19th, 2026 at 11:59 CT','September 19th, 2026 at 11:59 PM CT'),
  block=>block.replace('No cash back.','No cash back. Offer ends tomorrow.'),
  block=>block.replace('Must be logged into account at the time of checkout.',''),
  block=>block.replace('Must be a myWalgreens™ member.',''),
  block=>block.replace('will be applied to your','will not be applied to your'),
  block=>block.replace('<h3>','<h3 hidden>'),
  block=>block.replace('<h3><span','<h3><span hidden'),
  block=>block.replace('<p>','<p style="display:none">'),
  block=>block.replace('<p>','<p><script>bad()</script>'),
 ];
 for(const change of changes){const result=parse(fixture.replace(rewardBlock,change(rewardBlock))).entries;assert.deepEqual(result.filter(row=>row.code!==null),baseline);assert(!result.some(row=>row.code===null&&row.title.includes('Pampers')));}
 const withdrawn=parse(fixture.replace(rewardBlock,''));assert.equal(withdrawn.entries.filter(row=>row.code===null).length,5);
 const conflicting=parse(fixture.replace(rewardBlock,rewardBlock+rewardBlock.replace('Other exclusions apply.','Other exclusions apply. Limit one per customer.')));
 assert(!conflicting.entries.some(row=>row.code===null&&row.title.includes('Pampers')));assert.deepEqual(conflicting.entries.filter(row=>row.code!==null),baseline);
 assert.equal(parse(fixture.replace(rewardBlock,rewardBlock+rewardBlock)).entries.filter(row=>row.code===null).length,6);
 const conflictingDate=parse(fixture.replace(rewardBlock,rewardBlock+rewardBlock.replace('September 19th','September 26th')));assert(!conflictingDate.entries.some(row=>row.code===null&&row.title.includes('Pampers')));
 for(const other of [rewardBlock.replace('September 19th','September 1st'),rewardBlock.replace('will be applied to your','will not be applied to your')]){
  for(const blocks of [rewardBlock+other,other+rewardBlock])assert(!parse(fixture.replace(rewardBlock,blocks)).entries.some(row=>row.code===null&&row.title.includes('Pampers')));
 }
});

test('current-record validation binds reward metadata to source evidence and isolates null codes',()=>{
 const row=parse().entries.find(row=>row.code===null);
 for(const patch of [{benefit:'immediate-discount'},{rewardRedemption:'account'},{validFromDate:null},{validThroughDate:'2026-09-20'},{subtitle:'No account required'},{timingNote:'Expires at midnight'},{checkoutVerified:true},{cartCalculationAllowed:true},{code:'MADEUP'},{retailerId:'walmart'},{sourceUrl:'https://www.walmart.com/'},{validUntil:NOW+1800001},{terms:['Unverified reward']},{termsAvailability:'not-supplied'},{redemption:'retailer-clip'}])assert(!domain.currentPromotion({...row,...patch},NOW),JSON.stringify(patch));
 assert(!domain.currentPromotion({...parse().entries[0],code:null},NOW));assert(!domain.currentPromotion(row,NOW+1800000));
});
