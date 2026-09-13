import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.SITE_DIR||fileURLToPath(new URL('../',import.meta.url)),source=process.env.CART_PROVENANCE_SOURCE||site;
const load=name=>import(pathToFileURL(path.join(source,'lib',name+'.ts')).href);
const {prepareAddonCartLine}=await load('addon-provenance'),{addonItem}=await load('addon-draft'),{normalize,emptyCart}=await load('cart-state');
const NOW=Date.parse('2026-09-13T12:00:00Z'),checkedAt=new Date(NOW-60000).toISOString(),scope='wm1_'+'a'.repeat(64);
const conditions={condition:'used',membershipRequired:true,priceContext:'source-location',sourceLocation:{postalCode:'01001'}};
const preset=(patch={})=>({token:'current-preview-token',checkedAt,validUntil:NOW+60000,productUrl:'https://www.walmart.com/ip/123',item:{key:'source-key',title:'Saved monitor',itemId:'123',sellerId:'seller-A',variantId:'blue',listingOfferId:'offer-A',catalogListingId:scope,quantity:1,unitPriceCents:5000,priceVerified:false,priceConditions:conditions},...patch});
const draft={title:'Saved monitor',price:'50',quantity:'1',product:'123'};
const accept=(item,sourcePreset=preset(),token=sourcePreset?.token,now=NOW)=>prepareAddonCartLine(item,'accepted-line',now,sourcePreset,token);
function manual(line){assert.equal(line.entrySource,'manual');assert.equal(line.checkedAt,null);}
test('unchanged saved preview preserves original checked time and exact listing provenance',()=>{
 const p=preset(),item=addonItem(draft,'extra',p),line=accept(item,p);assert.equal(line.entrySource,'catalog');assert.equal(line.checkedAt,checkedAt);assert.deepEqual(line.referenceIds,[scope]);assert.deepEqual(line.priceConditions,conditions);assert.equal(item.priceVerified,false);
 const saved=normalize({...emptyCart(),items:[line]},{now:NOW});assert.equal(saved.ok,true);assert.equal(saved.value.items[0].checkedAt,checkedAt);
});
test('quantity-only changes preserve observation provenance without changing unit-price certainty',()=>{
 const p=preset(),item=addonItem({...draft,quantity:'3'},'extra',p),line=accept(item,p);assert.equal(line.quantity,3);assert.equal(line.entrySource,'catalog');assert.equal(line.unitPriceCents,5000);assert.equal(item.priceVerified,false);
});
test('missing, revoked and replaced tokens cannot promote a retained listing scope to observed provenance',()=>{
 const p=preset(),item=addonItem(draft,'extra',p);for(const token of [undefined,null,'','old-token'])manual(prepareAddonCartLine(item,'accepted-line',NOW,p,token));manual(accept(item,null));manual(accept(item,preset({token:'replacement-token'}),p.token));
});
test('repriced, renamed, different item/seller/variant/offer and different catalog scope stay manual',()=>{
 const p=preset(),base=addonItem(draft,'extra',p);for(const patch of [{unitPriceCents:4500},{unitPriceCents:null},{title:'Another monitor'},{itemId:'456'},{sellerId:'seller-B'},{variantId:'red'},{listingOfferId:'offer-B'},{catalogListingId:'wm1_'+'b'.repeat(64)}])manual(accept({...base,...patch},p));
 const changed=accept({...base,unitPriceCents:4500},p);assert.deepEqual(changed.referenceIds,[scope]);assert.deepEqual(changed.priceConditions,conditions);
});
test('exact expiry boundary, stale, future, impossible or missing observation times cannot claim provenance',()=>{
 const item=addonItem(draft,'extra',preset());for(const patch of [{validUntil:NOW},{validUntil:NOW-1},{checkedAt:new Date(NOW+1).toISOString()},{checkedAt:'2026-02-30T12:00:00Z'},{checkedAt:undefined},{checkedAt:'yesterday'},{validUntil:NOW+3600001},{validUntil:NaN}])manual(accept(item,preset(patch)));assert.equal(accept(item,preset({validUntil:NOW+1})).entrySource,'catalog');
});
test('unknown observed seller/variant values match only unchanged unknown values',()=>{
 const original=preset(),p={...original,item:{...original.item,sellerId:undefined,variantId:undefined,listingOfferId:undefined}},item=addonItem(draft,'extra',p);assert.equal(accept(item,p).entrySource,'catalog');manual(accept({...item,sellerId:'invented'},p));
});
test('changed qualifications or inconsistent source URL do not retain observed provenance',()=>{
 const p=preset(),item=addonItem(draft,'extra',p);manual(accept({...item,priceConditions:{...conditions,membershipRequired:false}},p));manual(accept(item,preset({productUrl:'https://www.walmart.com/ip/456'})));manual(accept(item,preset({productUrl:'https://example.test/123'})));
});
test('manual preview and old presets without source timestamp remain compatible and unverified',()=>{
 const item=addonItem({...draft,product:''},'extra',null);manual(accept(item,null));assert.equal(item.priceVerified,false);const p=preset({checkedAt:undefined});manual(accept(addonItem(draft,'extra',p),p));
});
