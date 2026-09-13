import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.SITE_DIR||fileURLToPath(new URL('../',import.meta.url));
const shared=await import(pathToFileURL(path.join(site,'tests/v25-ux-harness.mjs')).href);
const {reactHarness,fakeClock,browser,find,textOf,deferred}=shared;
const compile=(file,deps={},globals={})=>shared.compile(path.relative(shared.site,path.join(site,file)),deps,globals);
const key='pd-prefer-stores-v1';
const account=(id='A',favoriteStores=['nike','amazon'])=>({id:'00000000-0000-4000-8000-'+id.toLowerCase().charCodeAt(0).toString(16).padStart(12,'0'),email:id.toLowerCase()+'@example.test',emailVerified:true,needsProfile:false,profile:{username:'buyer_'+id.toLowerCase(),favoriteStores,phone:null,phoneVerified:false}});
const values=value=>value===undefined?undefined:Array.from(value);
function explorer({start='https://example.test/',stored,storageDisabled=false}={}){
 const h=reactHarness(),clock=fakeClock(),b=browser(start),requests=[],queries=[],writes=[],memory=new Map(stored===undefined?[]:[[key,stored]]),listeners=new Map();let applyTools;
 const on=(name,callback)=>{if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(callback);};
 const off=(name,callback)=>listeners.get(name)?.delete(callback);
 const globals={...b.globals,...clock.globals,AbortSignal,DOMException,Headers,Response,TextDecoder,TextEncoder,ReadableStream,
  window:{...b.globals.window,addEventListener:on,removeEventListener:off},
  localStorage:{getItem:k=>{if(storageDisabled)throw new Error('Storage blocked');return memory.get(k)??null;},setItem:(k,v)=>{if(storageDisabled)throw new Error('Storage blocked');memory.set(k,v);writes.push([k,v]);}},
  fetch:(url,options={})=>{const row={url,options,...deferred()};requests.push(row);return row.promise;}};
 const catalog=compile('lib/catalog.ts'),stores=compile('lib/stores.ts'),filters=compile('lib/explorer-filters.ts',{'./catalog':catalog});
 const filterHook=compile('app/use-explorer-filters.ts',{'react':h.react,'../lib/explorer-filters':filters},globals);
 const summary={totalCurrent:0,categories:[],retailers:[],localZipCounts:[],sources:[],updatedAt:'',scanning:false};
 const feed={data:{summary,totalMatching:0,highlights:[]},results:[],loading:false,pending:false,loadingMore:false,error:null,refresh(){},loadMore(){},read(){}};
 const deps={'react':h.react,'lucide-react':new Proxy({},{get:(_t,k)=>k}),'./use-explorer-filters':filterHook,'../lib/explorer-filters':filters,'../lib/catalog':catalog,'../lib/stores':stores,
  '../lib/account-request':compile('lib/account-request.ts',{},globals),'../lib/deal-links':compile('lib/deal-links.ts'),'../lib/deal-freshness':compile('lib/deal-freshness.ts'),'../lib/product-search':{productLinkKey:()=>null},
  './use-saved-finds':{useSavedFinds:()=>({state:{items:[]}})},'./use-paged-feed':{usePagedFeed:(query,enabled)=>{queries.push({query,enabled});return feed;}},'./use-deal-detail':{useDealDetail:()=>({deal:null,history:null,loading:false,error:'',retry(){}})},'./use-deal-tools':{useDealTools:callback=>{applyTools=callback;}},'../lib/deal-tool-results':{projectDealToolResults(){}},'../lib/images':{imageCandidates:()=>[]},'./product-photo':{ProductPhoto:'ProductPhoto'},'./shopping-filter-panel':{ShoppingFilterPanel:'ShoppingFilterPanel',ProductShoppingDetails:'ProductShoppingDetails'}};
 for(const name of ['account-setup','nearby-stores','store-directory','alert-setup','modal','spotlight-carousel','coupon-breakdown','deal-share','price-history','site-info-links','filter-share','source-freshness','saved-finds','offer-identity','offer-qualifiers'])deps['./'+name]={default:name,SaveFindButton:'SaveFindButton'};
 const module=compile('app/deal-explorer.tsx',deps,globals);h.render(()=>module.default());
 const modal=()=>find(h.view,n=>n.type==='account-setup');
 function publish(value){if(!modal()){find(h.view,n=>n.type==='button'&&['Your account','Create an account or sign in'].includes(n.props?.['aria-label'])).props.onClick();h.render();}modal().props.onAccount(value);h.render();}
 const panel=()=>find(h.view,n=>n.props?.className==='personalized-feed');
 return{h,clock,queries,writes,memory,listeners,requests,panel,publish,
  get query(){return queries.at(-1).query;},get url(){return b.location.href;},
  async hydrate(value){requests[0].resolve(Response.json({configured:true,account:value}));await h.settle();await h.settle();},
  checkbox:()=>find(panel(),n=>n.type==='input'&&n.props.type==='checkbox'),
  toggle(enabled){find(panel(),n=>n.type==='input').props.onChange({target:{checked:enabled}});h.render();},
  navigate(search){b.location.href='https://example.test/'+search;for(const callback of listeners.get('popstate')||[])callback({});h.render();},
  storage(value,eventKey=key){value===undefined?memory.delete(key):memory.set(key,value);for(const callback of listeners.get('storage')||[])callback({key:eventKey});h.render();},
  search(value){find(h.view,n=>n.props?.['aria-label']==='Search deals').props.onChange({target:{value}});h.render();},
  sort(value){const label=find(h.view,n=>n.props?.className==='sort-select');find(label,n=>n.type==='select').props.onChange({target:{value}});h.render();},
  tool(patch){applyTools(patch);h.render();},unmount:()=>h.unmount()};
}
test('session preferences activate only after validated hydration and never persist account details',async()=>{
 const f=explorer();assert.equal(f.query.preferredStores,undefined);assert.equal(f.panel(),undefined);
 await f.hydrate(account('A',['nike','amazon','unknown-store']));assert.deepEqual(values(f.query.preferredStores),['amazon','nike']);assert.equal(f.checkbox().props.checked,true);assert.equal(f.checkbox().props.disabled,false);assert.deepEqual(f.writes,[]);assert.ok(!f.url.includes('preferredStores'));assert.ok(!JSON.stringify(f.query).includes('@example.test'));f.unmount();
});
test('saved off choice avoids a personalized request after hydration and persists a boolean only',async()=>{
 const f=explorer({stored:'off'});await f.hydrate(account());assert.ok(f.queries.every(row=>row.query.preferredStores===undefined));assert.equal(f.checkbox().props.checked,false);
 f.toggle(true);assert.deepEqual(values(f.query.preferredStores),['amazon','nike']);f.toggle(false);assert.equal(f.query.preferredStores,undefined);assert.deepEqual(f.writes,[[key,'on'],[key,'off']]);assert.ok(!f.url.includes('preferredStores'));f.unmount();
});
test('explicit logout and account replacement immediately remove the previous account preferences',async()=>{
 const f=explorer();await f.hydrate(account('A',['nike']));f.publish(null);assert.equal(f.query.preferredStores,undefined);assert.equal(f.panel(),undefined);
 f.publish(account('B',['walmart']));assert.deepEqual(values(f.query.preferredStores),['walmart']);f.publish({...account('C'),profile:null,needsProfile:true});assert.equal(f.query.preferredStores,undefined);assert.equal(f.panel(),undefined);f.unmount();
});
test('late initial session cannot restore preferences after explicit logout',async()=>{
 const f=explorer();f.publish(account('B',['walmart']));f.publish(null);await f.hydrate(account('A',['nike']));assert.equal(f.query.preferredStores,undefined);assert.equal(f.panel(),undefined);assert.equal(f.requests[0].options.signal.aborted,true);f.unmount();
});
test('explicit search and sort bypass preferences and clearing them restores the saved choice',async()=>{
 const f=explorer();await f.hydrate(account());f.search('monitor');assert.equal(f.query.query,'monitor');assert.equal(f.query.preferredStores,undefined);assert.equal(f.panel(),undefined);
 f.search('');assert.deepEqual(values(f.query.preferredStores),['amazon','nike']);for(const sort of ['newest','discount','savings','price','price-desc','ending-soon']){f.sort(sort);assert.equal(f.query.preferredStores,undefined);assert.equal(f.panel(),undefined);}
 f.sort('best');assert.deepEqual(values(f.query.preferredStores),['amazon','nike']);f.toggle(false);f.search('monitor');f.search('');assert.equal(f.query.preferredStores,undefined);assert.equal(f.checkbox().props.checked,false);f.unmount();
});
test('external URL changes and WebMCP filtering cannot leave preferences attached to scoped searches',async()=>{
 const f=explorer();await f.hydrate(account());for(const search of ['?category=electronics','?retailer=nike','?q=monitor','?sort=price']){f.navigate(search);assert.equal(f.query.preferredStores,undefined,search);assert.equal(f.panel(),undefined,search);}
 f.navigate('?sourceZip=01001&priceContext=source-location&maxPrice=25');assert.deepEqual(values(f.query.preferredStores),['amazon','nike']);assert.equal(f.query.sourceZip,'01001');assert.equal(f.query.maxPrice,25);assert.equal(f.query.priceContext,'source-location');
 f.tool({query:'laptop'});assert.equal(f.query.preferredStores,undefined);f.tool({query:'',category:'shoes'});assert.equal(f.query.preferredStores,undefined);f.navigate('');assert.deepEqual(values(f.query.preferredStores),['amazon','nike']);f.unmount();
});
test('cross-tab opt-out is applied and its storage listener is removed on unmount',async()=>{
 const f=explorer();await f.hydrate(account());f.storage('off');assert.equal(f.query.preferredStores,undefined);assert.equal(f.checkbox().props.checked,false);f.storage(undefined,null);assert.deepEqual(values(f.query.preferredStores),['amazon','nike']);
 f.storage('off','unrelated-key');assert.deepEqual(values(f.query.preferredStores),['amazon','nike']);f.unmount();assert.equal(f.listeners.get('storage').size,0);assert.equal(f.clock.timers.size,0);assert.equal(f.h.writesAfterUnmount,0);
});
test('blocked storage keeps the chosen value through navigation and explains tab-only persistence',async()=>{
 const f=explorer({storageDisabled:true});await f.hydrate(account());assert.deepEqual(values(f.query.preferredStores),['amazon','nike']);f.toggle(false);assert.equal(f.query.preferredStores,undefined);assert.match(textOf(f.panel()),/kept for this tab/);assert.equal(find(f.panel(),n=>n.props?.role==='status').type,'p');
 f.search('monitor');f.search('');assert.equal(f.checkbox().props.checked,false);f.storage('on');assert.equal(f.query.preferredStores,undefined);f.toggle(true);assert.deepEqual(values(f.query.preferredStores),['amazon','nike']);assert.deepEqual(f.writes,[]);f.unmount();
});
