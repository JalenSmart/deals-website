import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceProductIdentity, validProductIdentity} from '../lib/product-identity.js';
import {parseWalmart, parseSams} from '../lib/retail-parsers.js';
import {parseRei} from '../lib/retail-source-integrity.js';

const expected = {itemId:'123',sellerId:'seller-A',variantId:'variant-A',offerId:'offer-A'};
const base = () => ({__typename:'Product',usItemId:'123',name:'Fixture product',canonicalUrl:'/ip/fixture/123',priceInfo:{linePrice:'$10.00',wasPrice:'$20.00'},availabilityStatusV2:{value:'IN_STOCK'},sellerId:'seller-A',variantId:'variant-A',offerId:'offer-A'});
const retailHtml = (items:unknown[]) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({props:{pageProps:{initialData:{searchResult:{itemStacks:[{meta:{stackType:'DEFAULT',isSponsored:false},items}],paginationV2:{pageProperties:{page:'1',stores:'100'},maxPage:1}},pageMetadata:{location:{storeId:'100',postalCode:'10001',city:'New York',stateOrProvinceCode:'NY'}}}}}})}</script>`;
const reiBase = () => ({prodId:'123',title:'Fixture product',brand:'Fixture',link:'/product/123/fixture',displayPrice:{min:10,max:10,compareAt:20},available:true,sellerId:'seller-A',variantId:'variant-A',offerId:'offer-A'});
const reiHtml = (results:unknown[]) => `<script id="initial-props" type="application/json">${JSON.stringify({ProductSearch:{products:{searchResults:{results,searchRequest:{page:1},pagination:{totalPages:1}}}}})}</script>`;

test('retains exact known identity fields without extra product properties',()=>{
  assert.deepEqual(sourceProductIdentity({...expected,title:'Private ignored text',skus:['unselected']},'123'),expected);
});
test('safe integer scalar identifiers are retained as exact decimal strings',()=>{
  assert.deepEqual(sourceProductIdentity({sellerId:1,variantId:200,offerId:300},123),{itemId:'123',sellerId:'1',variantId:'200',offerId:'300'});
});
test('missing fields remain unknown rather than inferred from display or promotion metadata',()=>{
  assert.deepEqual(sourceProductIdentity({sellerName:'Walmart',variantCriteria:['red'],skus:['variant-A'],promoDiscount:{promoOffer:'not-the-product-offer'},url:'https://example.invalid/?variant=red'},'123'),{itemId:'123'});
});
test('malformed and overlong present identifiers remain unknown',()=>{
  for(const value of [null,undefined,false,{},[],Number.NaN,Number.MAX_SAFE_INTEGER+1,'',' spaced ','a\nb','https://example.invalid/offer','x'.repeat(201)]){
    assert.deepEqual(sourceProductIdentity({sellerId:value,variantId:value,offerId:value},'123'),{itemId:'123'});
  }
  assert.deepEqual(sourceProductIdentity({sellerId:'x'.repeat(81)},'123'),{itemId:'123'});
});
test('inherited and accessor fields cannot fabricate an observed identity',()=>{
  const raw=Object.create({sellerId:'inherited'});
  Object.defineProperty(raw,'variantId',{enumerable:true,get(){throw new Error('Accessor must not execute');}});
  assert.deepEqual(sourceProductIdentity(raw,'123'),{itemId:'123'});
});
test('identity schema accepts the projected public shape and rejects malformed writable shapes',()=>{
  assert.equal(validProductIdentity(expected),true);
  assert.equal(validProductIdentity({itemId:'C123',variantId:'variant_1'}),true);
  for(const value of [null,[],{},{itemId:123},{...expected,unexpected:'extra'},{itemId:'123',offerId:null},{itemId:'123',sellerId:'x'.repeat(81)},{itemId:'123',variantId:'bad id'}])assert.equal(validProductIdentity(value),false);
});

const parsers=[
  {name:'Walmart',product:base,html:retailHtml,parse:(html:string)=>parseWalmart(html)},
  {name:'Sam’s Club',product:base,html:retailHtml,parse:(html:string)=>parseSams(html,1)},
  {name:'REI',product:reiBase,html:reiHtml,parse:(html:string)=>parseRei(html,1)},
];
for(const parser of parsers){
  test(`${parser.name} retains supplied seller, variant and offer identities`,()=>{
    const row=parser.parse(parser.html([parser.product()])).deals[0];
    assert.ok(row);assert.deepEqual(row.productIdentity,expected);
    assert.equal(row.price,10);assert.equal(row.originalPrice,20);
  });
  test(`${parser.name} keeps later variants distinguishable under the same deal ID`,()=>{
    const first=parser.parse(parser.html([parser.product()])).deals[0];
    const second=parser.parse(parser.html([{...parser.product(),sellerId:'seller-B',variantId:'variant-B',offerId:'offer-B'}])).deals[0];
    assert.equal(first.id,second.id);
    assert.notDeepEqual(first.productIdentity,second.productIdentity);
  });
  test(`${parser.name} rejects a same-response conflict differing only in offer identity`,()=>{
    const first=parser.product();
    const batch=parser.parse(parser.html([first,{...first,offerId:'different-offer'}]));
    assert.deepEqual(batch.deals,[]);
    assert.deepEqual(batch.withdraw,[]);
  });
  test(`${parser.name} does not infer identity from unselected SKU arrays`,()=>{
    const product:Record<string,unknown>={...parser.product(),skus:['first','second'],variantCriteria:['red'],availableColors:['red','blue']};
    delete product.sellerId;delete product.variantId;delete product.offerId;
    assert.deepEqual(parser.parse(parser.html([product])).deals[0].productIdentity,{itemId:'123'});
  });
}
