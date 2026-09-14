import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './plain-cart-harness.mjs';
const {normalize}=load('lib/cart-state.ts');
const now=Date.now(),older=new Date(now-20000).toISOString(),newer=new Date(now-5000).toISOString();
const row=(key,checkedAt,patch={})=>({key,title:'Identical product 12 oz',itemId:'12345',sellerId:'seller-1',variantId:'variant-1',listingOfferId:'offer-1',unitPriceCents:399,quantity:2,entrySource:'catalog',checkedAt,referenceIds:['wm1_'+'a'.repeat(64)],priceConditions:{condition:'new',membershipRequired:false},...patch});
const basket=(...items)=>({version:1,retailer:'walmart',items});
const check=(...items)=>normalize(basket(...items),{now});
const rejects=(...items)=>{const result=check(...items);assert.equal(result.ok,false);assert.equal(result.errors[0].code,'conflicting_duplicate');};
test('compatible exact catalog merge retains newest observation in either row order',()=>{
 for(const times of [[older,newer],[newer,older]]){const result=check(row('a',times[0]),row('b',times[1]));assert.equal(result.ok,true);assert.equal(result.value.items.length,1);assert.equal(result.value.items[0].quantity,4);assert.equal(result.value.items[0].checkedAt,newer);}
});
test('unknown catalog observation cannot gain freshness through an exact duplicate',()=>{
 for(const times of [[null,newer],[newer,null]])rejects(row('a',times[0]),row('b',times[1]));
});
test('manual rows with different observation times remain conflicting',()=>{
 rejects(row('a',older,{entrySource:'manual'}),row('b',newer,{entrySource:'manual'}));
});
test('new observation cannot override differing price, title, eligibility or entry provenance',()=>{
 for(const patch of [{unitPriceCents:499},{title:'Changed product title'},{priceConditions:{condition:'new',membershipRequired:true}},{priceConditions:{condition:'used',membershipRequired:false}},{entrySource:'manual'}])rejects(row('a',older),row('b',newer,patch));
});
test('unknown identity or different catalog scope stays separate without transferring timestamps',()=>{
 for(const patch of [{variantId:null},{sellerId:null}]){const result=check(row('a',older,patch),row('b',newer,patch));assert.equal(result.ok,true);assert.equal(result.value.items.length,2);assert.deepEqual(result.value.items.map(item=>item.checkedAt),[older,newer]);}
 const result=check(row('a',older),row('b',newer,{referenceIds:['wm1_'+'b'.repeat(64)]}));assert.equal(result.ok,true);assert.equal(result.value.items.length,2);
});
