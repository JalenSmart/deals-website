import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {load} from 'cheerio';
import {parseCvsPhotoPromotions} from '../lib/cvs-photo-promotions';
import {currentPromotion,retailerPromotionQuery,zonedPromotionTime} from '../lib/retailer-promotions';

const html=fs.readFileSync(new URL('./fixtures/cvs-photo-coupons.html',import.meta.url),'utf8');
const now=Date.parse('2026-09-14T10:05:08Z');
const parse=(value=html,at=now)=>parseCvsPhotoPromotions(value,at);
const edit=(change:($:ReturnType<typeof load>)=>void)=>{const $=load(html);change($);return $.html();};
const terms='[data-testid="contentful-rich-text-wrapper"] > p';
const codes=(value=html,at=now)=>parse(value,at).entries.map(row=>row.code);

test('captured CVS campaigns include public terms-only BOOK8, merge SEPT50 cards, and exclude contradictory mug sizes',()=>{
  const feed=parse();assert.deepEqual(codes(),['PRINT3X','REPO5','POSTER70','SEPT50','BOOK8','25CAN']);
  const $=load(html);
  for(const row of feed.entries){
    assert.ok(row.datePrecision==='minute'&&row.validFromDate!==null);
    assert.deepEqual(row.terms,[$(terms).toArray().map(p=>$(p).text().replace(/\s+/g,' ').trim()).find(text=>text.includes(`enter promo code ${row.code} `))]);
    assert.equal(row.cartCalculationAllowed,false);assert.equal(row.checkoutVerified,false);assert.equal(row.datePrecision,'minute');
    assert.equal(row.startsAt,'2026-09-13T04:01:00.000Z');assert.equal(row.expiresAt,'2026-09-20T03:59:00.000Z');assert.equal(row.validUntil,now+1800000);assert.equal(currentPromotion(row,now),true);
    assert.match(row.terms[0],/Only one discount may be applied to each item/);
  }
  assert.equal(retailerPromotionQuery([feed],new URLSearchParams('store=cvs&q=BOOK8'),now).total,1);
});
test('missing or foreign source structure cannot publish an empty success',()=>{
  for(const value of [html.replace('https://www.cvs.com/photo/cvs-photo-coupons','https://example.com/'),edit($=>$(terms).parent().remove()),edit($=>$('main').attr('hidden','')),html+html])assert.throws(()=>parse(value));
});
test('conflicting repeated terms quarantine that code in either source order; exact duplicates are deduplicated',()=>{
  for(const before of [false,true]){
    const value=edit($=>{const p=$(terms).filter((_,p)=>$(p).text().includes('enter promo code BOOK8 '));const duplicate=p.clone().text(p.text().replace('for $8.','for $9.'));if(before)p.before(duplicate);else p.after(duplicate);});
    assert.equal(codes(value).includes('BOOK8'),false);
  }
  assert.equal(codes(edit($=>$(terms).first().after($(terms).first().clone()))).length,6);
});
test('hidden campaigns and incomplete inline restrictions cannot become visible coupons',()=>{
  assert.equal(codes(edit($=>$(terms).filter((_,p)=>$(p).text().includes('enter promo code BOOK8 ')).attr('hidden',''))).includes('BOOK8'),false);
  assert.equal(codes(edit($=>$(terms).filter((_,p)=>$(p).text().includes('enter promo code BOOK8 ')).append('<span style="display:none"> Additional condition</span>'))).includes('BOOK8'),false);
});
test('headline amount, product scope and membership conflicts quarantine the affected campaign',()=>{
  for(const headline of ['Get 80% off posters*','Get 70% off mugs*','Members only: Get 70% off posters*']){
    const value=edit($=>$('[data-testid="deals-banner-card"]').filter((_,card)=>$(card).text().includes('POSTER70')).find('h3').text(headline));
    assert.equal(codes(value).includes('POSTER70'),false);assert.equal(codes(value).includes('REPO5'),true);
  }
});
test('minute start, deadline and observation freshness all govern visibility',()=>{
  const start=Date.parse('2026-09-13T04:01:00Z'),end=Date.parse('2026-09-20T03:59:00Z');
  assert.equal(parse(html,start-1).entries.length,0);assert.equal(parse(html,start).entries.length,6);
  const feed=parse(html,end-1);assert.equal(feed.entries.length,6);assert.ok(feed.entries.every(row=>row.validUntil===end));assert.equal(parse(html,end).entries.length,0);
  const row=parse().entries[0];assert.ok(row.datePrecision==='minute'&&row.validFromDate!==null);assert.equal(currentPromotion(row,now+1800000),false);assert.equal(currentPromotion({...row,startsAt:'2026-09-13T00:00:00.000Z'},now),false);
});
test('redemption amounts and exact sizes must agree with advertised terms titles',()=>{
  for(const value of [html.replace('for only $5.','for only $50.'),html.replace('Offer applies to 16x20 repositionable posters only.','Offer applies to 11x14 repositionable posters only.')]){
    assert.equal(codes(value).includes('REPO5'),false);assert.equal(codes(value).length,5);
  }
});
test('invalid dates, unsupported clocks and additional windows are rejected per campaign',()=>{
  for(const value of [html.replaceAll('9/19/26','2/30/26'),html.replaceAll('12:01 AM ET','1:00 AM ET'),html.replaceAll('Savings are not transferable.','Savings are not transferable. Offer ends 9/15/26.')])assert.equal(parse(value).entries.length,0);
});
test('Eastern date conversion honors seasonal offsets and rejects ambiguous/nonexistent clock times',()=>{
  assert.equal(new Date(zonedPromotionTime('2026-01-13',0,1,'America/New_York')).toISOString(),'2026-01-13T05:01:00.000Z');
  assert.equal(new Date(zonedPromotionTime('2026-09-13',0,1,'America/New_York')).toISOString(),'2026-09-13T04:01:00.000Z');
  assert.throws(()=>zonedPromotionTime('2026-03-08',2,30,'America/New_York'));assert.throws(()=>zonedPromotionTime('2026-11-01',1,30,'America/New_York'));
});
