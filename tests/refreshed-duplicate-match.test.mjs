import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './plain-cart-harness.mjs';
const {createCartMatchTarget,replaceCartProductMatch}=load('lib/cart-product-match.ts');
const {prepareProductLine}=load('lib/product-selection.ts');
const now=Date.now();
const listing=(checkedAt)=>({id:'wm1_'+'a'.repeat(64),retailerId:'walmart',itemId:'12345',sellerId:'seller-1',sellerName:'Test seller',variantId:'variant-1',listingOfferId:'offer-1',title:'Milk 1 gallon',productUrl:'https://www.walmart.com/ip/12345',priceCents:399,originalPriceCents:null,currency:'USD',condition:'new',availability:'in-stock',checkedAt:new Date(checkedAt).toISOString(),validUntil:checkedAt+60000});
const request=()=>({key:'unmatched-milk',title:'Milk',itemId:null,sellerId:null,variantId:null,listingOfferId:null,unitPriceCents:null,quantity:3,entrySource:'manual',checkedAt:null,referenceIds:[]});
function matchSecond(checkedAt){
 const old=listing(now-20000),current=listing(checkedAt);
 const first={...prepareProductLine(old,old,now,'matched-milk'),quantity:2};
 const second=request(),basket={version:1,retailer:'walmart',items:[first,second]};
 return replaceCartProductMatch(basket,createCartMatchTarget(second),current,current,now);
}
test('control: same observation matches second plain row and preserves total quantity',()=>{
 const result=matchSecond(now-20000);assert.equal(result.items.length,1);assert.equal(result.items[0].quantity,5);assert.equal(result.items[0].unitPriceCents,399);
});
test('regression: unchanged exact listing reobserved later should match second plain row',()=>{
 const result=matchSecond(now-5000);assert.equal(result.items.length,1);assert.equal(result.items[0].quantity,5);assert.equal(result.items[0].unitPriceCents,399);assert.equal(result.items[0].checkedAt,new Date(now-5000).toISOString());
});

