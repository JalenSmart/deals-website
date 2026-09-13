import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
const site=process.env.PRICE_DEALS_SITE||process.cwd();
const require=createRequire(site+'/package.json'),ts=require('typescript');
const compile=file=>ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,allowJs:true}}).outputText;
const modules={'./source-coupon-evidence':await import(new URL('../lib/source-coupon-evidence.ts',import.meta.url))};
for(const name of ['product-identity.js','walmart-discovery.js','walmart-response-state.js']){const exports={};vm.runInNewContext(compile(site+'/lib/'+name),{exports,Date,URL,require:key=>{if(key in modules)return modules[key];throw Error('Unstubbed module '+key);}});modules['./'+name]=exports;}
function parser(file){const exports={};vm.runInNewContext(compile(file),{exports,require:key=>key==='cheerio'?require('cheerio'):modules[key]||{},Date,URL,Error});return exports.parseWalmart;}
const actual=parser(site+'/lib/retail-parsers.js'),proposed=parser(process.env.WALMART_PRODUCTS_PARSER||new URL('../lib/retail-parsers.js',import.meta.url));
const {normalize,classify}=await import(pathToFileURL(site+'/lib/retailer-core.ts').href);
const {createProductObservation,currentProduct}=await import(process.env.PRODUCT_DOMAIN_MODULE?pathToFileURL(process.env.PRODUCT_DOMAIN_MODULE).href:new URL('../lib/product-domain.ts',import.meta.url));
const product=(change={})=>({__typename:'Product',usItemId:'123',name:'Fixture product',canonicalUrl:'/ip/Fixture/123',sellerId:'SELLER-A',sellerName:'Fixture seller',offerId:'OFFER-A',variantId:'VARIANT-A',availabilityStatusV2:{value:'IN_STOCK'},priceInfo:{linePrice:'$10.00',wasPrice:'$20.00'},...change});
const sourceLocation={postalCode:'01001',city:'Agawam',stateOrProvinceCode:'MA',storeId:'STORE-A'};
const html=(items,result={},location=sourceLocation)=>'<script id="__NEXT_DATA__">'+JSON.stringify({props:{pageProps:{initialData:{pageMetadata:{location},searchResult:{itemStacks:[{items}],...result}}}}})+'</script>';
const plain=value=>JSON.parse(JSON.stringify(value));
function parse(items){const text=html(items),before=actual(text),after=proposed(text);assert.deepEqual(plain(after.deals),plain(before.deals));assert.deepEqual(plain(after.withdraw),plain(before.withdraw));assert.deepEqual(plain(after.observedIds),plain(before.observedIds));return after;}
test('No-Was exact-priced products are retained without becoming deals or proving a prior markdown ended',()=>{
 const batch=parse([product({priceInfo:{linePrice:'$10.00',wasPrice:''}})]);assert.equal(batch.products.length,1);assert.equal(batch.products[0].price,10);assert.equal(batch.products[0].originalPrice,null);assert.equal(batch.deals.length,0);assert.equal(batch.withdraw.length,0);assert.equal(batch.productUnavailable.length,0);
});
test('Confirmed no-markdown withdraws the old deal but retains the product',()=>{
 const batch=parse([product({priceInfo:{linePrice:'$20.00',wasPrice:'$20.00'}})]);assert.equal(batch.products.length,1);assert.deepEqual(plain(batch.withdraw),['walmart-123']);assert.equal(batch.productUnavailable.length,0);
});
test('The exact seller, variant, listing offer, URL and source location survive',()=>{
 const row=parse([product({priceInfo:{linePrice:'$20.00',wasPrice:''}})]).products[0];assert.deepEqual(plain(row.productIdentity),{itemId:'123',sellerId:'SELLER-A',variantId:'VARIANT-A',offerId:'OFFER-A'});assert.equal(row.url,'https://www.walmart.com/ip/Fixture/123');assert.equal(row.sourceLocation.postalCode,'01001');
});
test('Unsupported and expired coupon mechanics do not hide the underlying priced product',()=>{
 for(const promoDiscount of[{type:'BUY_MORE_SAVINGS',discount:4},{type:'CONFIG_PROMO',promotionId:'PROMO-A',promoOffer:'PROMO-OFFER-A',discountEligible:true,min:1,discount:2,expiry:'2000-01-01T00:00:00Z'}]){const batch=parse([product({priceInfo:{linePrice:'$10.00',wasPrice:''},promoDiscount})]);assert.equal(batch.products.length,1);assert.equal(batch.products[0].price,10);assert.equal(batch.products[0].couponCandidates.length,0);assert.equal(batch.deals.length,0);}
});
test('Supported extra savings stays conditional, exact-offer scoped and separate from the price',()=>{
 const promoDiscount={type:'CONFIG_PROMO',promotionId:'PROMO-A',promoOffer:'PROMO-OFFER-A',discountEligible:true,discountEligibleVariantPresent:false,min:1,discount:2,expiry:'2099-01-01T00:00:00Z'};
 const batch=parse([product({priceInfo:{linePrice:'$10.00',wasPrice:''},promoDiscount})]);assert.equal(batch.deals.length,1);assert.equal(batch.products[0].price,10);assert.equal(batch.products[0].couponCandidates[0].additionalSavingCents,200);assert.equal(batch.products[0].productIdentity.offerId,'OFFER-A');
});
test('An OOS observation has the exact same identity without demanding a price or title',()=>{
 for(const patch of[{},{name:'',priceInfo:{linePrice:''}},{priceInfo:{linePrice:'$10',submapType:'MAP'}}]){const batch=parse([product({...patch,availabilityStatusV2:{value:'OUT_OF_STOCK'}})]);assert.equal(batch.products.length,0);assert.equal(batch.productUnavailable.length,1);assert.equal(batch.productUnavailable[0].productIdentity.sellerId,'SELLER-A');assert.equal(batch.productUnavailable[0].productIdentity.offerId,'OFFER-A');assert.equal(batch.productUnavailable[0].sourceLocation.postalCode,'01001');assert.equal(Object.hasOwn(batch.productUnavailable[0],'price'),false);}
});
test('Hidden, weight, malformed prices and unsafe cross-item URLs are not retained',()=>{
 for(const priceInfo of[{linePrice:''},{linePrice:'$NaN'},{linePrice:'$10',finalCostByWeight:true},{linePrice:'$10',priceDisplayCondition:'SEE_CART'},{linePrice:'$10',submapType:'MAP'},{linePrice:'$1,00'},{linePrice:'$1,000,000.00'}])assert.equal(parse([product({priceInfo})]).products.length,0);
 for(const canonicalUrl of['/ip/Other/999','https://evil.test/ip/123','http://www.walmart.com/ip/123','https://user@www.walmart.com/ip/123']){const batch=parse([product({canonicalUrl})]);assert.equal(batch.products.length,0);assert.equal(batch.productUnavailable.length,0);}
});
test('Ambiguous seller, variant, offer, price and stock duplicates suppress both product outcomes',()=>{
 for(const patch of[{sellerId:'SELLER-B'},{variantId:'VARIANT-B'},{offerId:'OFFER-B'},{availabilityStatusV2:{value:'OUT_OF_STOCK'}},{priceInfo:{linePrice:'$11.00',wasPrice:'$20.00'}}]){const batch=parse([product(),product(patch)]);assert.equal(batch.products.length,0);assert.equal(batch.productUnavailable.length,0);}
 assert.equal(parse([product(),product()]).products.length,1);
});
test('Malformed supplied opaque identifiers are not relabeled as unknown in the new product stream',()=>{
 for(const patch of[{sellerId:''},{sellerId:{}},{variantId:'with spaces'},{offerId:'x'.repeat(201)}]){assert.equal(parse([product(patch)]).products.length,0);assert.equal(parse([product({...patch,availabilityStatusV2:{value:'OUT_OF_STOCK'}})]).productUnavailable.length,0);}
});
test('Missing optional identifiers stay unknown and valid numeric opaque IDs are retained as strings',()=>{
 const missing=parse([product({sellerId:null,variantId:undefined,offerId:undefined})]).products[0];assert.deepEqual(plain(missing.productIdentity),{itemId:'123'});const numeric=parse([product({sellerId:123,variantId:456,offerId:789})]).products[0];assert.deepEqual(plain(numeric.productIdentity),{itemId:'123',sellerId:'123',variantId:'456',offerId:'789'});
});
test('Empty and partial pages never invent a product-wide snapshot withdrawal',()=>{
 const batch=parse([]);assert.equal(batch.snapshot,false);assert.equal(batch.products.length,0);assert.equal(batch.productUnavailable.length,0);assert.throws(()=>proposed(html([product()],{errorResponse:{errors:['partial']}})));assert.throws(()=>proposed(html([],{itemStacks:[{meta:{isPartialResult:true},items:[product()]}]})));
});
test('Adding 100 regular products changes the product count without changing a single deal row',()=>{
 const regular=Array.from({length:100},(_,i)=>product({usItemId:String(i+1000),canonicalUrl:`/ip/Fixture/${i+1000}`,priceInfo:{linePrice:'$10.00'}}));const baseline=plain(parse([product()]).deals),batch=parse([product(),...regular]);assert.equal(batch.products.length,101);assert.deepEqual(plain(batch.deals),baseline);
});
test('The proposed parser → actual production normalizer → strict domain preserves a normal product',async()=>{
 const raw=plain(parse([product({priceInfo:{linePrice:'$10.00'}})]).products[0]);const normalized=normalize({...raw,category:classify(raw.title),priceContext:'source-location',sourceLocation:{postalCode:'01001',city:'Agawam',state:'MA',storeId:'STORE-A'}});const now=Date.now();const row=await createProductObservation({state:'observed',product:normalized},{now});assert.equal(row.product.id,'walmart-123');assert.equal(row.product.price,10);assert.equal(row.product.originalPrice,null);assert.equal(row.identity.sourceLocation.postalCode,'01001');assert.equal(currentProduct(row,now).validUntil,row.expiresAt);
});
test('The same active/OOS parser identity creates one domain listing key',async()=>{
 const active=plain(parse([product()]).products[0]),unavailable=plain(parse([product({availabilityStatusV2:{value:'OUT_OF_STOCK'},priceInfo:{linePrice:''}})]).productUnavailable[0]);const sourceLocation={postalCode:'01001',city:'Agawam',state:'MA',storeId:'STORE-A'},normalized=normalize({...active,category:classify(active.title),priceContext:'source-location',sourceLocation});const now=Date.now(),live=await createProductObservation({state:'observed',product:normalized},{now}),oos=await createProductObservation({state:'out-of-stock',identity:{...unavailable,sourceLocation},observedAt:new Date(now).toISOString()},{now});assert.equal(live.listingKey,oos.listingKey);assert.equal(oos.product,null);
});
