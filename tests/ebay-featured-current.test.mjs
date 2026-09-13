import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';

const moduleUrl=process.env.EBAY_SALES_MODULE?pathToFileURL(process.env.EBAY_SALES_MODULE):new URL('../lib/ebay-featured-sales.mjs',import.meta.url);
const {parseEbayFeaturedSales}=await import(moduleUrl);
const fixture=fs.readFileSync(new URL('./fixtures/ebay-featured-current.html',import.meta.url),'utf8');

test('actual19:22UTC fixture accepts only69 exact discounted listings with unique identities',()=>{
  const out=parseEbayFeaturedSales(fixture);
  assert.deepEqual([out.observed,out.uniqueObserved,out.deals.length,out.conflicted],[103,101,69,1]);
  assert.equal(new Set(out.deals.map(d=>d.id)).size,69);
  assert(out.deals.every(d=>d.currency==='USD'&&Number.isFinite(d.price)&&d.originalPrice>d.price));
  assert.equal(out.snapshot,false);assert.deepEqual(out.withdraw,[]);
  assert(!out.deals.some(d=>d.id==='ebay-187629389531')); // pants have a price but no reference evidence
});

test('real discounted identity and price evidence remains exact',()=>{
  const out=parseEbayFeaturedSales(fixture),bose=out.deals.find(d=>d.id==='ebay-158069778974'),cards=out.deals.find(d=>d.id==='ebay-325691521731');
  assert.deepEqual([bose.price,bose.originalPrice,bose.condition,bose.url],[85,129,'refurbished','https://www.ebay.com/itm/158069778974']);
  assert.deepEqual([cards.price,cards.originalPrice,cards.condition],[113.99,139.99,'unknown']);
});

test('advertised availability, condition, shipping and absent times do not become verified claims',()=>{
  const out=parseEbayFeaturedSales(fixture);
  assert(out.deals.every(d=>d.availability==='unknown'&&d.endsAt===null&&d.availableAt===null&&d.coupon===null));
  assert(out.deals.every(d=>d.image===''&&!d.sourceLocation&&!d.lastChecked&&!d.productIdentity.sellerId));
  assert(out.deals.every(d=>d.note.includes('Seller, exact options and checkout stock unverified')));
  assert(!out.deals.some(d=>d.condition==='new'));
});

test('current sanitized fixture contains no scripts, media assets, tracking or credentials',()=>{
  assert(!/<(?:script|style|img|iframe|svg)\b/i.test(fixture));
  assert(!/\s(?:on\w+|nonce|src|srcset)=/i.test(fixture));
  assert(!/href="[^"]*\?/i.test(fixture));
});
