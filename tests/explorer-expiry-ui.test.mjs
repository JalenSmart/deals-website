import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const site=process.env.PRICE_DEALS_SITE||process.cwd();
const shared=await import(pathToFileURL(path.join(site,'tests/v25-ux-harness.mjs')));
const {reactHarness,fakeClock,browser,find,textOf,nodes}=shared;
const compile=(file,deps={},globals={})=>shared.compile(path.relative(shared.site,path.resolve(site,file)),deps,globals);
const modulePath=process.env.EXPLORER_MODULE||path.join(site,'app/deal-explorer.tsx');
const epoch=Date.parse('2026-09-14T03:00:00Z');
const row=(id,validUntil)=>({id,source:'fixture',retailer:'Example Store',retailerId:'example-store',title:'Example '+id,category:'electronics',price:10,originalPrice:20,currency:'USD',discount:50,image:'',condition:'new',availability:'unknown',firstSeen:new Date(epoch-5000).toISOString(),lastChecked:new Date(epoch).toISOString(),endsAt:null,coupon:null,couponText:null,filterPrice:10,filterDiscount:50,filterOriginalPrice:20,filterSavings:10,validUntil});
function page({expiresAt=epoch+1000,rows=[row('one',expiresAt)],total=9512,nextCursor='next-page'}={}){
 const summary={totalCurrent:9512,categories:[{id:'all',count:9512},{id:'electronics',count:9512}],retailers:[{id:'example-store',name:'Example Store',count:9512}],localZipCounts:[],sources:[{id:'fixture',name:'Example source',state:'live',count:9512,checkedAt:new Date(epoch).toISOString(),message:'Saved source metadata'}],updatedAt:new Date(epoch).toISOString(),scanning:false};
 return{ok:true,snapshot:{id:'snapshot',revision:'revision',asOf:epoch,expiresAt,hasNewerRevision:false},summary,totalMatching:total,results:rows,highlights:[],offset:0,nextCursor,personalized:false};
}
function explorer({data=page(),pending=false,error=null,url='https://example.test/'}={}){
 const h=reactHarness(),clock=fakeClock(),b=browser(url);let refreshes=0;
 class ClockDate extends Date{static now(){return epoch+clock.now;}}
 const globals={...b.globals,...clock.globals,Date:ClockDate,AbortSignal,DOMException,Headers,Response,TextDecoder,TextEncoder,ReadableStream};
 const catalog=compile('lib/catalog.ts'),stores=compile('lib/stores.ts'),filters=compile('lib/explorer-filters.ts',{'./catalog':catalog});
 const filterHook=compile('app/use-explorer-filters.ts',{'react':h.react,'../lib/explorer-filters':filters},globals);
 const feed={data,results:data?.results||[],loading:!data&&pending,pending,loadingMore:false,error,refresh(){refreshes++;},loadMore(){}};
 const deps={'react':h.react,'lucide-react':new Proxy({},{get:(_t,key)=>key}),'./use-explorer-filters':filterHook,'../lib/explorer-filters':filters,'../lib/catalog':catalog,'../lib/stores':stores,
 '../lib/account-request':{accountRequest:async()=>({account:null})},'../lib/deal-links':compile('lib/deal-links.ts'),'../lib/deal-freshness':compile('lib/deal-freshness.ts'),'../lib/product-search':{productLinkKey:()=>null},
 './use-saved-finds':{useSavedFinds:()=>({state:{items:[]}})},'./use-paged-feed':{usePagedFeed:()=>feed},'./use-deal-detail':{useDealDetail:()=>({deal:null,history:null,loading:false,error:'',retry(){}})},'./use-deal-tools':{useDealTools(){}},'../lib/deal-tool-results':{projectDealToolResults(){}},'../lib/images':{imageCandidates:()=>[]},'./product-photo':{ProductPhoto:'ProductPhoto'},'./shopping-filter-panel':{ShoppingFilterPanel:'ShoppingFilterPanel',ProductShoppingDetails:'ProductShoppingDetails'}};
 for(const name of ['account-setup','nearby-stores','store-directory','alert-setup','modal','spotlight-carousel','coupon-breakdown','deal-share','price-history','site-info-links','filter-share','source-freshness','saved-finds','offer-identity','offer-qualifiers'])deps['./'+name]={default:name,SaveFindButton:'SaveFindButton'};
 const module=compile(modulePath,deps,globals);h.render(()=>module.default());
 return{h,clock,feed,get refreshes(){return refreshes;},render:()=>h.render(),tick:ms=>clock.advance(ms,()=>h.settle()),unmount:()=>h.unmount(),setData(value){feed.data=value;feed.results=value?.results||[];h.render();}};
}
const byClass=(f,name)=>find(f.h.view,node=>node.props?.className===name);
const button=(f,label)=>find(f.h.view,node=>node.type==='button'&&textOf(node)===label);
const cards=f=>[...nodes(f.h.view)].filter(node=>node.type==='article'&&node.props.className==='deal-card');
function assertCountsWithheld(f){
 assert.equal(textOf(byClass(f,'intro-stat')).includes('9,512'),false);
 assert.equal(textOf(byClass(f,'results-caption')).includes('9512'),false);
 const categories=find(f.h.view,node=>node.props?.['aria-label']==='Deal categories');
 assert.equal(find(categories,node=>node.props?.className==='nav-count'),undefined);
 assert.equal(byClass(f,'load-more'),undefined);
}

test('expired snapshot during resume refresh has a visible loading state and no stale counts or pagination',async()=>{
 const f=explorer();assert.equal(cards(f).length,1);
 f.feed.pending=true;await f.tick(1000);
 assert.equal(cards(f).length,0);assert.ok(byClass(f,'loading-panel'));assert.match(textOf(byClass(f,'results-caption')),/Searching/);
 assert.equal(byClass(f,'empty-state'),undefined);assertCountsWithheld(f);f.unmount();
});

test('expired idle snapshot offers an actionable refresh instead of claiming no filters match',async()=>{
 const f=explorer();await f.tick(1000);
 assert.equal(byClass(f,'loading-panel'),undefined);assert.match(textOf(byClass(f,'empty-state')),/Refresh the deal feed/);assert.doesNotMatch(textOf(f.h.view),/No deals match this search/);
 assertCountsWithheld(f);const retry=button(f,'Refresh deals');assert.ok(retry);retry.props.onClick();assert.equal(f.refreshes,1);f.unmount();
});

test('expired failed refresh keeps its error and working retry while stale pagination stays hidden',async()=>{
 const f=explorer({error:'The deal feed is temporarily unavailable (HTTP 503). Please try again.'});await f.tick(1000);
 const notice=byClass(f,'notice error');assert.match(textOf(notice),/HTTP 503/);assert.ok(find(notice,node=>node.props?.onClick&&textOf(node)==='Try again'));
 button(f,'Try again').props.onClick();assert.equal(f.refreshes,1);assert.equal(byClass(f,'loading-panel'),undefined);assert.equal(byClass(f,'empty-state'),undefined);assertCountsWithheld(f);f.unmount();
});

test('fresh zero-result filter remains a genuine no-results view with zero matching deals',()=>{
 const f=explorer({data:page({expiresAt:epoch+120000,rows:[],total:0,nextCursor:null}),url:'https://example.test/?q=not-found'});
 assert.match(textOf(byClass(f,'empty-state')),/No deals match this search/);assert.match(textOf(byClass(f,'results-caption')),/^0 deals/);assert.equal(byClass(f,'loading-panel'),undefined);assert.equal(button(f,'Refresh deals'),undefined);assert.equal(byClass(f,'load-more'),undefined);f.unmount();
});

test('a refreshed snapshot restores cards, current counts and pagination atomically',async()=>{
 const f=explorer({pending:true});await f.tick(1000);assert.ok(byClass(f,'loading-panel'));
 f.feed.pending=false;f.setData(page({expiresAt:epoch+121000,rows:[row('replacement',epoch+121000)]}));
 assert.equal(cards(f).length,1);assert.equal(cards(f)[0].props['data-deal-id'],'replacement');assert.equal(byClass(f,'loading-panel'),undefined);assert.equal(button(f,'Refresh deals'),undefined);assert.ok(byClass(f,'load-more'));assert.match(textOf(byClass(f,'intro-stat')),/9,512/);f.unmount();
});

test('individual expired rows do not mark a still-valid snapshot expired or hide other saved offers',async()=>{
 const f=explorer({data:page({expiresAt:epoch+120000,rows:[row('expired',epoch+1000),row('valid',epoch+120000)]})});await f.tick(1000);
 assert.equal(cards(f).length,1);assert.equal(cards(f)[0].props['data-deal-id'],'valid');assert.equal(button(f,'Refresh deals'),undefined);assert.equal(byClass(f,'loading-panel'),undefined);assert.ok(byClass(f,'load-more'));f.unmount();
});

test('initial request retains the existing loading presentation',()=>{
 const f=explorer({data:null,pending:true});assert.ok(byClass(f,'loading-panel'));assert.equal(byClass(f,'empty-state'),undefined);assert.equal(button(f,'Refresh deals'),undefined);f.unmount();
});
