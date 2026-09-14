import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {load,site} from './plain-cart-harness.mjs';
const {parseShoppingList,prepareShoppingListAppend,IMPORT_LIMITS}=load('lib/shopping-list-import.ts');
const {createCartMatchTarget,replaceCartProductMatch}=load('lib/cart-product-match.ts');
const {normalizeProductQuery,productFtsQuery}=load('lib/product-sql.ts');
const {normalize}=load('lib/cart-state.ts');
const now=Date.now();
const manual=(patch={})=>({key:'request-a',title:'Requested cereal',itemId:null,sellerId:null,variantId:null,listingOfferId:null,unitPriceCents:null,quantity:3,entrySource:'manual',checkedAt:null,referenceIds:[],...patch});
const cart=(items=[manual()])=>({version:1,retailer:'walmart',items});
const observed=(patch={})=>({id:'wm1_'+'a'.repeat(64),retailerId:'walmart',itemId:'123',sellerId:'seller-a',sellerName:'Seller A',variantId:'variant-a',listingOfferId:'offer-a',title:'Actual cereal 12 oz',productUrl:'https://www.walmart.com/ip/123',priceCents:625,originalPriceCents:null,currency:'USD',condition:'new',availability:'unknown',checkedAt:new Date(now-1000).toISOString(),validUntil:now+59000,...patch});

test('plain names need no header, prices or quantity syntax',()=>{
 const result=parseShoppingList('Milk\r\nEggs\nBread',{delimiter:'lines'});assert.equal(result.ok,true);assert.deepEqual(result.rows.map(r=>[r.title,r.quantity,r.unitPriceCents,r.itemId]),[['Milk',1,null,null],['Eggs',1,null,null],['Bread',1,null,null]]);assert.equal(result.unknownPriceRows,3);
});

test('plain Walmart links retain exact product identity through import and matching search',()=>{
 const result=prepareShoppingListAppend('- [ ] https://www.walmart.com/ip/Oat-Milk/123456789?tracking=discard#details\nEggs',cart([]),{delimiter:'lines',keyFactory:(()=>{let n=0;return()=>`url-${++n}`;})()});
 assert.equal(result.ok,true);const imported=result.cart.items[0];assert.equal(imported.title,'Walmart item 123456789');assert.equal(imported.itemId,'123456789');assert.equal(imported.unitPriceCents,null);assert.equal(imported.checkedAt,null);assert.deepEqual(imported.referenceIds,[]);assert.equal(createCartMatchTarget(imported).query,'123456789');assert.equal(result.preview.rows[0].productUrl,'https://www.walmart.com/ip/123456789');assert.equal(result.cart.items[1].title,'Eggs');
});

test('plain URL validation rejects wrong stores and malformed paths atomically',()=>{
 for(const url of ['https://walmart.com.evil.test/ip/123','https://www.amazon.com/ip/123','http://www.walmart.com/ip/123','https://www.walmart.com/search?q=milk','https://www.walmart.com/ip/%2e%2e/123','https://www.walmart.com/ip/123?x='+'a'.repeat(2048)]){
  const result=prepareShoppingListAppend('Milk\n'+url,cart([]),{delimiter:'lines'});assert.equal(result.ok,false,url);assert.equal(result.cart,undefined);assert.equal(result.preview.errors[0].field,'URL');assert.equal(result.preview.errors[0].rowNumber,2);
 }
});

test('long valid product links do not hit the item-name limit and numeric names stay names',()=>{
 const result=parseShoppingList('https://www.walmart.com/ip/123?tracking='+'a'.repeat(700)+'\n1984',{delimiter:'lines'});assert.equal(result.ok,true);assert.equal(result.rows[0].itemId,'123');assert.equal(result.rows[0].title,'Walmart item 123');assert.equal(result.rows[1].title,'1984');assert.equal(result.rows[1].itemId,null);
});

test('numeric and plural list names resolve saved titles and only the selected listing coupon',async()=>{
 const actual=file=>import(pathToFileURL(path.join(site,'lib',file)));
 const [{productFilters,presentProduct},{buildProductWrite,buildProductPage,finishProductPage},{createProductObservation,observationFingerprint},{normalize:normalizeDeal},{projectCouponCandidates},{cartOfferFromCandidate},{scopedCouponMatch}]=await Promise.all([
  actual('product-api.ts'),actual('product-sql.ts'),actual('product-domain.ts'),actual('retailer-core.ts'),actual('coupon-catalog.ts'),actual('cart-offers.ts'),actual('product-selection.ts')
 ]);
 const migration=readdirSync(path.join(site,'drizzle')).filter(name=>name.endsWith('.sql')).map(name=>path.join(site,'drizzle',name)).find(file=>/CREATE TABLE\s+["`]?price_products["`]?\s*\(/i.test(readFileSync(file,'utf8')));
 assert(migration);const db=new DatabaseSync(':memory:');
 const observedAt=Date.now(),stamp=new Date(observedAt).toISOString();
 try{
  db.exec(readFileSync(migration,'utf8'));
  async function add(itemId,title){
   const product=normalizeDeal({id:'walmart-'+itemId,source:'walmart',retailerId:'walmart',retailer:'Walmart',title,category:'other',price:12,originalPrice:null,currency:'USD',image:'',url:'https://www.walmart.com/ip/'+itemId,condition:'new',availability:'in-stock',firstSeen:stamp,lastChecked:stamp,productIdentity:{itemId,sellerId:'walmart',offerId:'offer-'+itemId},couponCandidates:[{id:'coupon-'+itemId,title:'Conditional extra saving',code:null,requirements:['Confirm this exact source listing'],additionalSavingCents:100}],coupon:'Conditional extra saving'});
   const observation=await createProductObservation({state:'observed',product},{now:observedAt});
   const statement=buildProductWrite([{observation,fingerprint:await observationFingerprint(observation)}],observedAt);
   db.prepare(statement.sql).run(...statement.params);return observation;
  }
  const book=await add('123456789','1984 by George Orwell Paperback');
  const banana=await add('234567891','Fresh Banana, Each');
  await add('1984','Unrelated storage bin');
  const find=q=>{const query=productFilters(new URLSearchParams({q})).query,statement=buildProductPage(query,observedAt);return finishProductPage(db.prepare(statement.sql).all(...statement.params),query).observations;};
  for(const [title,expected] of [['1984',book],['１９８４',book],['Bananas',banana]]){
   const imported=prepareShoppingListAppend(title,cart([]),{delimiter:'lines'});assert(imported.ok);
   assert.equal(imported.cart.items[0].itemId,null);
   assert.equal(imported.cart.items[0].unitPriceCents,null);
   const target=createCartMatchTarget(imported.cart.items[0]),rows=find(target.query);
   assert.deepEqual(rows.map(row=>row.listingKey),[expected.listingKey]);
   const detail=presentProduct(rows[0],observedAt),matched=replaceCartProductMatch(imported.cart,target,detail,detail,observedAt);
   assert.equal(matched.items[0].itemId,expected.identity.productIdentity.itemId);assert.equal(matched.items[0].unitPriceCents,1200);
   const coupon=projectCouponCandidates([expected.product],{now:observedAt})[0];assert(coupon);
   const offer=cartOfferFromCandidate({...coupon,catalogListingId:expected.listingKey},observedAt);assert(offer);
   assert.equal(offer.verified,false);
   const scope={itemId:offer.scope.itemIds[0],sellerId:offer.sellerId,listingOfferId:offer.listingOfferId,catalogListingId:offer.catalogListingId};
   assert.equal(scopedCouponMatch({...matched.items[0],catalogListingId:matched.items[0].referenceIds[0]},scope),'match');
   assert.notEqual(scopedCouponMatch({...matched.items[0],itemId:'1984',catalogListingId:matched.items[0].referenceIds[0]},scope),'match');
  }
  const exact=prepareShoppingListAppend('https://www.walmart.com/ip/1984',cart([]),{delimiter:'lines'});assert(exact.ok);
  assert.equal(createCartMatchTarget(exact.cart.items[0]).query,'1984');
  assert.equal(find(createCartMatchTarget(exact.cart.items[0]).query)[0].product.title,'Unrelated storage bin');
  assert.equal(productFilters(new URLSearchParams({q:'1984'})).query.itemId,'1984');
  assert.equal(find(createCartMatchTarget(manual({title:'George Orwell'})).query)[0].listingKey,book.listingKey);
 }finally{db.close();}
});
test('plain list preserves punctuation and package numbers without inventing quantity or price',()=>{
 const result=parseShoppingList('2% milk\nChips, salt & vinegar\n3M Command strips\nSocks 6 pack\nCereal $4.99',{delimiter:'lines'});assert.equal(result.ok,true);assert.deepEqual(result.rows.map(r=>r.title),['2% milk','Chips, salt & vinegar','3M Command strips','Socks 6 pack','Cereal $4.99']);assert(result.rows.every(r=>r.quantity===1&&r.unitPriceCents===null));
});
test('bulleted and numbered notes produce names and preserve physical error row numbers',()=>{
 const result=parseShoppingList('\uFEFF\n- Milk\r• Eggs\n1. Bread\n2) Flour\n[ ] Bananas\n[x] Tea',{delimiter:'lines'});assert.equal(result.ok,true);assert.deepEqual(result.rows.map(r=>r.title),['Milk','Eggs','Bread','Flour','Bananas','Tea']);assert.equal(result.rows[0].rowNumber,2);
 const invalid=parseShoppingList('Milk\n\n\tEggs\t2',{delimiter:'lines'});assert.equal(invalid.ok,false);assert.equal(invalid.errors[0].rowNumber,3);
});
test('plain list rejects malformed or oversized input and cannot partially append',()=>{
 for(const text of ['Milk\n'+'x'.repeat(501),'Milk\n- ','Milk\nEggs\0','x'.repeat(IMPORT_LIMITS.maxBytes+1),Array.from({length:51},(_,i)=>'Item '+i).join('\n')]){
  const original=cart(),before=JSON.stringify(original);const result=prepareShoppingListAppend(text,original,{delimiter:'lines'});assert.equal(result.ok,false,text.slice(0,30));assert.equal(JSON.stringify(original),before);assert.equal(result.cart,undefined);
 }
});
test('basket capacity and per-unit bounds also apply to unpriced imports',()=>{
 assert.equal(parseShoppingList('Milk\nEggs',{delimiter:'lines',existingLines:49}).ok,false);
 assert.equal(parseShoppingList('Milk\nEggs',{delimiter:'lines',existingUnits:499}).ok,false);
 assert.equal(parseShoppingList('Milk',{delimiter:'lines',existingLines:49,existingUnits:499}).ok,true);
});
test('structured CSV remains supported with explicit blank unit prices and quantity',()=>{
 const result=parseShoppingList('Name,Unit price,Qty\nMilk,,2\nEggs,3.49,1',{delimiter:'auto'});assert.equal(result.ok,true);assert.deepEqual(result.rows.map(r=>[r.title,r.quantity,r.unitPriceCents]),[['Milk',2,null],['Eggs',1,349]]);
});
test('imported rows have no fabricated retailer identity or observed-price evidence',()=>{
 const result=prepareShoppingListAppend('Milk\nEggs',cart([]),{delimiter:'lines'});assert.equal(result.ok,true);assert(result.cart.items.every(r=>r.itemId===null&&r.entrySource==='manual'&&r.checkedAt===null&&r.unitPriceCents===null&&r.referenceIds.length===0));
});
test('generated searches fit actual product query limits even with hyphenated and long titles',()=>{
 for(const title of ["Great Value Sugar-Free Fat-Free Non-Dairy Vanilla Coffee Creamer 32 oz",'A'.repeat(40)+' '+ 'B'.repeat(40)+' '+ 'C'.repeat(40)+' '+ 'D'.repeat(40), 'Ａ'.repeat(42)+' cereal milk', 'A very long product description with more than six words and punctuation']){
  const target=createCartMatchTarget(manual({title}));assert.doesNotThrow(()=>{normalizeProductQuery({query:target.query});productFtsQuery(target.query);});
 }
 assert.equal(createCartMatchTarget(manual({title:'Milk',itemId:'456'})).query,'456');assert.throws(()=>createCartMatchTarget(manual({title:'!!!'})),/searchable product name/);
});
test('explicit selected listing replaces the requested row and retains quantity, checked time and conditions',()=>{
 const original=cart([manual(),manual({key:'other',title:'Eggs',quantity:2})]),target=createCartMatchTarget(original.items[0]);const detail=observed({membershipRequired:true,priceContext:'source-location',sourceLocation:{postalCode:'12345'}});
 const next=replaceCartProductMatch(original,target,detail,detail,now);assert.equal(next.items.length,2);assert.equal(next.items[0].key,'request-a');assert.equal(next.items[0].quantity,3);assert.equal(next.items[0].title,detail.title);assert.equal(next.items[0].unitPriceCents,625);assert.equal(next.items[0].entrySource,'catalog');assert.equal(next.items[0].checkedAt,detail.checkedAt);assert.deepEqual(next.items[0].referenceIds,[detail.id]);assert.equal(next.items[0].priceConditions.membershipRequired,true);assert.deepEqual(next.items[1],normalize(original).value.items[1]);assert.equal(original.items[0].unitPriceCents,null);
});
test('deleted, edited, repriced and quantity-changed requests never accept a stale match',()=>{
 const original=cart(),target=createCartMatchTarget(original.items[0]),detail=observed();
 for(const items of [[],[manual({title:'Another request'})],[manual({unitPriceCents:100})],[manual({quantity:4})]])assert.throws(()=>replaceCartProductMatch(cart(items),target,detail,detail,now),/list item changed/);
});
test('expired, different-seller and out-of-stock details cannot create a matched price',()=>{
 const original=cart(),target=createCartMatchTarget(original.items[0]),selected=observed();
 for(const patch of [{validUntil:now},{sellerId:'wrong'},{variantId:'wrong'},{listingOfferId:'wrong'},{priceCents:null},{availability:'out-of-stock'}])assert.throws(()=>replaceCartProductMatch(original,target,selected,observed(patch),now));
 assert.equal(original.items[0].unitPriceCents,null);
});
test('replacement succeeds at both cart capacity limits without adding another line or unit',()=>{
 const original=cart(Array.from({length:50},(_,i)=>manual({key:'row-'+i,quantity:10}))),target=createCartMatchTarget(original.items[0]),detail=observed();const next=replaceCartProductMatch(original,target,detail,detail,now);assert.equal(next.items.length,50);assert.equal(next.items.reduce((n,r)=>n+r.quantity,0),500);
});
test('duplicate exact listing obeys existing merge rules and conflicting observed price fails atomically',()=>{
 const detail=observed(),targetRow=manual();const existing={...manual({key:'existing'}),title:detail.title,itemId:detail.itemId,sellerId:detail.sellerId,variantId:detail.variantId,listingOfferId:detail.listingOfferId,unitPriceCents:625,entrySource:'catalog',checkedAt:detail.checkedAt,referenceIds:[detail.id],priceConditions:load('lib/cart-price-conditions.ts').priceConditionsFromProduct(detail)};
 const original=cart([targetRow,existing]),target=createCartMatchTarget(targetRow);const next=replaceCartProductMatch(original,target,detail,detail,now);assert.equal(next.items.length,1);assert.equal(next.items[0].quantity,6);
 assert.throws(()=>replaceCartProductMatch(cart([targetRow,{...existing,unitPriceCents:700}]),target,detail,detail,now));
});

test('combined Markdown checklist bullets lose formatting without adding quantity assumptions',()=>{
 const result=parseShoppingList('- [ ] Milk\n* [x] Eggs\n1. [ ] Bread',{delimiter:'lines'});assert.equal(result.ok,true);assert.deepEqual(result.rows.map(r=>r.title),['Milk','Eggs','Bread']);assert(result.rows.every(r=>r.unitPriceCents===null&&r.quantity===1));
});
