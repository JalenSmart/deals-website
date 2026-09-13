import test from 'node:test';
import assert from 'node:assert/strict';
import {account,compile,reactHarness,fakeClock,browser,find,deferred} from './account-ui-harness.mjs';
function explorer(){
 const h=reactHarness(),clock=fakeClock(),b=browser(),requests=[];
 const globals={...b.globals,...clock.globals,AbortSignal,DOMException,Headers,Response,TextDecoder,ReadableStream,fetch:(url,options={})=>{const row={url,options,...deferred()};requests.push(row);return row.promise;}};
 const catalog=compile('lib/catalog.ts'),stores=compile('lib/stores.ts'),filters=compile('lib/explorer-filters.ts',{'./catalog':catalog});
 const filterHook=compile('app/use-explorer-filters.ts',{'react':h.react,'../lib/explorer-filters':filters},globals);
 const summary={totalCurrent:0,categories:[],retailers:[],localZipCounts:[],sources:[],updatedAt:'',scanning:false};
 const feed={data:{summary,totalMatching:0,highlights:[]},results:[],loading:false,pending:false,loadingMore:false,error:null,refresh(){},loadMore(){}};
 const dependencies={
  'react':h.react,'lucide-react':new Proxy({},{get:(_t,key)=>key}),'./use-explorer-filters':filterHook,'../lib/explorer-filters':filters,'../lib/catalog':catalog,'../lib/stores':stores,
  '../lib/account-request':compile('lib/account-request.ts',{},globals),'../lib/deal-links':compile('lib/deal-links.ts'),'../lib/deal-freshness':compile('lib/deal-freshness.ts'),'../lib/product-search':{productLinkKey:()=>null},
  './use-saved-finds':{useSavedFinds:()=>({state:{items:[]}})},'./use-paged-feed':{usePagedFeed:()=>feed},'./use-deal-detail':{useDealDetail:()=>({deal:null,history:null,loading:false,error:'',retry(){}})},'./use-deal-tools':{useDealTools(){}},'../lib/deal-tool-results':{projectDealToolResults(){}},'../lib/images':{imageCandidates:()=>[]},'./product-photo':{ProductPhoto:'ProductPhoto'},'./shopping-filter-panel':{ShoppingFilterPanel:'ShoppingFilterPanel',ProductShoppingDetails:'ProductShoppingDetails'},
 };
 for(const name of ['account-setup','nearby-stores','store-directory','alert-setup','modal','spotlight-carousel','coupon-breakdown','deal-share','price-history','site-info-links','filter-share','source-freshness','saved-finds','offer-identity','offer-qualifiers'])dependencies['./'+name]={default:name,SaveFindButton:'SaveFindButton'};
 const module=compile('app/deal-explorer.tsx',dependencies,globals);h.render(()=>module.default());
 const modal=()=>{const node=find(h.view,n=>n.type==='account-setup');assert.ok(node,'Missing account setup');return node;};
 find(h.view,n=>n.props?.['aria-label']==='Create an account or sign in').props.onClick();h.render();
 return {h,clock,requests,modal,async pendingSession(){let controller,cancelled=false;const body=new ReadableStream({start(c){controller=c;},cancel(){cancelled=true;}});requests[0].resolve(new Response(body,{headers:{'Content-Type':'application/json'}}));await h.settle();return{resolve(value){if(!cancelled){controller.enqueue(new TextEncoder().encode(JSON.stringify(value)));controller.close();}},get cancelled(){return cancelled;}};},publish(value){modal().props.onAccount(value);h.render();},async settle(){await h.settle();await h.settle();},unmount:()=>h.unmount()};
}
test('parent initial session body cannot overwrite a newer explicit account result',async()=>{
 const f=explorer(),late=await f.pendingSession();f.publish(account('B'));late.resolve({configured:true,account:account('A')});await f.settle();assert.equal(f.modal().props.current.id,account('B').id);f.unmount();
});
test('parent initial session cannot resurrect an account after explicit logout',async()=>{
 const f=explorer(),late=await f.pendingSession();f.publish(account('B'));f.publish(null);late.resolve({configured:true,account:account('A')});await f.settle();assert.equal(f.modal().props.current,null);f.unmount();
});
test('parent initial session body cannot write after explorer unmount',async()=>{
 const f=explorer(),late=await f.pendingSession();f.unmount();late.resolve({configured:true,account:account('A')});await f.settle();assert.equal(f.h.writesAfterUnmount,0);assert.equal(f.clock.timers.size,0);
});
