import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseEbayFeaturedSales} from '../lib/ebay-featured-sales.mjs';
import {safeEbayImage,ebayCardImages} from '../lib/ebay-images.mjs';
const current=fs.readFileSync(new URL('./fixtures/ebay-featured-with-images.html',import.meta.url),'utf8');
const archived=fs.readFileSync(new URL('./fixtures/ebay-featured-archived-photos.html',import.meta.url),'utf8');

test('current follow-up fixture preserves22 direct product photos among69 discounts',()=>{
  const out=parseEbayFeaturedSales(current);
  assert.equal(out.deals.length,69);assert.equal(out.deals.filter(row=>row.image).length,22);
  const bose=out.deals.find(row=>row.id==='ebay-158069778974');
  assert.equal(bose.image,'https://i.ebayimg.com/images/g/i1IAAOSwzGNiar0-/s-l400.jpg');
  assert(out.deals.every(row=>!row.image||row.image.startsWith('https://i.ebayimg.com/images/g/')));
});

test('historical actual deferred-photo fixture keeps exact asset URLs for all65 discounted listings',()=>{
  const out=parseEbayFeaturedSales(archived);
  assert.equal(out.deals.length,65);assert.equal(out.deals.filter(row=>row.image).length,65);
  const images=ebayCardImages(archived);
  assert.deepEqual(images.get('266692431952'),['https://i.ebayimg.com/images/g/56cAAOSwSRJl3Pmy/s-l300.jpg']);
});

test('deferred image takes precedence over1x2 placeholder and remains scoped to exact card ID',()=>{
  const a='https://i.ebayimg.com/images/g/ExactA/s-l400.jpg',b='https://i.ebayimg.com/images/g/ExactB/s-l300.jpg';
  const dom=`<div class="dne-itemtile" data-listing-id="123456789012"><div class="dne-itemtile-imagewrapper"><img src="https://ir.ebaystatic.com/pictures/aw/pics/s_1x2.gif" data-config-src="${a}"></div></div><div class="dne-itemtile" data-listing-id="987654321098"><div class="dne-itemtile-imagewrapper"><img src="${b}"></div></div>`;
  const images=ebayCardImages(dom);assert.deepEqual(images.get('123456789012'),[a]);assert.deepEqual(images.get('987654321098'),[b]);
});

test('unsafe, tracking and placeholder assets are not product photos',()=>{
  for(const value of ['http://i.ebayimg.com/images/g/A/s-l300.jpg','https://i.ebayimg.com.evil.test/images/g/A/s-l300.jpg','https://name@i.ebayimg.com/images/g/A/s-l300.jpg','https://i.ebayimg.com:444/images/g/A/s-l300.jpg','https://i.ebayimg.com/images/g/A/s-l300.jpg?token=x','https://ir.ebaystatic.com/pictures/aw/pics/s_1x2.gif','data:image/png;base64,a'])assert.equal(safeEbayImage(value),null);
  assert.equal(safeEbayImage('https://i.ebayimg.com/images/g/ToIAAeSw~7pqkAU2/s-l300.jpg'),'https://i.ebayimg.com/images/g/ToIAAeSw~7pqkAU2/s-l300.jpg');
});

test('photo-bearing fixture keeps image URLs but excludes executable/tracking attributes',()=>{
  assert.match(archived,/data-config-src="https:\/\/i\.ebayimg\.com/);
  assert(!/<(?:script|style|iframe|svg)\b/i.test(archived));
  assert(!/\s(?:on\w+|nonce|data-click)=/i.test(archived));
});
