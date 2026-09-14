import fs from 'node:fs';import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const require=createRequire(new URL('../package.json',import.meta.url)),{load}=require('cheerio');
const {createGroceryPublicParsers}=await import('../lib/grocery-public.mjs'),{parseAldi,parseLidl}=createGroceryPublicParsers(load);
const root=new URL('./fixtures/grocery/',import.meta.url),now=Date.parse('2026-09-14T00:50:46Z'),sourceUrl='https://www.lidl.com/c/aw37-fresh-deals/a10102352';
const aldi=()=>JSON.parse(decodeURIComponent(load(fs.readFileSync(new URL('aldi.html',root),'utf8'))('#node-apollo-state').text()));
const aldiHtml=state=>'<script id="node-apollo-state">'+encodeURIComponent(JSON.stringify(state))+'</script>';
const lidl=()=>{const $=load(fs.readFileSync(new URL('lidl.html',root),'utf8'));return $('[data-grid-data]').toArray().map(e=>JSON.parse($(e).attr('data-grid-data')));};
const lidlHtml=products=>{const $=load('<main></main>');for(const p of products)$('main').append($('<div>').attr('data-grid-data',JSON.stringify(p)));return $.html();};

test('ALDI equal numeric prices with conflicting coupon/loyalty terms cannot win by input order',()=>{
 for(const reversed of [false,true])for(const kind of ['coupon','loyalty']){
  const state=aldi(),product=Object.values(state.Items)[0].items[0],record=Object.values(state.ItemPricesQuery).find(v=>v.itemPrices?.some(p=>p.itemId===product.id));
  const original=record.itemPrices.find(p=>p.itemId===product.id),conditional=structuredClone(original);
  if(kind==='coupon')conditional.viewSection.itemPromotions=[{title:'Clip the coupon first'}];else conditional.viewSection.itemCard.loyaltyPriceStringFormatted='Member price';
  record.itemPrices=reversed?[conditional,original]:[original,conditional];const result=parseAldi(aldiHtml(state),{now});assert.equal(result.deals.length,9,kind+' '+reversed);assert.equal(result.withdraw.length,1);
 }
});

test('ALDI conflicting unavailable duplicate cannot preserve or resurrect its accepted twin',()=>{
 for(const reversed of [false,true]){
  const state=aldi(),items=Object.values(state.Items)[0].items,original=items[0],unavailable=structuredClone(original);unavailable.availability.available=false;
  items.splice(0,1,...(reversed?[unavailable,original]:[original,unavailable]));const result=parseAldi(aldiHtml(state),{now});assert.equal(result.deals.length,9);assert.equal(result.withdraw.length,1);
 }
});

test('ALDI price records must match the observed query item list and delivery zone',()=>{
 for(const mode of ['zone','ids']){
  const state=aldi(),key=Object.keys(state.ItemPricesQuery)[0],context=JSON.parse(key),response=state.ItemPricesQuery[key];delete state.ItemPricesQuery[key];
  if(mode==='zone')context.zoneId='9999';else context.ids=['items_24367-99999999'];state.ItemPricesQuery[JSON.stringify(context)]=response;
  assert.equal(parseAldi(aldiHtml(state),{now}).deals.length,9,mode);
 }
});

test('Lidl disagreeing source old-price fields do not invent one reference price',()=>{
 const products=lidl(),grapes=products.find(p=>p.productId===11241929);for(const group of Object.values(grapes.regionsPrices))group.currentLidlPlusPrice.price.discount.deletedPrice=9.99;
 const result=parseLidl(lidlHtml(products),{now,sourceUrl});assert(!result.deals.some(d=>d.sourceEvidence.productId==='11241929'));assert(result.rejected.some(r=>r.reason==='no-unambiguous-markdown'));
});

test('Lidl active duplicate with contradictory currency or reference cannot win by input order',()=>{
 for(const reversed of [false,true])for(const mode of ['currency','no-discount']){
  const original=lidl().find(p=>p.productId===11241929),other=structuredClone(original),price=Object.values(other.regionsPrices)[0].currentLidlPlusPrice.price;
  if(mode==='currency')price.currencyCode='EUR';else price.oldPrice=price.price;
  const result=parseLidl(lidlHtml(reversed?[other,original]:[original,other]),{now,sourceUrl});assert.equal(result.deals.length,0,mode+' '+reversed);
 }
});

test('an inactive Lidl campaign twin cannot remove a currently active offer',()=>{
 for(const reversed of [false,true]){
  const original=lidl().find(p=>p.productId===11241929),other=structuredClone(original);Object.values(other.regionsPrices)[0].currentLidlPlusPrice.price.endDateExclusive='2026-09-13T00:00:00Z';
  const before=parseLidl(lidlHtml([original]),{now,sourceUrl}),result=parseLidl(lidlHtml(reversed?[other,original]:[original,other]),{now,sourceUrl});assert.equal(result.deals.length,1);assert.equal(result.deals[0].id,before.deals[0].id);assert(!result.withdraw.includes(before.deals[0].id));
 }
});

test('identical duplicated ALDI and Lidl source records still produce a single offer per scope',()=>{
 const state=aldi(),items=Object.values(state.Items)[0].items;items.push(structuredClone(items[0]));assert.equal(parseAldi(aldiHtml(state),{now}).deals.length,10);
 const original=lidl().find(p=>p.productId===11241929);assert.equal(parseLidl(lidlHtml([original,structuredClone(original)]),{now,sourceUrl}).deals.length,1);
});
