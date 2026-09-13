import test from 'node:test';
import assert from 'node:assert/strict';
const lib=process.env.CART_SCOPE_LIB_URL||new URL('../lib/',import.meta.url).href;
const {evaluateCart,compareAddon}=await import(lib+'cart-engine.ts');
const {cartIdentityMatch}=await import(lib+'cart-identity.ts');
const {cartOfferFromCandidate}=await import(lib+'cart-offers.ts');
const {normalize,restore,emptyCart,catalogListingIdFromReferences}=await import(lib+'cart-state.ts');
const {applyCartEdit}=await import(lib+'cart-edit.ts');
const {compareAddonEstimate}=await import(lib+'addon-estimates.ts');
const A='wm1_'+'a'.repeat(64),B='wm1_'+'b'.repeat(64);
const now=Date.parse('2026-09-13T12:30:00Z'),iso=ms=>new Date(ms).toISOString();
const item=(patch={})=>({key:'a',title:'Product',itemId:'123',unitPriceCents:2000,quantity:1,sellerId:'seller-A',variantId:'v1',listingOfferId:'source-offer-A',catalogListingId:A,...patch});
const offer=(patch={})=>({id:'coupon-a',title:'Example rule',kind:'amount',amountCents:500,mechanism:'other',scope:{kind:'items',itemIds:['123']},maximumEligibleQuantity:1,channel:'any',expiresAt:iso(now+300000),validUntil:now+60000,sourceUrl:'https://www.walmart.com/ip/123',verified:false,origin:'source',catalogListingId:A,...patch});
const input=(items,offers,at=now)=>({items,offers,shopper:{channel:'shipping',beforeCharges:{shippingCents:0,taxCents:0,feesCents:0}},now:iso(at)});
const candidate=(patch={})=>({id:'walmart-123:source-candidate:a',candidateId:'a',dealId:'walmart-123',source:'walmart',retailerId:'walmart',retailer:'Walmart',title:'Product',category:'home',price:20,currency:'USD',checkedAt:iso(now-1000),expiresAt:null,validUntil:now+60000,code:null,label:'Conditional savings',requirements:[],scope:'deal',evidence:'needs-verification',origin:'source-candidate',offerType:'text',value:null,additionalSavingCents:500,sourceLabel:'Listing',productIdentity:{itemId:'123'},catalogListingId:A,...patch});
const stored=(patch={})=>({key:'line-a',title:'Product',itemId:'123',sellerId:'seller-A',variantId:'v1',listingOfferId:'source-offer-A',unitPriceCents:2000,quantity:1,entrySource:'catalog',checkedAt:iso(now-1000),referenceIds:[A],...patch});

test('exact scope only allocates to selected listing when the same item has another seller',()=>{
  const result=evaluateCart(input([item(),item({key:'b',sellerId:'seller-B',listingOfferId:'source-offer-B',catalogListingId:B,unitPriceCents:100})],[offer({verified:true})]));
  assert.equal(result.bestVerifiedPlan.discountCents,500);
  assert.deepEqual(result.bestVerifiedPlan.allocations,[{offerId:'coupon-a',itemKey:'a',cents:500}]);
});
test('same-item unknown retailer identities remain separated by their internal listing scope',()=>{
  const a=item({sellerId:undefined,variantId:undefined,listingOfferId:undefined});
  const result=evaluateCart(input([a,{...a,key:'b',catalogListingId:B,unitPriceCents:100}],[offer({verified:true})]));
  assert.deepEqual(result.bestVerifiedPlan.allocations,[{offerId:'coupon-a',itemKey:'a',cents:500}]);
});
test('known seller, variant and source-offer contradictions win even when the catalog scope matches',()=>{
  for(const field of ['sellerId','variantId','listingOfferId']){
    const result=evaluateCart(input([item()],[offer({[field]:'different'})]));
    assert.equal(result.offerAssessments[0].status,'ineligible');assert.equal(result.offerAssessments[0].potentialSavingCents,null);
  }
});
test('scoped source coupon has no computed amount on an item-only manual line',()=>{
  const result=evaluateCart(input([item({catalogListingId:undefined})],[offer()]));
  assert.equal(result.offerAssessments[0].status,'needs_verification');assert.equal(result.offerAssessments[0].potentialSavingCents,null);
  assert.match(result.offerAssessments[0].requirements.join(' '),/saved catalog listing/);
});
test('legacy unscoped source coupon still works for an item-only line, but cannot cross into a scoped catalog line',()=>{
  const selected=offer({catalogListingId:undefined});
  assert.equal(evaluateCart(input([item({catalogListingId:undefined})],[selected])).offerAssessments[0].potentialSavingCents,500);
  assert.equal(evaluateCart(input([item()],[selected])).offerAssessments[0].potentialSavingCents,null);
  assert.equal(evaluateCart(input([item()],[selected])).bestVerifiedPlan.discountCents,0);
});
test('explicit manual coupon ignores catalog provenance but preserves explicit retailer restrictions',()=>{
  const selected=offer({origin:'manual',catalogListingId:undefined});
  assert.equal(evaluateCart(input([item()],[selected])).offerAssessments[0].potentialSavingCents,500);
  assert.equal(evaluateCart(input([item()],[{...selected,sellerId:'another-seller'}])).offerAssessments[0].status,'ineligible');
  const basket=offer({origin:'manual',catalogListingId:undefined,scope:{kind:'cart'}});
  assert.equal(evaluateCart(input([item(),item({key:'b',catalogListingId:B})],[basket])).offerAssessments[0].potentialSavingCents,500);
});
test('source mapper retains explicit scope, real source identity and evidence deadline without inventing source IDs',()=>{
  const source=cartOfferFromCandidate(candidate(),now);assert.equal(source.catalogListingId,A);assert.equal(source.origin,'source');assert.equal(source.validUntil,now+60000);assert.equal(source.listingOfferId,undefined);assert.equal(source.verified,false);assert.equal(source.expiresAt,null);
  const legacy=cartOfferFromCandidate(candidate({catalogListingId:undefined}),now);assert.ok(legacy);assert.equal(legacy.catalogListingId,undefined);
  assert.equal(cartOfferFromCandidate(candidate({catalogListingId:'wm1_bad'}),now),null);
});
test('mapped source coupon expires in the actual engine even without a new API page',()=>{
  const source=cartOfferFromCandidate(candidate(),now);const expired=evaluateCart(input([item()],[source],now+60000));
  assert.equal(expired.offerAssessments[0].status,'ineligible');assert.equal(expired.offerAssessments[0].potentialSavingCents,null);assert.match(expired.offerAssessments[0].requirements.join(' '),/evidence has expired/);
  const end=offer({expiresAt:iso(now)});assert.equal(evaluateCart(input([item()],[end])).offerAssessments[0].status,'ineligible');
});
test('expired source evidence cannot become a conditional addon amount through unresolved-identity handling',()=>{
  const expired=offer({validUntil:now});
  const result=compareAddonEstimate(input([item({catalogListingId:undefined})],[expired]),item({key:'extra',catalogListingId:B}));
  assert.equal(result.immediateOffers[0].before.status,'ineligible');assert.equal(result.immediateOffers[0].after.status,'ineligible');
  assert.equal(result.before.discountCents,0);assert.equal(result.after.discountCents,0);
});
test('saved scope round-trips through references and survives price edits, while a rename clears it',()=>{
  const restored=restore(JSON.stringify({...emptyCart(),items:[stored()]}),{now});assert.equal(restored.ok,true);
  const line=restored.value.items[0];assert.equal(catalogListingIdFromReferences(line.referenceIds),A);assert.equal(line.listingOfferId,'source-offer-A');
  const price=applyCartEdit(line,{title:line.title,unitPriceCents:1500,quantity:1});assert.equal(price.entrySource,'manual');assert.equal(catalogListingIdFromReferences(price.referenceIds),A);
  const rename=applyCartEdit(line,{title:'Different product',unitPriceCents:1500,quantity:1});assert.equal(catalogListingIdFromReferences(rename.referenceIds),undefined);
});
test('normalization refuses malformed/ambiguous scopes and does not merge distinct scopes with the same source tuple',()=>{
  for(const referenceIds of [[A,B],['wm1_bad'],['wm1_'+'A'.repeat(64)]])assert.equal(normalize({...emptyCart(),items:[stored({referenceIds})]},{now}).ok,false);
  const two=normalize({...emptyCart(),items:[stored(),stored({key:'b',referenceIds:[B]})]},{now});assert.equal(two.ok,true);assert.equal(two.value.items.length,2);
  const knownUnknown=normalize({...emptyCart(),items:[stored(),stored({key:'b',referenceIds:[]})]},{now});assert.equal(knownUnknown.ok,true);assert.equal(knownUnknown.value.items.length,2);
  const same=normalize({...emptyCart(),items:[stored(),stored({key:'b'})]},{now});assert.equal(same.ok,true);assert.equal(same.value.items.length,1);assert.equal(same.value.items[0].quantity,2);
});
test('malformed engine scope, origin and evidence deadline fail before calculations',()=>{
  for(const scope of ['wm1_bad','wm1_'+'A'.repeat(64),A+'x',null,42]){
    assert.throws(()=>evaluateCart(input([item({catalogListingId:scope})],[offer()])));
    assert.throws(()=>evaluateCart(input([item()],[offer({catalogListingId:scope})])));
  }
  for(const validUntil of [NaN,Infinity,0,-1,1.1,'123'])assert.throws(()=>evaluateCart(input([item()],[offer({validUntil})])));
  assert.throws(()=>evaluateCart(input([item()],[offer({origin:'untrusted-origin'})])));
});
test('swapping only the saved listing scope is a changed basket in actual addon comparison',()=>{
  const base=input([item()],[]);const changed={...base,items:[{...base.items[0],catalogListingId:B},item({key:'extra',itemId:'456',unitPriceCents:0})]};
  const result=compareAddon(base,changed);assert.equal(result.status,'original_items_changed');assert.equal(result.netImmediateBenefitCents,null);
});
test('known scope contradiction wins over a missing seller; missing scope never implies equality',()=>{
  assert.equal(cartIdentityMatch({catalogListingId:B},{catalogListingId:A,sellerId:'A'}),'mismatch');
  assert.equal(cartIdentityMatch({catalogListingId:A},{}),'unknown');assert.equal(cartIdentityMatch({}, {catalogListingId:A}),'unknown');
  assert.equal(cartIdentityMatch({catalogListingId:A},{origin:'manual'}),'match');
});
