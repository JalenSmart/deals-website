import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.SITE_DIR||fileURLToPath(new URL('../',import.meta.url));
const source=process.env.CART_CONDITIONS_SOURCE||site;
const get=async name=>import(pathToFileURL(path.join(source,'lib',name+'.ts')).href);
const {normalizePriceConditions,priceConditionNotes}=await get('cart-price-conditions');
const {validateProduct,prepareProductLine}=await get('product-selection');
const {normalize,restore,emptyCart}=await get('cart-state');
const {applyCartEdit}=await get('cart-edit');
const {addonItem}=await get('addon-draft');
const {evaluateCart,compareAddon}=await get('cart-engine');
const {compareAddonEstimate}=await get('addon-estimates');
const NOW=Date.parse('2026-09-13T12:00:00Z'),id='wm1_'+'a'.repeat(64),iso=offset=>new Date(NOW+offset).toISOString();
const qualifiers=()=>({condition:'used',membershipRequired:true,priceContext:'source-location',sourceLocation:{postalCode:'01001',city:'Agawam',state:'MA',storeId:'100'}});
const product=(patch={})=>({id,retailerId:'walmart',itemId:'123',sellerId:'seller-A',sellerName:'Example seller',variantId:'blue',listingOfferId:'offer-A',title:'Example television',productUrl:'https://www.walmart.com/ip/123',priceCents:5000,originalPriceCents:7000,currency:'USD',availability:'unknown',checkedAt:iso(-1000),validUntil:NOW+60000,...qualifiers(),...patch});
const stored=()=>prepareProductLine(product(),product(),NOW,'line-A');
const input=items=>({items,offers:[],shopper:{channel:'shipping',beforeCharges:{shippingCents:0,taxCents:0,feesCents:0}},now:iso(0)});
const engineItem=()=>({key:'line-A',title:'Example television',itemId:'123',sellerId:'seller-A',variantId:'blue',listingOfferId:'offer-A',catalogListingId:id,quantity:1,unitPriceCents:5000,priceVerified:false,priceConditions:qualifiers()});
test('selected product retains validated condition, membership and location as independent evidence',()=>{
 const row=product(),line=prepareProductLine(row,row,NOW,'line-A');assert.deepEqual(line.priceConditions,qualifiers());assert.equal(line.unitPriceCents,5000);assert.deepEqual(line.referenceIds,[id]);row.sourceLocation.city='Changed';assert.equal(line.priceConditions.sourceLocation.city,'Agawam');assert.ok(Object.isFrozen(line.priceConditions));assert.ok(Object.isFrozen(line.priceConditions.sourceLocation));
});
test('malformed product qualifiers are rejected before cart creation',()=>{
 for(const patch of [{membershipRequired:'false'},{membershipRequired:null},{priceContext:'in-stock'},{sourceLocation:[]},{sourceLocation:{postalCode:'123'}},{sourceLocation:{city:'x'.repeat(121)}},{sourceLocation:{state:'MA\n'}},{sourceLocation:{address:'not accepted'}},{sourceLocation:{storeId:42}}])assert.throws(()=>validateProduct(product(patch),NOW),JSON.stringify(patch));
});
test('normalization rejects untrusted nested accessors without executing them',()=>{
 let reads=0;const conditions={};Object.defineProperty(conditions,'membershipRequired',{get(){reads++;return true;},enumerable:true});assert.throws(()=>normalizePriceConditions(conditions));assert.equal(reads,0);
});
test('legacy carts restore unchanged while qualified carts round-trip their metadata',()=>{
 const line=stored(),old={...line};delete old.priceConditions;const legacy=restore(JSON.stringify({...emptyCart(),items:[old]}),{now:NOW});assert.equal(legacy.ok,true);assert.equal(legacy.value.items[0].priceConditions,undefined);
 const restored=restore(JSON.stringify({...emptyCart(),items:[line]}),{now:NOW});assert.equal(restored.ok,true);assert.deepEqual(restored.value.items[0].priceConditions,qualifiers());
});
test('conflicting qualification metadata cannot be silently merged under the same exact listing',()=>{
 const line=stored();for(const priceConditions of [undefined,{...qualifiers(),membershipRequired:false},{...qualifiers(),condition:'new'},{...qualifiers(),sourceLocation:{postalCode:'90210'}}]){const result=normalize({...emptyCart(),items:[line,{...line,key:'line-B',priceConditions}]},{now:NOW});assert.equal(result.ok,false);assert.equal(result.errors[0].code,'conflicting_duplicate');}
 const same=normalize({...emptyCart(),items:[line,{...line,key:'line-B',quantity:2,priceConditions:{sourceLocation:{storeId:'100',state:'MA',city:'Agawam',postalCode:'01001'},priceContext:'source-location',membershipRequired:true,condition:'used'}}]},{now:NOW});assert.equal(same.ok,true);assert.equal(same.value.items[0].quantity,3);
});
test('quantity and price edits retain known listing conditions while renames detach them',()=>{
 const line=stored();for(const patch of [{title:line.title,quantity:2,unitPriceCents:5000},{title:line.title,quantity:1,unitPriceCents:4500}]){const next=applyCartEdit(line,patch);assert.deepEqual(next.priceConditions,qualifiers());assert.deepEqual(next.referenceIds,[id]);}
 const renamed=applyCartEdit(line,{title:'Different television',quantity:1,unitPriceCents:5000});assert.equal(renamed.priceConditions,undefined);assert.deepEqual(renamed.referenceIds,[]);assert.equal(line.priceConditions.membershipRequired,true);
});
test('same-item extra preview preserves conditions and identity; a different item clears both',()=>{
 const preset={token:'preview',item:engineItem(),productUrl:'https://www.walmart.com/ip/123',validUntil:NOW+60000};const draft={title:preset.item.title,price:'45.00',quantity:'2',product:'123'};
 const same=addonItem(draft,'extra',preset);assert.deepEqual(same.priceConditions,qualifiers());assert.equal(same.catalogListingId,id);assert.equal(same.unitPriceCents,4500);
 const renamed=addonItem({...draft,title:'Different item'},'extra',preset);assert.equal(renamed.priceConditions,undefined);assert.equal(renamed.catalogListingId,undefined);const different=addonItem({...draft,product:'456'},'extra',preset);assert.equal(different.priceConditions,undefined);assert.equal(different.catalogListingId,undefined);
});
test('qualifications add readable warnings without changing independent item-price arithmetic',()=>{
 const qualified=engineItem(),plain={...qualified};delete plain.priceConditions;const before=evaluateCart(input([plain])),after=evaluateCart(input([qualified]));assert.deepEqual(after.bestVerifiedPlan,before.bestVerifiedPlan);assert.equal(after.subtotalCents,before.subtotalCents);assert.match(after.notes.join(' '),/requires membership/);assert.match(after.notes.join(' '),/01001/);assert.match(after.notes.join(' '),/used condition/);
 const comparison=compareAddonEstimate(input([plain]),{...qualified,key:'extra',itemId:'456'});assert.equal(comparison.netMerchandiseBenefitCents,-5000);assert.match(comparison.requirements.join(' '),/requires membership/);assert.match(comparison.requirements.join(' '),/chosen store/);
});
test('known qualifications cannot change in-place between compared baseline baskets',()=>{
 const baseline=input([engineItem()]),candidate=structuredClone(baseline);candidate.items[0].priceConditions.membershipRequired=false;candidate.items.push({...engineItem(),key:'extra',itemId:'456'});const result=compareAddon(baseline,candidate);assert.equal(result.shouldRecommend,false);assert.equal(result.netImmediateBenefitCents,null);
});
test('missing membership/location never invents customer eligibility or nearby stock',()=>{
 assert.deepEqual(priceConditionNotes(undefined),[]);assert.deepEqual(priceConditionNotes({condition:'new',membershipRequired:false}),[]);assert.match(priceConditionNotes({priceContext:'source-location'}).join(' '),/exact area was not supplied/);assert.ok(!priceConditionNotes(qualifiers()).join(' ').includes('in stock'));
});
