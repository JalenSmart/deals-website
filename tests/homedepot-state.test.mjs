import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseHomeDepot} from '../lib/retail-parsers.js';
import {parseHomeDepotState} from '../lib/homedepot-state.js';
const fixture=JSON.parse(fs.readFileSync(new URL('./fixtures/homedepot-v34.json',import.meta.url),'utf8'));
const first=()=>structuredClone(Object.values(fixture)[0]);
const state=product=>({['base-searchNav-'+product.itemId]:product});
const key=product=>Object.keys(product).find(k=>k.startsWith('pricing('));
test('captured Home Depot page retains four exact advertised prices and source stores',()=>{
 const parsed=parseHomeDepotState(fixture),viaHtml=parseHomeDepot('<script>window.__APOLLO_STATE__='+JSON.stringify(fixture)+'</script>');
 assert.deepEqual(viaHtml,parsed);
 assert.equal(parsed.deals.length,4);
 assert.deepEqual(parsed.deals.map(d=>d.price),[2849,511.19,2499,628.92]);
 for(const deal of parsed.deals){assert.equal(deal.availability,'unknown');assert.equal(deal.sourceStoreId,'8119');assert.equal(deal.productIdentity.itemId,deal.id.slice(10));assert.ok(deal.url.endsWith('/'+deal.productIdentity.itemId));}
});
for(const [name,mutate] of [
 ['wrong product link',p=>p.identifiers.canonicalUrl=p.identifiers.canonicalUrl.replace(p.itemId,'999999999')],
 ['conflicting identifier',p=>p.identifiers.itemId='999999999'],
 ['foreign host',p=>p.identifiers.canonicalUrl='https://example.com/p/example/'+p.itemId],
 ['non-HTTPS URL',p=>p.identifiers.canonicalUrl='http://www.homedepot.com'+p.identifiers.canonicalUrl],
 ['URL credentials',p=>p.identifiers.canonicalUrl='https://account@www.homedepot.com'+p.identifiers.canonicalUrl],
 ['invalid product ID',p=>p.itemId='1/2'],
 ['malformed brand',p=>p.identifiers.brandName={}],
 ['missing title',p=>p.identifiers.productLabel=''],
 ['hidden price',p=>p.info.hidePrice=true],
 ['MAP price',p=>p[key(p)].mapDetail='See price in cart'],
 ['alternate display',p=>p[key(p)].alternatePriceDisplay=true],
 ['preferred price',p=>p[key(p)].preferredPriceFlag=true],
 ['discontinued',p=>p.availabilityType.discontinued=true],
 ['price string',p=>p[key(p)].value='25.00'],
 ['invalid cents',p=>p[key(p)].value=12.345],
 ['excessive amount',p=>p[key(p)].value=1000000],
 ['multiple store contexts',p=>p['pricing({"storeId":"0123"})']={...p[key(p)],value:100}],
 ['malformed pricing context',p=>{p['pricing(broken)']=p[key(p)];delete p[key(p)];}],
 ['ambiguous store',p=>{const value=p[key(p)];delete p[key(p)];p['pricing({"storeId":{}})']=value;}],
]){
 test('Home Depot excludes '+name,()=>{const p=first();mutate(p);assert.deepEqual(parseHomeDepotState(state(p)).deals,[]);});
}
test('Home Depot conflicting and malformed duplicates never choose a convenient price',()=>{
 for(const mutate of [p=>p[key(p)].value+=1,p=>p.identifiers.canonicalUrl='/p/other/123456789',p=>p.availabilityType.buyable=true]){
  const a=first(),b=first();mutate(b);
  for(const rows of [{a,b},{b,a}])assert.equal(parseHomeDepotState(rows).deals.length,0);
 }
 const a=first(),b=first();assert.equal(parseHomeDepotState({a,b}).deals.length,1);
});
test('generic buyable flags never become branch stock assertions',()=>{
 for(const buyable of [true,false,null,undefined]){const p=first();p.availabilityType.buyable=buyable;assert.equal(parseHomeDepotState(state(p)).deals[0].availability,'unknown');}
});
test('unpriced references do not create products, discounts, stock or withdrawals',()=>{
 const p=first();delete p[key(p)];
 const result=parseHomeDepotState(state(p));assert.equal(result.deals.length,0);assert.equal(result.snapshot,false);assert.equal(result.withdraw,undefined);
 assert.throws(()=>parseHomeDepotState({ROOT_QUERY:{itemIds:['123456789']}}));
});
test('valid identity URLs lose query tracking and hash without changing the product',()=>{
 const p=first();p.identifiers.canonicalUrl+='?x=1#reviews';
 assert.equal(parseHomeDepotState(state(p)).deals[0].url,'https://www.homedepot.com'+first().identifiers.canonicalUrl);
});
test('regression: unknown pricing arguments are not silently published as ordinary prices',()=>{
 const p=first(),old=key(p),value=p[old];delete p[old];
 p['pricing({"storeId":"8119","customerType":"CONTRACT"})']=value;
 assert.equal(parseHomeDepotState({p}).deals.length,0);
});
test('regression: malformed known pricing policy argument fails closed',()=>{
 const p=first(),old=key(p),value=p[old];delete p[old];
 p['pricing({"storeId":"8119","isBrandPricingPolicyCompliant":{"unexpected":true}})']=value;
 assert.equal(parseHomeDepotState({p}).deals.length,0);
});
test('regression: non-each price cannot become an unlabeled per-product amount',()=>{
 const p=first();p[key(p)].unitOfMeasure='sq. ft.';
 assert.equal(parseHomeDepotState({p}).deals.length,0);
});
test('regression: conflicting original price range cannot become an exact comparison',()=>{
 const p=first();p.info.wasMinPriceRange=5999;p.info.wasMaxPriceRange=7999;
 assert.equal(parseHomeDepotState({p}).deals.length,0);
});
test('regression: duplicates with incompatible price units cannot collapse into one ordinary offer',()=>{
 const a=first(),b=first();b[key(b)].unitOfMeasure='sq. ft.';
 assert.equal(parseHomeDepotState({a,b}).deals.length,0);
 assert.equal(parseHomeDepotState({b,a}).deals.length,0);
});

