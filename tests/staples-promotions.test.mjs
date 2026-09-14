import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {load} from 'cheerio';
import {moduleLoader} from './plain-cart-harness.mjs';
const parser=moduleLoader()('lib/staples-promotions'),domain=moduleLoader()('lib/retailer-promotions');
const fixture=fs.readFileSync(new URL('./fixtures/staples-promotions.html',import.meta.url),'utf8');
const NOW=Date.parse('2026-09-14T03:59:19.255Z');
const parse=(html=fixture,now=NOW)=>parser.parseStaplesPromotions(html,now);
function edit(change){const $=load(fixture),state=JSON.parse($('#__NEXT_DATA__').text()),config=state.props.pageProps.initialState.SBASiteState.siteContent.fullData.componentsData.CouponConfigurator;change($,config,state);$('#__NEXT_DATA__').text(JSON.stringify(state));return $.html();}

test('all twelve published Staples codes preserve quantity, bundle and channel requirements',()=>{
  const rows=parse().entries;assert.equal(rows.length,12);assert.equal(new Set(rows.map(row=>row.id)).size,12);
  assert.deepEqual(rows.map(row=>row.code),['65134','66367','96426','66661','19892','21343','12943','85129','88092','45474','24971','37262']);
  assert.match(rows[0].title,/buy 5 or more/);assert.match(rows[1].title,/purchase of a monitor, laptop, or PC/);assert.equal(rows.filter(row=>row.channel==='in-store-and-online').length,5);
  for(const row of rows){assert(domain.currentPromotion(row,NOW));assert.equal(row.termsAvailability,'not-supplied');assert.equal(row.redemption,'retailer-clip');assert.equal(row.manualCodeEntryVerified,false);assert.equal(row.checkoutVerified,false);assert.equal(row.cartCalculationAllowed,false);assert.deepEqual(row.terms,[]);assert.equal(row.validFromDate,null);assert.equal(row.sourceTimezone,null);assert.equal(row.expiresAt,undefined);assert.equal(row.price,undefined);assert.equal(row.validUntil,NOW+1800000);}
});

test('source evidence remains a public code field and does not require manual-entry text',()=>{
  const $=load(fixture);assert(!$('main').text().includes('65134'));
  const html=edit(($,_config,state)=>{state.props.pageProps.initialState.unrelated={CouponCodes:['EXTRA99','FAKE']};});
  assert.deepEqual(parse(html),parse());
});

test('incomplete shells and unknown empty collections cannot silently withdraw every coupon',()=>{
  for(const html of ['<html>Verify</html>',fixture+fixture,fixture.replace('id="aboveFoldContainer"','id="missing"'),fixture.replace('Coupon Corner | Staples','Unrelated page'),edit(($,configs)=>{configs[0].couponCards=[];configs[0].totalCoupons=0;configs[0].totalOnlineCoupons=0;configs[0].totalInstoreCoupons=0;$('main').empty();}),edit(($,configs)=>configs.push(configs[0]))])assert.throws(()=>parse(html));
});

test('mismatched visible evidence and inconsistent totals reject the complete response',()=>{
  const changes=[($,configs)=>configs[0].totalCoupons++,($,configs)=>configs[0].totalOnlineCoupons--,($,configs)=>configs[0].totalInstoreCoupons++,($,configs)=>configs[0].couponCards[0].headliner='99% off',($,configs)=>configs[0].couponCards[0].subHeadliner='everything',($,configs)=>configs[0].couponCards[0].endDate='01/03/27',($,configs)=>configs[0].couponCards[0].channel='omni',($)=>$('main button').filter((_,node)=>$(node).text()==='Clip').first().remove()];
  for(const change of changes)assert.throws(()=>parse(edit(change)));
});

test('duplicate codes, unsafe destinations and newly supplied conditions require review',()=>{
  const changes=[($,configs)=>configs[0].couponCards[1].couponCode=configs[0].couponCards[0].couponCode,($,configs)=>configs[0].couponCards[0].couponCode='not a code',($,configs)=>configs[0].couponCards[0].destinationUrl='https://www.staples.com.evil.example/',($,configs)=>configs[0].couponCards[0].destinationUrl='https://password@www.staples.com/',($,configs)=>configs[0].couponCards[0].terms='Only new accounts',($,configs)=>configs[0].couponCards[0].startDate='10/01/26'];
  for(const change of changes)assert.throws(()=>parse(edit(change)));
  for(const field of ['membershipRequired','minimumPurchase','eligibility'])assert.throws(()=>parse(edit(($,configs)=>{configs[0].couponCards[0][field]='Additional requirement';})));
  assert.throws(()=>parse(edit(($,configs)=>{configs[0].terms='Applies to every coupon';})));
});

test('date-only expiry has no invented start and never renews beyond the internal cutoff',()=>{
  const row=parse().entries.find(row=>row.code==='45474'),end=domain.calendarBounds(row.validThroughDate,row.validThroughDate).end;
  assert.equal(new Date(end).toISOString(),'2026-10-03T10:00:00.000Z');
  assert(parse(fixture,end-1).entries.some(row=>row.code==='45474'));assert(!parse(fixture,end).entries.some(row=>row.code==='45474'));
  assert.equal(parse(fixture,end-1).entries.find(row=>row.code==='45474').validUntil,end);
  assert.throws(()=>parse(edit(($,configs)=>{configs[0].couponCards[0].endDate='02/30/27';})));
  assert(!domain.currentPromotion(row,NOW+1800000));assert(!domain.currentPromotion({...row,validUntil:NOW+1800001},NOW));
});

test('consumer validation rejects altered redemption, missing metadata and foreign source claims',()=>{
  const row=parse().entries[0];
  for(const patch of [{termsAvailability:undefined},{redemption:undefined},{manualCodeEntryVerified:true},{channel:'store'},{validFromDate:'2026-09-01'},{expiresAt:null},{sourceTimezone:'America/Chicago'},{terms:['Fabricated eligibility']},{retailerId:'skechers',retailer:'Skechers'},{sourceUrl:'https://www.staples.com/other'},{detailsUrl:'https://www.staples.com/other'},{shopUrl:'https://evil.example/'},{observedAt:new Date(NOW+6000).toISOString()}])assert(!domain.currentPromotion({...row,...patch},NOW),JSON.stringify(patch));
});

test('saved official search finds requirements and codes without admitting cart pricing data',()=>{
  for(const q of ['q=shipping+5','q=66367','q=monitor+Logitech','store=staples'])assert(domain.retailerPromotionQuery([parse()],new URLSearchParams(q),NOW).total>0);
  assert.equal(domain.retailerPromotionQuery([parse()],new URLSearchParams('store=walmart'),NOW).total,0);
  assert.equal(domain.retailerPromotionQuery([parse()],new URLSearchParams(),NOW+1800000).total,0);
});

test('scheduled collector requests only the published coupon page and preserves upstream backoff',async()=>{
  let calls=0;class ClockDate extends Date{static now(){return NOW;}}
  const collector=moduleLoader({'./retailer-core':{request:async(url,options)=>{calls++;assert.equal(url,parser.STAPLES_PROMOTIONS.url);assert.equal(options.redirect,'manual');return new Response(fixture);}}},{Date:ClockDate})('lib/staples-promotions');
  const batch=await collector.collectStaplesPromotions();assert.equal(calls,1);assert.equal(batch.promotionFeed.entries.length,12);assert.deepEqual(batch.deals,[]);
  const failure=Object.assign(new Error('Retry later'),{retryAfterMs:120000,status:429});
  const unavailable=moduleLoader({'./retailer-core':{request:async()=>{throw failure;}}})('lib/staples-promotions');
  await assert.rejects(unavailable.collectStaplesPromotions(),error=>error===failure);
});
