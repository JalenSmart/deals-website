import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

// Copy this file and fixtures/ into tests/. The override supports an external audit copy.
const site=process.env.PRICE_DEALS_SITE?pathToFileURL(path.resolve(process.env.PRICE_DEALS_SITE)+path.sep):new URL('../',import.meta.url);
const load=name=>import(new URL('lib/'+name,site));
const {amazonCouponEvidence,enrichWalmartCandidateRequirements}=await load('source-coupon-evidence.ts');
const {parseAmazonGridPage}=await load('amazon-grid.js');
const {parseAmazon}=await load('amazon-public.ts');
const {walmartCandidate}=await load('walmart-discovery.js');
const {parseWalmart}=await load('retail-parsers.js');
const {normalize,classify}=await load('retailer-core.ts');
const {projectCouponCandidates,pageCouponCatalog}=await load('coupon-catalog.ts');
const {bestCouponPlan}=await load('coupons.ts');
const fixture=JSON.parse(readFileSync(new URL('./fixtures/source-coupon-evidence.json',import.meta.url),'utf8'));
const amazonHtml=products=>'<script>x.mountWidget("offline-coupon-fields",'+JSON.stringify({site:'amazon.com',currencyIsoCode:'USD',productSearchResponse:{products}})+')</script>';
const walmartHtml=products=>'<script id="__NEXT_DATA__">'+JSON.stringify({props:{pageProps:{initialData:{searchResult:{itemStacks:[{items:products.map(p=>({__typename:'Product',...p}))}]}}}}})+'</script>';
const money=p=>Number(p.priceInfo.linePrice.replace('$',''));
const normalizeProduct=p=>normalize({...p,category:classify(p.title)});
const project=(deals,at=Date.now())=>projectCouponCandidates(deals,{now:at,storageExpiresAt:new Map(deals.map(d=>[d.id,at+60000]))});
const now=Date.parse('2026-09-13T01:00:00Z');

test('archived coupon-field fixture is explicitly non-current and contains only bounded evidence',()=>{
 assert.equal(fixture.notFresh,true);assert.equal(fixture.amazon.length,21);assert.equal(fixture.walmart.length,6);
 assert.ok(fixture.amazon.every(r=>r.product.asin&&r.product.title&&r.product.link&&r.product.coupon));
 assert.ok(fixture.walmart.every(r=>r.product.usItemId&&r.product.canonicalUrl));
});

test('all 21 distinct archived Amazon coupon observations retain 20 source totals and one percentage',()=>{
 let quoted=0,percent=0;
 // Some ASINs appeared more than once in the archive; test observations separately.
 for(const {product:p}of fixture.amazon){
  const row=parseAmazonGridPage(amazonHtml([p])).deals[0];assert.ok(row,p.asin);
  assert.equal(row.price,Number(p.price.priceToPay.price));assert.equal(row.sourcePromotionId,p.coupon.id);
  assert.equal(row.couponPromotion.code,null);assert.deepEqual(row.couponPromotion.stackWith,[]);
  if(p.coupon.label.fragments){quoted++;assert.equal(row.conditionalPrice,Number(p.coupon.label.fragments[1].money.amount));assert.equal(Math.round((row.price-row.couponPromotion.value)*100),Math.round(row.conditionalPrice*100));}
  else{percent++;assert.equal(row.conditionalPrice,null);assert.equal(row.couponPromotion.type,'percent');assert.equal(row.couponPromotion.value,10);}
 }
 assert.equal(quoted,20);assert.equal(percent,1);
});

test('actual Amazon public adapter and coupon catalog keep the percentage conditional and exact-product scoped',()=>{
 const p=fixture.amazon.find(r=>r.product.coupon.label.text).product;
 const [deal]=parseAmazon(amazonHtml([p]));assert.ok(deal);const before=deal.price;
 assert.equal(deal.promotions[0].id,'amazon-B095T14D4S-A1URAQV1ZX8M6E');
 const plan=bestCouponPlan(deal);assert.ok(plan);assert.equal(plan.price,Math.round(before*100*.9)/100);
 assert.equal(deal.price,before);assert.match(plan.requirements.join(' '),/conditional/);
 const [candidate]=project([deal]);assert.ok(candidate);
 assert.equal(candidate.scope,'deal');assert.equal(candidate.evidence,'needs-verification');assert.equal(candidate.code,null);
 assert.equal(candidate.dealId,deal.id);assert.equal(candidate.price,before);assert.equal(candidate.offerType,'percent');assert.equal(candidate.value,10);
});

test('unsupported future reward cannot turn a reference markdown into an immediate coupon',()=>{
 const p=structuredClone(fixture.amazon[0].product);p.coupon.messaging.text=' with coupon and cashback';
 p.price.basisPrice={price:'999.00',label:'List Price'};
 const [deal]=parseAmazon(amazonHtml([p]));assert.ok(deal);assert.equal(deal.price,Number(p.price.priceToPay.price));
 assert.equal(deal.coupon,null);assert.equal(bestCouponPlan(deal),null);assert.deepEqual(project([deal]),[]);
});

test('expired source deal cannot retain its clipped coupon',()=>{
 const p=structuredClone(fixture.amazon[0].product);
 p.dealBadge={messaging:{content:{fragments:[{countdownTimer:{targetTime:'2020-01-01T00:00:00Z'}}]}}};
 const batch=parseAmazonGridPage(amazonHtml([p]));assert.deepEqual(batch.deals,[]);assert.deepEqual(batch.withdraw,['amazon-'+p.asin]);
 assert.deepEqual(parseAmazon(amazonHtml([p])),[]);
});

test('six archived Walmart products retain four scoped offers and reject two alternate-variant promotions',()=>{
 let accepted=0;
 for(const {product:p}of fixture.walmart){
  const candidates=walmartCandidate(p,money(p));
  if(p.promoDiscount.discountEligibleVariantPresent===true){assert.deepEqual(candidates,[]);continue;}
  assert.equal(candidates.length,1);accepted++;
  const c=candidates[0];assert.equal(c.additionalSavingCents,Math.round(p.promoDiscount.discount*100));assert.equal(c.code,null);
  assert.equal(c.id,[p.promoDiscount.promotionId,p.promoDiscount.promoOffer,p.offerId].join(':'));
  assert.ok(c.requirements.some(x=>x.includes('minimum quantity: '+p.promoDiscount.min)));
  assert.ok(c.requirements.some(x=>x.includes('maximum per transaction: '+p.promoDiscount.maxPerTxn)));
  assert.ok(c.requirements.some(x=>x.includes('maximum per order: '+p.promoDiscount.maxPerOrder)));
 }
 assert.equal(accepted,4);
});

test('Walmart parser-to-catalog preserves seller, offer, advertised price and quantity requirements',()=>{
 const products=fixture.walmart.map(r=>r.product);
 const batch=parseWalmart(walmartHtml(products));assert.equal(batch.products.length,6);
 const deals=batch.products.map(normalizeProduct),rows=project(deals);assert.equal(rows.length,4);
 for(const row of rows){const p=products.find(p=>'walmart-'+p.usItemId===row.dealId);assert.ok(p);
  assert.equal(row.price,money(p));assert.equal(row.productIdentity.sellerId,p.sellerId);assert.equal(row.productIdentity.offerId,p.offerId);
  assert.equal(row.additionalSavingCents,Math.round(p.promoDiscount.discount*100));assert.equal(row.evidence,'needs-verification');assert.equal(row.scope,'deal');assert.equal(row.code,null);
  assert.match(row.requirements.join(' '),/maximum per order/);assert.equal(bestCouponPlan(deals.find(d=>d.id===row.dealId)),null);
 }
});

test('maximum valid 242-character Walmart composite ID survives helper, catalog projection and pagination',()=>{
 const p=structuredClone(fixture.walmart.find(r=>r.product.promoDiscount.discountEligibleVariantPresent!==true).product);
 p.promoDiscount.promotionId='A'.repeat(80);p.promoDiscount.promoOffer='B'.repeat(80);p.offerId='C'.repeat(80);
 const [candidate]=walmartCandidate(p,money(p));assert.ok(candidate);assert.equal(candidate.id.length,242);
 const [product]=parseWalmart(walmartHtml([p])).products;assert.ok(product);
 const [row]=project([normalizeProduct(product)]);assert.ok(row);assert.equal(row.candidateId,candidate.id);
 const page=pageCouponCatalog([row],{now:Date.now()});assert.equal(page.total,1);assert.equal(page.rows[0].candidateId,candidate.id);
});

test('candidate limit expansion does not expand listing IDs or silently truncate candidate IDs',()=>{
 const c={id:'x'.repeat(301),title:'Conditional offer',code:null,requirements:[]};
 assert.deepEqual(enrichWalmartCandidateRequirements([c],{promoDiscount:{min:1}}),[]);
 const p=fixture.walmart.find(r=>r.product.promoDiscount.discountEligibleVariantPresent!==true).product;
 const [product]=parseWalmart(walmartHtml([p])).products;
 assert.deepEqual(project([{...normalizeProduct(product),id:'x'.repeat(201)}]),[]);
});

test('Walmart unknown tiers retain requirements without producing a one-item dollar saving',()=>{
 const p=structuredClone(fixture.walmart.find(r=>r.product.promoDiscount.discountEligibleVariantPresent!==true).product);
 p.promoDiscount.min=2;p.promoDiscount.tiers=[{unknown:'uninterpreted source tiers'}];
 const [c]=walmartCandidate(p,money(p));assert.ok(c);assert.equal(c.additionalSavingCents,undefined);
 assert.match(c.requirements.join(' '),/minimum quantity: 2/);assert.match(c.requirements.join(' '),/tier rules need review/);
});

test('coupon source expiry and storage TTL both remove enriched catalog candidates',()=>{
 const p=fixture.amazon.find(r=>r.product.coupon.label.text).product;
 const evidence=amazonCouponEvidence(p,Number(p.price.priceToPay.price),new Date(now+5000).toISOString(),now);
 const [raw]=parseAmazon(amazonHtml([p]));
 const deal={...raw,firstSeen:new Date(now).toISOString(),lastChecked:new Date(now).toISOString(),promotions:[evidence.promotion]};
 const rows=projectCouponCandidates([deal],{now,storageExpiresAt:new Map([[deal.id,now+1000]])});assert.equal(rows.length,1);assert.equal(rows[0].validUntil,now+1000);
 assert.equal(pageCouponCatalog(rows,{now:now+1000}).total,0);
 assert.deepEqual(project([deal],now+5000),[]);
});
