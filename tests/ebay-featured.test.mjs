import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';

const moduleUrl = process.env.EBAY_PARSER_MODULE ? pathToFileURL(process.env.EBAY_PARSER_MODULE) : new URL('../lib/ebay-featured.mjs', import.meta.url);
const {parseEbayFeatured, ebayItemUrl, ambiguousEbayOptions} = await import(moduleUrl);
const fixtureUrl = process.env.EBAY_FIXTURE ? pathToFileURL(process.env.EBAY_FIXTURE) : new URL('./fixtures/ebay-featured.html', import.meta.url);
const fixture = fs.readFileSync(fixtureUrl, 'utf8');
const card = ({id='123456789012', title='Portable speaker', price='$85.00', reference='$129.00', currency='USD', href, shipping='', badge='', availability='https://schema.org/InStock', extra='', offerExtra='', priceAttr=''}={}) => `<div class="dne-itemtile" data-listing-id="${id}"><a itemprop="url" href="${href ?? `https://www.ebay.com/itm/${id}`}"><span itemprop="name">${title}</span></a><div itemprop="offers"><meta itemprop="priceCurrency" content="${currency}"><span itemprop="price" ${priceAttr}>${price}</span>${offerExtra}<span itemprop="availability" content="${availability}"></span></div>${reference===null?'':`<div class="dne-itemtile-original-price"><span class="itemtile-price-strikethrough">${reference}</span></div>`}<span class="dne-itemtile-delivery">${shipping}</span>${badge?`<span class="dne-itemcard-badge-text">${badge}</span>`:''}${extra}</div>`;
const control = card({id:'987654321098'});
function absent(html, id='ebay-123456789012') {const out=parseEbayFeatured(control+html);assert(!out.deals.some(d=>d.id===id));assert.deepEqual(out.withdraw,[]);assert.equal(out.snapshot,false);}

test('sanitized real featured response: 103 cards, 101 identities, 88 accepted; missing shipping duplicate suppressed', () => {
  const out=parseEbayFeatured(fixture);
  assert.deepEqual([out.observed,out.uniqueObserved,out.deals.length,out.skipped,out.conflicted],[103,101,88,13,1]);
  assert.equal(out.deals.filter(d=>d.originalPrice!==null).length,65);
  assert.equal(out.deals.filter(d=>d.condition==='unknown').length,42);
  assert(out.deals.every(d=>d.availability==='unknown'&&d.image===''&&d.coupon===null&&d.endsAt===null));
  assert(!out.deals.some(d=>d.id==='ebay-168676432998'));
  const bose=out.deals.find(d=>d.id==='ebay-158069778974');
  assert.deepEqual([bose.price,bose.originalPrice,bose.condition],[85,129,'refurbished']);
  assert.match(bose.note,/Free shipping advertised/);
  const airpods=out.deals.find(d=>d.id==='ebay-389373091712');
  assert.match(airpods.note,/Shipping not stated/);
  assert.equal(new Set(out.deals.map(d=>d.id)).size,88);
});

test('exact safe item identity and canonical tracking-free URL', () => {
  assert.equal(ebayItemUrl('https://www.ebay.com/itm/123456789012?tracking=x#thing','123456789012'),'https://www.ebay.com/itm/123456789012');
  for(const href of ['http://www.ebay.com/itm/123456789012','https://ebay.com/itm/123456789012','https://www.ebay.com.evil.test/itm/123456789012','https://name@www.ebay.com/itm/123456789012','https://www.ebay.com:444/itm/123456789012','https://www.ebay.com/itm/999456789012','https://www.ebay.com/itm/123456789012/','javascript:alert(1)','https://www.ebay.com\\@evil.test/itm/123456789012']) absent(card({href}));
  for(const id of ['0','1e12','123456789012x','[123456789012]','123456789012.0']) absent(card({id}),`ebay-${id}`);
});

test('USD exact cents required; ranges, scalar coercion and trailing conditional price text suppressed', () => {
  for(const price of ['$85.00 - $120.00','$85.00 to $120.00','$85.001','$1,00.00','85.00','Free','-$85.00','$0.00','$1e2.00','$1000000.00','From $85.00','$85.00 with code SAVE']) absent(card({price}));
  absent(card({currency:'CAD'}));
  absent(card({offerExtra:' - $120.00'}));
  absent(card({priceAttr:'content="70"'}));
  absent(card({offerExtra:'<span itemprop="price">$85.00</span>'}));
  const out=parseEbayFeatured(card({price:'$1,200.99',reference:'$1,500.00'}));
  assert.equal(out.deals[0].price,1200.99);
});

test('references remain optional and are never reverse-calculated from percentage copy', () => {
  const out=parseEbayFeatured(card({reference:null,extra:'<span>50% off</span>'}));
  assert.equal(out.deals[0].originalPrice,null);
  for(const reference of ['$80.00','$85.00','$129.00 - $150.00','129','50% off','']) absent(card({reference}));
});

test('explicit selectable storage/color/size and range ambiguity rejected; fixed specs retained', () => {
  for(const title of ['Nintendo Switch Lite CHOOSE YOUR COLOR','Phone All Colors','Laptop up to 32GB RAM','Phone 128GB 256GB Unlocked','Phone 128GB / 256GB','Phone - Black - White - Pink','Case for Pro Max / Pro / Air','Cologne 3.3 / 3.4 oz','Choose model or size']) {assert(ambiguousEbayOptions(title));absent(card({title}));}
  for(const title of ['Laptop 16GB RAM 512GB SSD','Speaker up to 20 hours playback','Phone 128GB Blue','Red and black insulated bottle']) assert(!ambiguousEbayOptions(title));
});

test('coupon-conditioned price never counted and no savings/coupon invented', () => {
  for(const extra of ['With coupon SAVE','Use code SAVE for this price','After rebate price','Apply code SAVE']) absent(card({extra}));
  const d=parseEbayFeatured(card({extra:'<span>Save $44</span>'})).deals[0];assert.equal(d.coupon,null);assert.equal(d.originalPrice,129);
});

test('condition only from supported badge; ad stock never checkout stock', () => {
  let d=parseEbayFeatured(card({title:'Brand New Factory Sealed Speaker'})).deals[0];assert.equal(d.condition,'unknown');assert.equal(d.availability,'unknown');
  d=parseEbayFeatured(card({badge:'eBay Refurbished'})).deals[0];assert.equal(d.condition,'refurbished');assert.match(d.note,/grade not supplied/);
  absent(card({badge:'Something new'}));
  absent(card({extra:'<meta itemprop="itemCondition" content="https://schema.org/UsedCondition">'}));
  absent(card({extra:'<span itemprop="seller">Different Seller</span>'}));
  for(const availability of ['https://schema.org/OutOfStock','https://schema.org/PreOrder','']) absent(card({availability}));
});

test('only exact shipping statement retained; no free delivery default or checkout sum', () => {
  const d=parseEbayFeatured(card()).deals[0];assert.match(d.note,/Shipping not stated/);assert.equal(d.price,85);assert(!('shippingPrice' in d));
  absent(card({shipping:'Free shipping with $100 purchase'}));
  absent(card({shipping:'$10.00 shipping'}));
});

test('duplicate observations are deduplicated only when consumed evidence agrees', () => {
  assert.equal(parseEbayFeatured(card()+card()).deals.length,1);
  for(const patch of [{price:'$75.00'},{reference:'$150.00'},{title:'Different speaker'},{badge:'eBay Refurbished'},{shipping:'Free shipping'},{availability:'https://schema.org/OutOfStock'},{price:'$85.00 - $100.00'}]) absent(card()+card(patch));
  assert.equal(parseEbayFeatured(card()+card({href:'https://www.ebay.com/itm/123456789012?campaign=abc'})).deals.length,1);
});

test('absent or wholly unusable page fails; valid partial featured set never ends missing listings', () => {
  for(const html of ['<h1>Access denied</h1>','<div class="dne-itemtile">No deals</div>',card({price:'Ask seller'})]) assert.throws(()=>parseEbayFeatured(html));
  const out=parseEbayFeatured(card()+card({id:'223456789012',price:'invalid'}));
  assert.equal(out.deals.length,1);assert.equal(out.skipped,1);assert.equal(out.snapshot,false);assert.deepEqual(out.withdraw,[]);
});

test('fixture has no executable scripts, tracking parameters, session values or product photos', () => {
  assert(!/<script\b|\bon\w+=|data-click=|_trkparms=|<img\b|ebayPartnerKey|access_token/i.test(fixture));
});
