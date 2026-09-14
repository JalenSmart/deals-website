import test from 'node:test';import assert from'node:assert/strict';import fs from'node:fs';import{createRequire}from'node:module';import{createHash}from'node:crypto';import{createGroceryPublicParsers,ALDI_PRICE_DROPS,lidlRegionDigest}from'../lib/grocery-public.mjs';
const require=createRequire(new URL('../package.json',import.meta.url)),{load}=require('cheerio'),{parseAldi,parseLidl,discoverLidlPages}=createGroceryPublicParsers(load);
const read=f=>fs.readFileSync(new URL(f,import.meta.url),'utf8'),now=Date.parse('2026-09-14T00:50:46Z'),sourceUrl='https://www.lidl.com/c/aw37-fresh-deals/a10102352';
const aldiHtml=read('./fixtures/grocery/aldi.html'),lidlHtml=read('./fixtures/grocery/lidl.html');
const aldiState=()=>JSON.parse(decodeURIComponent(load(aldiHtml)('#node-apollo-state').text()));
const aldiInput=state=>`<script id="node-apollo-state">${encodeURIComponent(JSON.stringify(state))}</script>`;
const lidlProducts=()=>{const $=load(lidlHtml);return $('[data-grid-data]').toArray().map(e=>JSON.parse($(e).attr('data-grid-data')));};
const lidlInput=products=>{const $=load('<main></main>');for(const p of products)$('main').append($('<div>').attr('data-grid-data',JSON.stringify(p)));return $.html();};
test('ALDI fixture exposes 10 actual markdowns with observed delivery region and item size',()=>{
 const r=parseAldi(aldiHtml,{now});assert.equal(r.deals.length,10);assert.equal(r.rejected.length,0);assert.equal(r.withdraw.length,0);
 const p=r.deals.find(d=>d.sourceEvidence.productId==='18648474');assert.equal(p.price,1.75);assert.equal(p.originalPrice,2.19);assert.equal(p.url,'https://www.aldi.us/store/aldi/products/18648474-peanut-delight-peanut-butter-18-oz');
 assert.deepEqual(p.sourceLocation,{postalCode:'28546',storeId:'24367',city:'Jacksonville',state:'NC'});assert.equal(p.sourceEvidence.serviceType,'delivery');assert.equal(p.sourceEvidence.size,'18 oz');assert.equal(p.endsAt,null);assert.equal(p.availability,'unknown');assert.equal(p.priceContext,'source-location');assert.equal(p.productIdentity,undefined);assert.match(p.note,/exclude any applicable delivery or service fees/);
});
test('ALDI parser does not retain or return ambient session/guest data',()=>{assert.doesNotMatch(aldiHtml,/CreateImplicitGuest|authToken|currentUser/);const s=aldiState();s.CreateImplicitGuestUser={secret:'DO-NOT-RETURN'};assert.doesNotMatch(JSON.stringify(parseAldi(aldiInput(s),{now})),/DO-NOT-RETURN|CreateImplicitGuest/);});
test('ALDI wrong price-region context never attaches another local price',()=>{const s=aldiState();const first=Object.keys(s.ItemPricesQuery)[0],ctx=JSON.parse(first);s.ItemPricesQuery[JSON.stringify({...ctx,postalCode:'10001'})]=s.ItemPricesQuery[first];delete s.ItemPricesQuery[first];const r=parseAldi(aldiInput(s),{now});assert.equal(r.deals.length,9);assert.ok(r.rejected.some(r=>r.reason==='price-context'));assert.equal(r.withdraw.length,0);});
test('ALDI equal regular/current price, unavailable product and future product are withdrawn',()=>{for(const variant of ['equal','unavailable','future']){const s=aldiState(),q=Object.values(s.Items)[0],p=q.items[0];if(variant==='unavailable')p.availability.available=false;else if(variant==='future')p.availability.isUpcomingProduct=true;else for(const v of Object.values(s.ItemPricesQuery))for(const price of v.itemPrices||[])if(price.itemId===p.id)price.viewSection.itemCard.plainFullPriceString=price.viewSection.itemCard.priceString;const r=parseAldi(aldiInput(s),{now});assert.equal(r.deals.length,9,variant);assert.equal(r.withdraw.length,1,variant);}});
test('ALDI clippable/loyalty and variable-weight or minimum-quantity prices never become unconditional deals',()=>{for(const variant of ['coupon','loyalty','weight','minimum']){const s=aldiState(),p=Object.values(s.Items)[0].items[0];if(variant==='weight')p.quantityAttributes.quantityType='weight';else if(variant==='minimum')p.quantityAttributes.min=3;else for(const v of Object.values(s.ItemPricesQuery))for(const price of v.itemPrices||[])if(price.itemId===p.id){if(variant==='coupon')price.viewSection.itemPromotions=[{title:'Apply coupon'}];else price.viewSection.itemCard.loyaltyPriceStringFormatted={};}assert.equal(parseAldi(aldiInput(s),{now}).deals.length,9,variant);}});
test('ALDI product URL cannot escape retailer or be bound to another product',()=>{for(const canonical of ['https://evil.example/1','https://www.aldi.us:444/store/aldi/products/73476360-x','https://www.aldi.us/store/aldi/products/123-wrong']){const s=aldiState();Object.values(s.Items)[0].items[0].productCanonicalUrl.canonicalUrl=canonical;assert.equal(parseAldi(aldiInput(s),{now}).deals.length,9);}});
test('Lidl fixture retains exact regional and member prices; does not mistake pounds for packs',()=>{
 const r=parseLidl(lidlHtml,{now,sourceUrl});assert.equal(r.deals.length,11);assert.equal(new Set(r.deals.map(d=>d.sourceEvidence.productId)).size,8);
 const grapes=r.deals.find(d=>d.sourceEvidence.productId==='11241929');assert.equal(grapes.price,1.25);assert.equal(grapes.originalPrice,1.85);assert.equal(grapes.sourceEvidence.membershipRequired,true);assert.equal(grapes.membershipRequired,true);assert.match(grapes.title,/per lb/);assert.match(grapes.coupon,/membership required/);assert.equal(grapes.endsAt,'2026-09-16T03:59:59.000Z');assert.equal(grapes.sourceLocation,undefined);assert.ok(grapes.sourceEvidence.regionIds.length>100);assert.equal(grapes.availability,'unknown');assert.equal(grapes.sourceEvidence.priceIsPerWeight,true);
 assert.ok(r.deals.some(d=>!d.sourceEvidence.membershipRequired));assert.ok(r.deals.every(d=>d.priceContext==='source-location'&&d.sourceEvidence.sourceUrl===sourceUrl));
});
test('Lidl future and expired prices are not refreshed into live cards',()=>{const previous=parseLidl(lidlHtml,{now,sourceUrl}).deals.find(d=>d.sourceEvidence.productId==='11241929');for(const type of ['future','expired']){const products=lidlProducts(),p=products.find(p=>p.productId===11241929);for(const g of Object.values(p.regionsPrices)){const v=g.currentLidlPlusPrice.price;if(type==='future')v.startDate='2026-09-20T00:00:00Z';else v.endDateExclusive='2026-09-10T00:00:00Z';}const r=parseLidl(lidlInput(products),{now,sourceUrl});assert.ok(!r.deals.some(d=>d.sourceEvidence.productId==='11241929'));assert.ok(!r.withdraw.includes(previous.id));}});
test('Lidl unsupported currency, ambiguous range and unknown region maps fail closed',()=>{for(const type of ['currency','range','regions']){const products=lidlProducts(),p=products.find(p=>p.productId===11241929);if(type==='regions')p.regionsV2={};else for(const g of Object.values(p.regionsPrices)){if(type==='currency')g.currentLidlPlusPrice.price.currencyCode='EUR';else g.currentLidlPlusPrice.price.discount.showUpTo=true;}assert.ok(!parseLidl(lidlInput(products),{now,sourceUrl}).deals.some(d=>d.sourceEvidence.productId==='11241929'),type);}});
test('Lidl discount may not fabricate a reference price',()=>{const products=lidlProducts(),p=products.find(p=>p.productId===11241929);for(const g of Object.values(p.regionsPrices)){delete g.currentLidlPlusPrice.price.oldPrice;delete g.currentLidlPlusPrice.price.discount.deletedPrice;}assert.ok(!parseLidl(lidlInput(products),{now,sourceUrl}).deals.some(d=>d.sourceEvidence.productId==='11241929'));});
test('Lidl bad product URL cannot create a link offsite',()=>{const products=lidlProducts(),p=products.find(p=>p.productId===11241929);p.canonicalUrl='https://evil.example/p11241929';assert.ok(!parseLidl(lidlInput(products),{now,sourceUrl}).deals.some(d=>d.sourceEvidence.productId==='11241929'));});
test('Lidl discovery follows only advertised weekly deal category hrefs',()=>{const urls=discoverLidlPages(read('./fixtures/grocery/discovery.html'));assert.ok(urls.includes(sourceUrl));assert.ok(urls.every(u=>u.startsWith('https://www.lidl.com/c/aw')));assert.deepEqual(discoverLidlPages('<a href="https://evil.example/c/aw37-fresh-deals/a10102352">Deals</a>'),[]);});
test('both parsers bound bad input instead of returning a misleading successful zero',()=>{assert.throws(()=>parseAldi('<html></html>',{now}));assert.throws(()=>parseLidl('<html></html>',{now,sourceUrl}));assert.throws(()=>parseAldi(aldiHtml,{now,sourceUrl:'https://evil.example'}));assert.throws(()=>parseLidl(lidlHtml,{now,sourceUrl:'https://www.lidl.com:444/c/aw37-fresh-deals/a10102352'}));});
test('region digest matches standard SHA-256, sorts and deduplicates bounded numeric region identities',()=>{
 for(const input of [['1001'],['8001','1003','1001','1003'],Array.from({length:1000},(_,i)=>String(1000+i))])assert.equal(lidlRegionDigest(input),createHash('sha256').update([...new Set(input)].sort().join(',')).digest('hex'));
 for(const input of [[],['a'],['1001,1002'],[''],[1001],['10000000000000'],Array(1001).fill('1001')])assert.throws(()=>lidlRegionDigest(input));
});
test('reordered Lidl products, group numbers and region properties preserve priced and withdrawal identities',()=>{
 const before=parseLidl(lidlHtml,{now,sourceUrl});const products=lidlProducts().reverse();
 for(const p of products){const keys=Object.keys(p.regionsPrices||{}),map=new Map(keys.map((key,i)=>[key,String(900+keys.length-i)]));p.regionsPrices=Object.fromEntries(Object.entries(p.regionsPrices||{}).reverse().map(([key,value])=>[map.get(key),value]));p.regionsV2=Object.fromEntries(Object.entries(p.regionsV2||{}).reverse().map(([id,value])=>[id,{...value,regionPriceId:map.get(String(value.regionPriceId))}]));}
 const after=parseLidl(lidlInput(products),{now,sourceUrl});
 assert.deepEqual(after.deals.map(d=>d.id).sort(),before.deals.map(d=>d.id).sort());assert.deepEqual(after.withdraw.sort(),before.withdraw.sort());
 for(const row of after.deals){assert.ok(row.id.length<=128);assert.match(row.id,/^lidl-\d+-[a-f0-9]{64}-(?:regular|lidl-plus)$/);const old=before.deals.find(d=>d.id===row.id);assert.equal(row.price,old.price);assert.equal(row.originalPrice,old.originalPrice);}
});
test('changed actual Lidl region coverage changes identity even with the same ordinal group',()=>{
 const before=parseLidl(lidlHtml,{now,sourceUrl}).deals.find(d=>d.sourceEvidence.productId==='11241929');const products=lidlProducts();delete products.find(p=>p.productId===11241929).regionsV2['1001'];const after=parseLidl(lidlInput(products),{now,sourceUrl}).deals.find(d=>d.sourceEvidence.productId==='11241929');assert.notEqual(after.id,before.id);
});
test('Lidl discovery changes with actual href inventory, without pinning a week or inventing a new endpoint',()=>{
 const current='https://www.lidl.com/c/aw38-fresh-deals/a10102921',next='https://www.lidl.com/c/aw39-lidl-plus-deals/a10109999';
 const html=`<a href="${current}">Current Week</a><a href="${next}">Coming Up</a><a href="/c/aw38-fresh-deals/a10102921">Duplicate</a>`;
 assert.deepEqual(discoverLidlPages(html),[current,next]);assert.ok(!discoverLidlPages(html).includes(sourceUrl));
});
test('future-only Lidl price arrays cannot create a current member deal',()=>{
 const products=lidlProducts(),p=products.find(p=>p.productId===11241929);for(const group of Object.values(p.regionsPrices)){group.futureLidlPlusPrices=[{price:group.currentLidlPlusPrice,startDate:'2026-09-20T00:00:00Z'}];delete group.currentLidlPlusPrice;}
 assert.ok(!parseLidl(lidlInput(products),{now,sourceUrl}).deals.some(d=>d.sourceEvidence.productId==='11241929'));
});
test('next-week or missing member tier does not withdraw the current campaign for the same product and area',()=>{
 const current=parseLidl(lidlHtml,{now,sourceUrl}).deals.find(d=>d.sourceEvidence.productId==='11241929');
 for(const mode of ['future','missing','expired']){const p=lidlProducts().find(p=>p.productId===11241929);for(const g of Object.values(p.regionsPrices)){if(mode==='missing')delete g.currentLidlPlusPrice;else if(mode==='future'){g.currentLidlPlusPrice.price.startDate='2026-09-16T04:00:00Z';g.currentLidlPlusPrice.price.endDateExclusive='2026-09-23T04:00:00Z';}else{g.currentLidlPlusPrice.price.startDate='2026-09-01T04:00:00Z';g.currentLidlPlusPrice.price.endDateExclusive='2026-09-08T04:00:00Z';}}
  const next=parseLidl(lidlInput([p]),{now,sourceUrl:'https://www.lidl.com/c/aw38-fresh-deals/a10102921'});assert.ok(!next.deals.some(d=>d.id===current.id),mode);assert.ok(!next.withdraw.includes(current.id),mode);
 }
});
test('an active Lidl tier losing its markdown withdraws only the same region and price basis',()=>{
 const current=parseLidl(lidlHtml,{now,sourceUrl}).deals.find(d=>d.sourceEvidence.productId==='11241929'),p=lidlProducts().find(p=>p.productId===11241929);
 for(const g of Object.values(p.regionsPrices)){const price=g.currentLidlPlusPrice.price;price.oldPrice=price.price;price.discount.deletedPrice=price.price;}
 const r=parseLidl(lidlInput([p]),{now,sourceUrl});assert.ok(r.withdraw.includes(current.id));assert.equal(r.deals.length,0);
});
test('ALDI size or quantity basis changes cannot enter the same price history identity',()=>{
 const before=parseAldi(aldiHtml,{now}).deals[0];
 for(const change of ['size','unit','increment']){const state=aldiState(),item=Object.values(state.Items)[0].items[0];if(change==='size')item.size='24 oz';else if(change==='increment')item.quantityAttributes.increment=2;else for(const q of Object.values(state.ItemPricesQuery))for(const p of q.itemPrices||[])if(p.itemId===item.id)p.viewSection.itemCard.pricingUnitString='24 oz';
  const after=parseAldi(aldiInput(state),{now}).deals.find(d=>d.sourceEvidence.productId===before.sourceEvidence.productId);assert.notEqual(after.id,before.id,change);assert.ok(after.id.length<=128);assert.equal(after.id.split('-').at(-1),createHash('sha256').update(JSON.stringify(after.sourceEvidence.priceBasis)).digest('hex'));
 }
});
test('ALDI unchanged basis preserves ID across price changes and cosmetic unit capitalization',()=>{
 const before=parseAldi(aldiHtml,{now}).deals[0],state=aldiState(),item=Object.values(state.Items)[0].items[0];item.size='  12.8 OZ ';item.price.viewSection.itemCard.priceString='$1.25';for(const q of Object.values(state.ItemPricesQuery))for(const p of q.itemPrices||[])if(p.itemId===item.id)p.viewSection.itemCard.priceString='$1.25';const after=parseAldi(aldiInput(state),{now}).deals.find(d=>d.sourceEvidence.productId===before.sourceEvidence.productId);assert.equal(after.id,before.id);
});
test('Lidl price amount changes retain identity while weight basis or package changes create a separate history',()=>{
 const before=parseLidl(lidlHtml,{now,sourceUrl}).deals.find(d=>d.sourceEvidence.productId==='11241929');
 for(const change of ['price','weight','pack']){const p=lidlProducts().find(p=>p.productId===11241929);for(const g of Object.values(p.regionsPrices)){const price=g.currentLidlPlusPrice.price;if(change==='price'){price.price=1.15;price.basePrice.text='$ 1.15 per lb.';}else if(change==='weight')price.basePrice.text='$ 1.25 per kg.';else price.packaging={text:'3 lb.'};}
  const after=parseLidl(lidlInput([p]),{now,sourceUrl}).deals[0];if(change==='price')assert.equal(after.id,before.id);else assert.notEqual(after.id,before.id);assert.ok(after.id.length<=128);
 }
});
test('ALDI price joins require the same source zone and explicit query item membership',()=>{
 for(const kind of ['zone','ids']){const s=aldiState(),key=Object.keys(s.ItemPricesQuery)[0],context=JSON.parse(key),replacement={...context,...(kind==='zone'?{zoneId:'9999'}:{ids:['items_24367-00000']})};s.ItemPricesQuery[JSON.stringify(replacement)]=s.ItemPricesQuery[key];delete s.ItemPricesQuery[key];const r=parseAldi(aldiInput(s),{now});assert.equal(r.deals.length,9,kind);assert.ok(r.rejected.some(v=>v.reason==='price-context'));}
});
test('grocery prices expose their package or per-weight basis beside the price',()=>{
 const aldi=parseAldi(aldiHtml,{now}).deals,lidl=parseLidl(lidlHtml,{now,sourceUrl}).deals;
 assert.equal(aldi.find(d=>d.sourceEvidence.productId==='18648474').priceUnit,'18 oz package');
 assert.equal(lidl.find(d=>d.sourceEvidence.productId==='11241929').priceUnit,'per lb');
 assert.ok([...aldi,...lidl].every(d=>typeof d.priceUnit==='string'&&d.priceUnit.length>0&&d.priceUnit.length<=160));
});
