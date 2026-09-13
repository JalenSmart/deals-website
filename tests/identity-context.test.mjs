import test from 'node:test';
import assert from 'node:assert/strict';
const mod=path=>import(new URL('../'+path,import.meta.url));
const {offerIdentity}=await mod('lib/offer-identity.ts');
const {compile,reactHarness,deferred,find,textOf}=await mod('tests/v25-ux-harness.mjs');
const {createFeedEngine}=await mod('lib/feed-query.ts');
const {feedQueryKey,feedQueryParams}=await mod('lib/feed-coordinator.ts');
const {categoryIds}=await mod('lib/catalog.ts');
const {bestCouponPlan}=await mod('lib/coupons.ts');
const {defaultExplorerFilters,readExplorerFilters,writeExplorerFilters}=await mod('lib/explorer-filters.ts');
const now=Date.parse('2026-09-13T18:00:00Z');
const deal=(patch={})=>({id:'walmart-123',source:'walmart',retailerId:'walmart',retailer:'Walmart',title:'Synthetic item',url:'https://www.walmart.com/ip/123',category:'home',price:10,originalPrice:20,currency:'USD',discount:50,condition:'unknown',availability:'unknown',image:'',firstSeen:new Date(now-1000).toISOString(),lastChecked:new Date(now-1000).toISOString(),endsAt:null,availableAt:null,coupon:null,note:null,reference:'Source reference',validUntil:now+60000,productIdentity:{itemId:'123',sellerId:'Seller-A'},...patch});

test('malformed numeric source item ID cannot crash an otherwise browsable detail',()=>{
  let result;assert.doesNotThrow(()=>{result=offerIdentity(deal({productIdentity:{itemId:123}}));});
  assert.equal(result.conflict,true);
});

test('known listing ID and canonical product URL disagreement is reported without explicit itemId',()=>{
  const result=offerIdentity(deal({id:'walmart-999',productIdentity:undefined}));
  assert.equal(result.conflict,true);
  assert(!result.fields.some(field=>field.label==='Product ID'));
});

test('valid opaque IDs preserve case and do not become source display names',()=>{
  const result=offerIdentity(deal({productIdentity:{itemId:'123',sellerId:'sellerABC',variantId:'Variant:AbC-2',offerId:'offer.XYz'}}));
  assert.equal(result.conflict,false);
  assert.equal(result.fields.find(field=>field.label==='Seller ID').value,'sellerABC');
  assert.equal(result.fields.find(field=>field.label==='Variant ID').value,'Variant:AbC-2');
});

test('clipboard failure keeps a selectable exact identifier and no late write survives unmount',async()=>{
 const h=reactHarness(),pending=deferred();let fail=true;
 const module=compile('app/offer-identity.tsx',{'react':h.react,'lucide-react':{Copy:'Copy',Check:'Check'},'../lib/offer-identity':{offerIdentity}},{navigator:{clipboard:{writeText:()=>fail?Promise.reject(new Error('Denied')):pending.promise}}});
 h.render(()=>module.default({deal:deal()}));await find(h.view,node=>node.props?.['aria-label']==='Copy Seller ID').props.onClick();await h.settle();
 assert.match(textOf(h.view),/Select the identifier below/);assert.equal(find(h.view,node=>node.props?.['aria-label']==='Seller ID').props.value,'Seller-A');
 fail=false;const copy=find(h.view,node=>node.props?.['aria-label']==='Copy Seller ID').props.onClick();h.unmount();pending.resolve();await copy;assert.equal(h.writesAfterUnmount,0);
});

test('pending clipboard success does not mark refreshed same-ID seller as copied',async()=>{
  const h=reactHarness(),pending=deferred(),writes=[];
  const module=compile('app/offer-identity.tsx',{'react':h.react,'lucide-react':{Copy:'Copy',Check:'Check'},'../lib/offer-identity':{offerIdentity}},{navigator:{clipboard:{writeText:value=>{writes.push(value);return pending.promise;}}}});
  let current=deal();h.render(()=>module.default({deal:current}));
  const action=find(h.view,node=>node.props?.['aria-label']==='Copy Seller ID').props.onClick();
  current=deal({productIdentity:{itemId:'123',sellerId:'Seller-B'}});h.render();
  assert.equal(find(h.view,node=>node.props?.['aria-label']==='Seller ID').props.value,'Seller-B');
  pending.resolve();await action;await h.settle();
  assert.deepEqual(writes,['Seller-A']);
  assert.notEqual(textOf(find(h.view,node=>node.props?.role==='status')),'Seller ID copied.');
  assert.notEqual(find(h.view,node=>node.props?.['aria-label']==='Copy Seller ID').props.children.type,'Check');
  h.unmount();
});

test('explicit all and omitted context use one canonical feed query; distinct contexts differ',()=>{
  const engine=createFeedEngine({categoryIds,bestCouponPlan});
  const omitted=engine.normalizeQuery(),all=engine.normalizeQuery({priceContext:'all'});
  assert.deepEqual(omitted,all);assert.equal(feedQueryKey(omitted),feedQueryKey({...all,priceContext:'all'}));
  assert.notEqual(feedQueryKey({...all,priceContext:'source-location'}),feedQueryKey({...all,priceContext:'warehouse-advertised'}));
  assert.equal(feedQueryParams({...all,priceContext:'unspecified'}).get('priceContext'),'unspecified');
  for(const context of ['all','online-advertised','warehouse-advertised','source-location','unspecified']){
    const written=writeExplorerFilters(new URL('https://example.test/?deal=foo'),{...defaultExplorerFilters,priceContext:context});
    assert.equal(readExplorerFilters(written.search).priceContext,context);assert.equal(written.searchParams.get('deal'),'foo');
  }
});

test('a valid zero-result context remains zero while catalog totals remain source-wide',()=>{
  const engine=createFeedEngine({categoryIds,bestCouponPlan}),items=[deal({id:'one',priceContext:'online-advertised'}),deal({id:'two',priceContext:undefined})];
  const prepared=engine.prepareCatalog({deals:items,sources:[],updatedAt:new Date(now).toISOString(),scanning:false},{revision:'context-audit',asOf:now,storageExpiresAt:new Map(items.map(item=>[item.id,item.validUntil]))});
  const snapshot=engine.createQuerySnapshot(prepared,{priceContext:'warehouse-advertised'},{id:'context-audit'});
  const result=engine.page(snapshot,{now});assert.equal(result.ok,true);assert.equal(result.totalMatching,0);assert.equal(result.results.length,0);assert.equal(result.highlights.length,0);assert.equal(result.nextCursor,null);assert.equal(result.summary.totalCurrent,2);
});
