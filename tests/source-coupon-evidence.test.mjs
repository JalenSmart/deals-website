import test from 'node:test';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';
const {amazonCouponEvidence:amazon,enrichWalmartCandidateRequirements:enrich}=await import(process.env.SOURCE_COUPON_MODULE?pathToFileURL(process.env.SOURCE_COUPON_MODULE).href:new URL('../lib/source-coupon-evidence.ts',import.meta.url).href);
const now=Date.parse('2026-09-13T01:00:00Z');
const raw={asin:'B01LYC1XSM',coupon:{label:{fragments:[{text:'You pay '},{money:{amount:'55.99',currencyCode:'USD',convertedFrom:{amount:'55.99',currencyCode:'USD'}}}]},messaging:{text:' with coupon'},id:'/promo/A34Q1B54ZBEZ51'}};
const percent={asin:'B0G64ZJ5MQ',coupon:{label:{text:'Save 5%'},messaging:{text:' with coupon'},id:'/promo/ACTUALSHAPETEST'}};
test('actual archived You-pay coupon preserves source quote and promotion identity, not a code',()=>{
 const r=amazon(raw,79.99,null,now);assert.equal(r.conditionalPrice,55.99);assert.equal(r.promotion.value,24);assert.equal(r.promotion.id,'amazon-B01LYC1XSM-A34Q1B54ZBEZ51');assert.equal(r.promotion.code,null);assert.deepEqual(r.promotion.stackWith,[]);
});
test('explicit Save percent becomes conditional percent metadata, not an invented You-pay quote',()=>{
 const r=amazon(percent,59.99,null,now);assert.equal(r.promotion.type,'percent');assert.equal(r.promotion.value,5);assert.equal(r.conditionalPrice,null);assert.match(r.coupon,/Save 5%/);assert.equal(r.promotion.requirements.some(x=>/conditional/.test(x)),true);
});
test('explicit dollar saving retains exact amount without treating total reference-price saving as a coupon',()=>{
 const p=structuredClone(percent);p.coupon.label.text='Save $1.35';const r=amazon(p,26.98,null,now);assert.equal(r.promotion.value,1.35);assert.equal(r.promotion.type,'amount');assert.equal(r.conditionalPrice,null);
});
for(const [label,mutate] of [
 ['wrong currency',p=>p.coupon.label.fragments[1].money.currencyCode='EUR'],
 ['conversion mismatch',p=>p.coupon.label.fragments[1].money.convertedFrom.amount='5.99'],
 ['multiple money fragments',p=>p.coupon.label.fragments.push(p.coupon.label.fragments[1])],
 ['non-money extra fragment',p=>p.coupon.label.fragments.push({text:'on next purchase'})],
 ['fractional cent',p=>p.coupon.label.fragments[1].money.amount='55.999'],
 ['negative amount',p=>p.coupon.label.fragments[1].money.amount='-1.00'],
 ['higher target',p=>p.coupon.label.fragments[1].money.amount='100.00'],
 ['wrong semantics',p=>p.coupon.label.fragments[0].text='Save '],
 ['conflicting label',p=>p.coupon.label.text='Save 5%'],
 ['future order',p=>p.coupon.messaging.text=' with coupon on your next order'],
 ['no coupon',p=>p.coupon.messaging.text=' without coupon'],
 ['reward',p=>p.coupon.messaging.text=' with coupon and cashback'],
 ['invalid source ID',p=>p.coupon.id='https://evil.example/promo/AAA'],
 ['malformed ASIN',p=>p.asin='B01LYC1XSM\n'],
 ])test(`reject unsupported quantitative evidence: ${label}`,()=>{const p=structuredClone(raw);mutate(p);assert.equal(amazon(p,79.99,null,now).promotion,null);});
for(const value of ['Save 100%','Save 0%','Save 5% on 2','Save up to 20%','Earn $5','Save $100.00','Save $0','Save 5.001%'])test(`reject ambiguous/invalid label ${value}`,()=>{const p=structuredClone(percent);p.coupon.label.text=value;assert.equal(amazon(p,59.99,null,now).promotion,null);});
test('expiry and cent-precise current quote gates remain intact',()=>{
 assert.equal(amazon(raw,79.999,null,now).promotion,null);assert.equal(amazon(raw,79.99,new Date(now).toISOString(),now).promotion,null);assert.equal(amazon(raw,79.99,'garbage',now).promotion,null);
 const end=new Date(now+60000).toISOString();assert.equal(amazon(raw,79.99,end,now).promotion.expiresAt,end);
});
test('same ASIN and price with replacement coupon has distinct source identity',()=>{const p=structuredClone(raw);p.coupon.id='/promo/REPLACEMENT';assert.notEqual(amazon(p,79.99,null,now).promotion.id,amazon(raw,79.99,null,now).promotion.id);});
const candidate={id:'one',title:'Conditional extra savings',code:null,requirements:['Confirm seller.'],additionalSavingCents:135};
test('Walmart known minimum and caps survive only on a previously eligible candidate',()=>{
 const p={promoDiscount:{min:1,maxPerTxn:5,maxPerOrder:5,awardValue:5}};const r=enrich([candidate],p);
 assert.equal(r[0].additionalSavingCents,135);assert.equal(r[0].requirements.length,4);assert.equal(r[0].requirements.some(x=>/minimum quantity: 1/.test(x)),true);assert.deepEqual(enrich([],p),[]);assert.equal(r[0].code,null);
});
test('Walmart enrichment rejects malformed limits and does not infer tier amounts or 5 percent from awardValue',()=>{
 assert.deepEqual(enrich([candidate],{promoDiscount:{min:'1'}}),[]);const r=enrich([candidate],{promoDiscount:{awardValue:5}});assert.deepEqual(r,[candidate]);
});
test('pure helpers do not mutate source data or candidate requirements',()=>{
 const before=JSON.stringify(raw),c=JSON.stringify(candidate);amazon(raw,79.99,null,now);enrich([candidate],{promoDiscount:{min:1}});assert.equal(JSON.stringify(raw),before);assert.equal(JSON.stringify(candidate),c);
});

test('Walmart enrichment accepts the producer maximum composite ID without truncation',()=>{
 const id=['A'.repeat(80),'B'.repeat(80),'C'.repeat(80)].join(':');
 assert.equal(id.length,242);const rows=enrich([{...candidate,id}],{promoDiscount:{min:1}});
 assert.equal(rows.length,1);assert.equal(rows[0].id,id);
});
