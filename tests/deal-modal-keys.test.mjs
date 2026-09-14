import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.PRICE_DEALS_SITE||path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
process.env.PRICE_DEALS_SITE=site;
const {compile,reactHarness,fakeClock,browser,find}=await import(pathToFileURL(path.join(site,'tests/v25-ux-harness.mjs')));
const epoch=Date.parse('2026-09-14T01:00:00Z');

test('actual publisher deal modal has unique role keys stable through clock rerenders and reset for another deal',async()=>{
 const h=reactHarness(),clock=fakeClock();
 const makeDeal=suffix=>({id:'dealnews-newegg-'+suffix.repeat(64),title:'Publisher offer '+suffix,retailer:'Newegg',retailerId:'newegg',source:'dealnews-newegg',category:'electronics',condition:'unknown',availability:'unknown',price:29.99,originalPrice:null,discount:null,currency:'USD',image:'',firstSeen:new Date(epoch).toISOString(),lastChecked:new Date(epoch).toISOString(),availableAt:null,endsAt:null,validUntil:epoch+60000,reference:'',note:null,coupon:null,couponText:null,publisherOffer:{publisher:'DealNews',title:'Publisher offer '+suffix,url:'https://www.dealnews.com/123.html?iref=rss',descriptionHtml:'<p>Original offer conditions.</p>',publishedAt:new Date(epoch).toISOString(),observedAt:new Date(epoch).toISOString(),expiresAt:null}});
 const a=makeDeal('a'),b=makeDeal('b'),deals=[a,b],page=browser('https://example.test/?deal='+a.id);
 class ClockDate extends Date{static now(){return epoch+clock.now;}}
 const globals={...page.globals,...clock.globals,Date:ClockDate};
 const catalog=compile('lib/catalog.ts'),stores=compile('lib/stores.ts'),filters=compile('lib/explorer-filters.ts',{'./catalog':catalog});
 const filterHook=compile('app/use-explorer-filters.ts',{'react':h.react,'../lib/explorer-filters':filters},globals);
 const summary={totalCurrent:2,categories:[],retailers:[{id:'newegg',name:'Newegg',count:2}],localZipCounts:[],sources:[{id:'dealnews-newegg',state:'live',count:2}],updatedAt:new Date(epoch).toISOString(),scanning:false};
 const feed={data:{summary,totalMatching:2,highlights:[]},results:deals,loading:false,pending:false,loadingMore:false,error:null,refresh(){},loadMore(){},read(){return this;}};
 const dependencies={'react':h.react,'lucide-react':new Proxy({},{get:(_,key)=>String(key)}),'./use-explorer-filters':filterHook,'../lib/explorer-filters':filters,'../lib/catalog':catalog,'../lib/stores':stores,'../lib/account-request':{accountRequest:async()=>({configured:false,account:null})},'../lib/deal-links':compile('lib/deal-links.ts'),'../lib/deal-freshness':compile('lib/deal-freshness.ts'),'../lib/product-search':{productLinkKey:()=>null},'./use-saved-finds':{useSavedFinds:()=>({state:{items:[]}})},'./use-paged-feed':{usePagedFeed:()=>feed},'./use-deal-detail':{useDealDetail:id=>({deal:deals.find(row=>row.id===id)||null,history:null,loading:false,error:'',retry(){}})},'./use-deal-tools':{useDealTools(){}},'../lib/deal-tool-results':{projectDealToolResults(){}},'../lib/images':{imageCandidates:()=>[]},'./product-photo':{ProductPhoto:'ProductPhoto'},'./shopping-filter-panel':{ShoppingFilterPanel:'ShoppingFilterPanel',ProductShoppingDetails:'ProductShoppingDetails'}};
 for(const name of ['account-setup','nearby-stores','store-directory','alert-setup','modal','spotlight-carousel','coupon-breakdown','deal-share','price-history','site-info-links','filter-share','source-freshness','saved-finds','offer-identity','offer-qualifiers'])dependencies['./'+name]={default:name,SaveFindButton:'SaveFindButton'};
 const source=process.env.DEAL_EXPLORER_SOURCE?path.relative(site,process.env.DEAL_EXPLORER_SOURCE):'app/deal-explorer.tsx';
 const component=compile(source,dependencies,globals);h.render(()=>component.default());
 const keys=()=>{
  const details=find(h.view,node=>node.props?.className==='modal-details');assert.ok(details);
  const children=details.props.children.filter(child=>child&&typeof child==='object');
  const explicit=children.filter(child=>child.key!==null&&child.key!==undefined).map(child=>child.key);
  assert.equal(new Set(explicit).size,explicit.length,'Direct modal siblings must have unique keys');
  const share=children.filter(child=>child.type==='deal-share'),identity=children.filter(child=>child.type==='offer-identity');
  assert.equal(share.length,1);assert.equal(identity.length,1);
  assert.equal(typeof share[0].key,'string');assert.equal(typeof identity[0].key,'string');
  return{share:share[0].key,identity:identity[0].key};
 };
 try{
  const first=keys();assert.equal(a.originalPrice,null);
  await clock.advance(5000,()=>h.settle());assert.deepEqual(keys(),first);
  find(h.view,node=>node.type==='button'&&node.props['aria-label']===`Details for ${b.title}`).props.onClick();h.render();
  assert.equal(new URL(page.location.href).searchParams.get('deal'),b.id);
  const next=keys();assert.notEqual(next.share,first.share);assert.notEqual(next.identity,first.identity);
  await clock.advance(1000,()=>h.settle());assert.deepEqual(keys(),next);
 }finally{h.unmount();}
});
