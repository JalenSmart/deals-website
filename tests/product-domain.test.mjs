import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const domain=await import(process.env.PRODUCT_DOMAIN_MODULE?pathToFileURL(process.env.PRODUCT_DOMAIN_MODULE).href:new URL('../lib/product-domain.ts',import.meta.url));
const {createProductObservation,validateProductObservation,productListingIdentity,productListingKey,observationFingerprint,currentProduct,canonicalWalmartProductUrl,PRODUCT_TTL_MS}=domain;
const now=Date.parse('2026-09-13T14:00:00.000Z'),iso=value=>new Date(value).toISOString();
const product=(patch={})=>({id:'walmart-123',source:'walmart',retailer:'Walmart',retailerId:'walmart',url:'https://www.walmart.com/ip/Fixture/123',title:'Fixture priced product',category:'home',price:10,originalPrice:null,discount:null,currency:'USD',condition:'unknown',image:'',availability:'unknown',firstSeen:iso(now),lastChecked:iso(now),availableAt:null,endsAt:null,coupon:null,note:'Check seller and fulfillment.',reference:'Walmart listed Was price',priceContext:'source-location',sourceLocation:{postalCode:'01001',city:'Agawam',state:'MA',storeId:'100'},productIdentity:{itemId:'123',sellerId:'SELLER-A',variantId:'VARIANT-A',offerId:'OFFER-A'},couponCandidates:[],...patch});
const make=(patch={},at=now)=>createProductObservation({state:'observed',product:product(patch)},{now:at});
const reject=async(value,pattern=/Invalid product observation/)=>assert.rejects(()=>createProductObservation({state:'observed',product:value},{now}),pattern);

test('A regular-price product is independently retained with exact normalized Deal fields',async()=>{
  const row=await make();assert.equal(row.state,'observed');assert.equal(row.product.originalPrice,null);assert.equal(row.product.price,10);assert.equal(row.product.discount,null);assert.equal(row.expiresAt,now+PRODUCT_TTL_MS);assert.equal(row.product.validUntil,row.expiresAt);assert.equal(row.identity.productIdentity.offerId,'OFFER-A');assert.deepEqual(await validateProductObservation(row,{now}),row);
});
test('The listing key is the SHA256 of the existing exact history tuple',async()=>{
  const row=await make();const {historySeriesKey}=await import('../lib/price-history-key.mjs');assert.equal(row.listingKey,'wm1_'+createHash('sha256').update(historySeriesKey(row.identity)).digest('hex'));
});
test('Each supplied seller, variant and listing offer remains distinct from another value and from unknown',async()=>{
  const row=await make();for(const key of['sellerId','variantId','offerId']){const other=await make({productIdentity:{...row.identity.productIdentity,[key]:'OTHER'}});assert.notEqual(other.listingKey,row.listingKey);const unknown={...row.identity.productIdentity};delete unknown[key];assert.notEqual((await make({productIdentity:unknown})).listingKey,row.listingKey);}
});
test('Currency cannot change and condition, membership, source area and canonical path separate listings',async()=>{
  const row=await make();await reject(product({currency:'CAD'}));for(const patch of[{condition:'new'},{membershipRequired:true},{membershipRequired:false},{priceContext:'online-advertised'},{url:'https://www.walmart.com/ip/Other-name/123'},{sourceLocation:{...row.identity.sourceLocation,postalCode:'10001'}},{sourceLocation:{...row.identity.sourceLocation,storeId:'200'}},{sourceLocation:{...row.identity.sourceLocation,city:'Other'}},{sourceLocation:{...row.identity.sourceLocation,state:'NY'}}])assert.notEqual((await make(patch)).listingKey,row.listingKey);
});
test('URL tracking, terminal slash and hostname aliases do not split the same observed listing',async()=>{
  const row=await make();const alias=await make({url:'https://walmart.com/ip/Fixture/123/?tracking=1#view'});assert.equal(alias.listingKey,row.listingKey);assert.equal(alias.product.url,row.product.url);
});
test('Cross-item, foreign, insecure, credentialed and alternate-port product URLs are rejected',async()=>{
  for(const url of['https://www.walmart.com/ip/Fixture/999','https://evil.test/ip/123','http://www.walmart.com/ip/123','https://name@www.walmart.com/ip/123','https://www.walmart.com:8443/ip/123','https://www.walmart.com/ip/123/extra','https://www.walmart.com/ip/a/b/123','https://www.walmart.com\\@evil.test/ip/123'])await reject(product({url}));
});
test('Malformed present IDs never silently become unknown and product/deal ID must agree',async()=>{
  for(const patch of[{itemId:'0123'},{itemId:'123',sellerId:''},{itemId:'123',sellerId:null},{itemId:'123',offerId:{id:'x'}},{itemId:'123',variantId:'with space'},{itemId:'123',sellerId:'x'.repeat(81)},{itemId:'123',fake:'x'}])await reject(product({productIdentity:patch}));await reject(product({id:'walmart-999'}));await reject(product({productIdentity:undefined}));
});
test('Malformed source evidence cannot create a source-area listing',async()=>{
  for(const sourceLocation of[{postalCode:'1000'},{postalCode:''},{postalCode:10001},{state:null},{city:' A '},{storeId:{}},{latitude:1}])await reject(product({sourceLocation}));
  const row=await make({sourceLocation:{postalCode:'01001-1234'}});assert.equal(row.identity.sourceLocation.postalCode,'01001-1234');
});
test('Prices must be finite exact cents, references greater than price, and discount mathematically consistent',async()=>{
  for(const price of[NaN,Infinity,-1,1.001,1_000_000,'10'])await reject(product({price}));for(const patch of[{originalPrice:10},{originalPrice:9},{originalPrice:20,discount:40},{discount:0}])await reject(product(patch));const row=await make({price:0,originalPrice:20,discount:100});assert.equal(row.product.price,0);
});
test('Malformed timestamp, future source time and an hour-old observation are rejected',async()=>{
  for(const lastChecked of['not-date','2026-02-30T14:00:00.000Z','2026-09-13T14:00:00+00:00',iso(now+1)])await reject(product({lastChecked}));await reject(product({firstSeen:iso(now+1)}));await reject(product({firstSeen:iso(now-PRODUCT_TTL_MS),lastChecked:iso(now-PRODUCT_TTL_MS)}));
});
test('A delayed observation expires from source time and reading does not renew its lease',async()=>{
  const row=await make({firstSeen:iso(now-1000),lastChecked:iso(now-1000)});assert.equal(row.expiresAt,now+PRODUCT_TTL_MS-1000);const before=currentProduct(row,row.expiresAt-1);assert.equal(before.validUntil,row.expiresAt);assert.equal(currentProduct(row,row.expiresAt),null);assert.equal(row.product.validUntil,row.expiresAt);
});
test('Forged future ingestion, extended/expired TTL, false key and identity are rejected on repository revalidation',async()=>{
  const row=await make();for(const patch of[{ingestedAt:iso(now+1)},{expiresAt:row.expiresAt+1},{expiresAt:now},{listingKey:'wm1_'+'0'.repeat(64)},{identity:{...row.identity,condition:'new'}},{observedAt:iso(now-1)}])await assert.rejects(()=>validateProductObservation({...row,...patch},{now}));
});
test('An intentionally shortened server TTL is preserved through revalidation',async()=>{
  const row=await make();row.expiresAt=now+1000;const clean=await validateProductObservation(row,{now});assert.equal(clean.expiresAt,now+1000);assert.equal(clean.product.validUntil,now+1000);
});
test('A direct availability flag cannot smuggle out-of-stock into a priced product',async()=>{
  await reject(product({availability:'out-of-stock'}));await reject(product({availability:'available'}));
});
test('An explicit OOS observation carries full identity without fabricating a price',async()=>{
  const available=await make(),unavailable=await createProductObservation({state:'out-of-stock',identity:available.identity,observedAt:iso(now)},{now});assert.equal(unavailable.listingKey,available.listingKey);assert.equal(unavailable.product,null);assert.equal(currentProduct(unavailable,now),null);assert.deepEqual(await validateProductObservation(unavailable,{now}),unavailable);assert.notEqual(await observationFingerprint(available),await observationFingerprint(unavailable));
});
test('OOS state cannot carry a priced payload and an observed state cannot omit it',async()=>{
  const row=await make();await assert.rejects(()=>validateProductObservation({...row,state:'out-of-stock'},{now}));await assert.rejects(()=>validateProductObservation({...row,product:null},{now}));
});
test('Expired coupon candidates are pruned at read time without hiding or repricing the product',async()=>{
  const couponCandidates=[{id:'coupon-a',title:'Conditional $2',code:null,requirements:['Activation and exact seller required.'],expiresAt:iso(now+1000),additionalSavingCents:200}];
  const row=await make({coupon:'Conditional extra savings',couponCandidates});const early=currentProduct(row,now+999),late=currentProduct(row,now+1000);assert.equal(early.couponCandidates.length,1);assert.equal(late.couponCandidates.length,0);assert.equal(late.coupon,null);assert.equal(late.price,10);assert.equal(late.validUntil,now+PRODUCT_TTL_MS);assert.equal(row.product.couponCandidates.length,1);
});
test('An already expired coupon does not reject the fresh product observation',async()=>{
  const row=await make({coupon:'Expired conditional savings',couponCandidates:[{id:'old',title:'Old',code:null,requirements:[],expiresAt:iso(now-1),additionalSavingCents:100}]});assert.equal(currentProduct(row,now).couponCandidates.length,0);assert.equal(currentProduct(row,now).price,10);
});
test('An explicit advertised price deadline hides the expired quote while retaining its ordering record',async()=>{
  const row=await make({endsAt:iso(now+1000),coupon:'Conditional',couponCandidates:[{id:'old',title:'Old',code:null,requirements:[],additionalSavingCents:100}]});assert.equal(currentProduct(row,now+999).price,10);assert.equal(currentProduct(row,now+1000),null);assert.equal(row.product.endsAt,iso(now+1000));assert.equal(row.expiresAt,now+PRODUCT_TTL_MS);assert.ok(await validateProductObservation(row,{now:now+1000}));
});
test('Unquantified candidate terms remain unquantified and exact fractional coupon savings are bounded',async()=>{
  const row=await make({couponCandidates:[{id:'tiered',title:'Tiered',code:null,requirements:['Buy at least 2; rules need review.']}]});assert.equal(Object.hasOwn(row.product.couponCandidates[0],'additionalSavingCents'),false);
  for(const additionalSavingCents of[0,-1,1.5,1001])await reject(product({couponCandidates:[{id:'x',title:'Bad',code:null,requirements:[],additionalSavingCents}]}));
});
test('Candidate limits, duplicate IDs, field bounds and malformed expiry fail closed',async()=>{
  const candidate={id:'x',title:'Coupon',code:null,requirements:[]};for(const couponCandidates of[Array.from({length:11},(_,i)=>({...candidate,id:String(i)})),[candidate,candidate],[{...candidate,title:'x'.repeat(501)}],[{...candidate,expiresAt:'tomorrow'}],[{...candidate,verified:true}]])await reject(product({couponCandidates}));
});
test('Supplied metadata is bounded and nested unexpected fields are rejected',async()=>{
  for(const patch of[{title:'a'.repeat(1001)},{note:'a'.repeat(8001)},{image:'javascript:alert(1)'},{imageFallbacks:Array(9).fill('https://example.test/a.png')},{promotionStartsOn:'2026-02-30'},{fake:true}])await reject(product(patch));
  await reject(product({couponCandidates:Array.from({length:3},(_,i)=>({id:String(i),title:'Bounded but oversized together',code:null,requirements:Array(20).fill('x'.repeat(1000))}))}),/payload size/);
});
test('Accessors and prototype pollution are rejected without executing attacker getters',async()=>{
  let called=0;const evil=product();Object.defineProperty(evil,'title',{get(){called++;return 'Getter title';}});await reject(evil);assert.equal(called,0);await reject(Object.assign(Object.create({leak:true}),product()));const polluted=JSON.parse(JSON.stringify(product()).replace(/}$/,',"__proto__":{"bad":true}}'));await reject(polluted);
});
test('Repeated normalization clocks do not create an equal-time material conflict',async()=>{
  const a=await make(),b=await createProductObservation({state:'observed',product:product({firstSeen:iso(now-100),priceChangedAt:iso(now-50)})},{now:now+1000});assert.equal(a.listingKey,b.listingKey);assert.equal(await observationFingerprint(a),await observationFingerprint(b));assert.equal(b.expiresAt,a.expiresAt);
});
test('Changed price, stock certainty or coupon terms produce different material fingerprints',async()=>{
  const a=await make();for(const patch of[{price:11},{availability:'in-stock'},{couponCandidates:[{id:'c',title:'Conditional',code:null,requirements:['Only seller A'],additionalSavingCents:100}]}])assert.notEqual(await observationFingerprint(await make(patch)),await observationFingerprint(a));
});
test('Noncanonical identity at a writable observation boundary is rejected even if its computed key is equivalent',async()=>{
  const row=await make();await assert.rejects(()=>validateProductObservation({...row,identity:{...row.identity,url:row.identity.url+'?tracking=1'}},{now}));
});
