import test from 'node:test';
import assert from 'node:assert/strict';
import {localCommandSchema,localReportQuery,observationKey,publicObservation} from '../lib/local-reports';
import {retailerDirectory} from '../lib/stores';

export const observation=(patch:Record<string,unknown>={})=>({retailerId:'walmart',productId:'fixture-sku',title:'Synthetic local observation',productUrl:'https://www.walmart.com/ip/123?utm_source=a&email=private%40example.test',condition:'new',branchId:'fixture-branch',branchName:'Synthetic business branch',address:'123 Synthetic Test Street',zip:'01001',outcome:'found',priceCents:1250,referencePriceCents:2000,currency:'USD',priceTerms:['Synthetic membership required'],observedAt:new Date(Date.now()-60000).toISOString(),expiresAt:new Date(Date.now()+1800000).toISOString(),aisle:'A1',evidenceNote:'Private synthetic review evidence, never public',...patch});
const parse=(patch={})=>localCommandSchema.parse({action:'submit',requestId:crypto.randomUUID(),observation:observation(patch)});

test('local observations strip tracking/private query parameters and private evidence from public projection',()=>{
  const command=parse();assert.equal(command.action,'submit');if(command.action!=='submit')return;
  assert.equal(command.observation.productUrl,'https://www.walmart.com/ip/123');
  const projected=publicObservation(command.observation);
  assert.equal(projected.retailerName,'Walmart');assert.ok(!('evidenceNote' in projected));assert.ok(!JSON.stringify(projected).includes('private'));
});
test('local observation validation rejects mismatched prices, expired lifetimes, unsupported URLs and extra private fields',()=>{
  for(const patch of [{priceCents:1.5},{priceCents:null},{referencePriceCents:1},{outcome:'not-found'},{currency:'EUR'},{zip:'10001-1234'},{condition:'unknown'},{title:'x\u202ey'},{email:'hidden@example.test'},{expiresAt:new Date(Date.now()+7*3600000).toISOString()},...['javascript:alert(1)','http://www.walmart.com/ip/123','https://walmart.com.evil.test/ip/123','https://www.walmart.com/account/orders','https://user:pass@www.walmart.com/ip/123','https://www.walmart.com/ip/12\n3'].map(productUrl=>({productUrl}))])assert.throws(()=>parse(patch),JSON.stringify(patch));
});
test('not-found preserves the dated observation without advertising a purchase price',()=>{
  const command=parse({outcome:'not-found',priceCents:null,referencePriceCents:null});assert.equal(command.action==='submit'&&command.observation.priceCents,null);
});

test('encoded private paths are rejected while encoded product names keep their original URL',()=>{
  for(const pathname of ['/%61ccount/%6frders','/%63art','/products%2fcheckout','/products%5clogin','/%2561ccount/orders','/%2525252563art','/products/%00item','/products/%ZZ'])assert.throws(()=>parse({retailerId:'sephora',productUrl:'https://www.sephora.com'+pathname}),pathname);
  for(const pathname of ['/products/eau%20de%20parfum','/products/caf%C3%A9','/products/50%25-off']){
    const productUrl='https://www.sephora.com'+pathname,command=parse({retailerId:'sephora',productUrl});
    assert.equal(command.action==='submit'&&command.observation.productUrl,productUrl);
  }
});
test('a local observation identity includes exact retailer, item, condition and branch',async()=>{
  const command=parse();if(command.action!=='submit')throw Error();const o=command.observation,key=await observationKey(o);
  for(const patch of [{retailerId:'target'},{productId:'another-sku'},{condition:'used' as const},{branchId:'other-branch'}])assert.notEqual(await observationKey({...o,...patch}),key);
  assert.equal(await observationKey({...o,title:'Corrected display title',priceCents:900}),key);
});
test('public query is an exact ZIP scope, bounded and rejects duplicate/unsupported filters',()=>{
  assert.deepEqual(localReportQuery(new URLSearchParams('zip=01001')),{zip:'01001',retailer:null,limit:10});
  for(const input of ['zip=01001&radius=10','zip=01001&zip=10001','zip=01001&limit=21','zip=01001&limit=01','zip=01001&retailer=unknown','zip=01001%27OR1%3D1','zip=10001-1234'])assert.throws(()=>localReportQuery(new URLSearchParams(input)));
});

test('publisher-added retailers accept their own product links without admitting foreign or account URLs',()=>{
  const added=['sephora','footlocker','dsw','bathbodyworks','kroger','mcdonalds','chipotle','tacobell','jomashop','adidas','newbalance','crocs','skechers','puma','underarmour','burgerking','wendys','pizzahut','panera','chickfila','dominos','dunkin','starbucks'];
  for(const retailerId of added){
    const store=retailerDirectory.find(store=>store.id===retailerId)!;
    assert.ok(store?.url,`Missing retailer website: ${retailerId}`);
    const productUrl=new URL('/products/synthetic-fixture?utm_source=test',store.url);
    const command=parse({retailerId,productUrl:productUrl.href});
    assert.equal(command.action,'submit');
    if(command.action!=='submit')throw Error('Expected an observation');
    productUrl.search='';assert.equal(command.observation.productUrl,productUrl.href);
    for(const rejected of [`https://${productUrl.hostname}.example.test/products/fixture`,new URL('/account/orders',productUrl).href,'https://www.dealnews.com/123.html','https://www.walmart.com/ip/123'])assert.throws(()=>parse({retailerId,productUrl:rejected}),`${retailerId}: ${rejected}`);
  }
});
