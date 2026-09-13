import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
const site=process.env.PRICE_DEALS_SITE||fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(site+'/package.json'),ts=require('typescript');
const source=await readFile(process.env.NEARBY_MODULE||site+'/app/nearby-stores.tsx','utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const area={lat:40.7,lon:-74,label:'Original, NY 10001',zip:'10001'};
const second={lat:41.1,lon:-73.7,label:'Second, NY 10002',zip:'10002'};
const nearby={stores:[],truncated:false,mapDataAt:null,fetchedAt:'2026-09-13T12:00:00Z',attribution:'OSM',attributionUrl:'https://www.openstreetmap.org/copyright'};
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};}
function descendants(node){if(!node||typeof node!=='object')return[];return[node,...[node.props?.children].flat(Infinity).flatMap(descendants)];}
function words(node){if(node===null||node===undefined||typeof node==='boolean')return'';if(typeof node!=='object')return String(node);return[node.props?.children].flat(Infinity).map(words).join('');}
function harness(initial=null){
 const slots=[],effects=[],requests=[],watches=[],changes=[],listeners=new Map(),timers=new Map();let cursor=0,dirty=false,tree,mounted=true,nextTimer=0;
 const react={
  useRef(value){const pos=cursor++;if(!Object.hasOwn(slots,pos))slots[pos]={current:value};return slots[pos];},
  useState(value){const pos=cursor++;if(!Object.hasOwn(slots,pos))slots[pos]=typeof value==='function'?value():value;return[slots[pos],next=>{const value=typeof next==='function'?next(slots[pos]):next;if(value!==slots[pos]){slots[pos]=value;dirty=true;}}];},
  useEffect(effect,deps){const pos=cursor++,old=slots[pos];if(!old||deps.some((value,index)=>value!==old.deps[index])){slots[pos]={deps:[...deps],cleanup:old?.cleanup};effects.push(()=>{old?.cleanup?.();slots[pos].cleanup=effect();});}},
 };
 const jsx=(type,props,key)=>({type,props,key});
 const document={hidden:false,addEventListener:(kind,fn)=>listeners.set(kind,fn),removeEventListener:(kind,fn)=>{if(listeners.get(kind)===fn)listeners.delete(kind);}};
 const navigator={geolocation:{watchPosition(success,error){const id=watches.length;watches.push({success,error,cleared:false});return id;},clearWatch(id){if(watches[id])watches[id].cleared=true;}}};
 const exports={};
 vm.runInNewContext(compiled,{exports,require:key=>key==='react'?react:key==='react/jsx-runtime'?{jsx,jsxs:jsx,Fragment:'fragment'}:key==='../lib/catalog'?{categories:[{id:'all',name:'All'}]}:key==='./modal'?{default:'modal'}:{},navigator,document,Date,URL,AbortController,AbortSignal,Error,console,
  fetch:(url,options)=>{const result=deferred();requests.push({url,options,...result});options.signal?.addEventListener('abort',()=>result.reject(options.signal.reason),{once:true});return result.promise;},
  setTimeout:(fn,delay)=>{timers.set(++nextTimer,{fn,delay});return nextTimer;},clearTimeout:id=>timers.delete(id),
 });
 const props={area:initial,summary:{localZipCounts:[],retailers:[]},onArea:value=>changes.push(value),onClose(){},onStore(){},onSourceZip(){}};
 function render(){if(!mounted)return tree;let safety=0;do{if(++safety>20)throw Error('Render loop');dirty=false;cursor=0;tree=exports.default(props);while(effects.length)effects.shift()();}while(dirty);return tree;}
 function button(label){const node=descendants(render()).find(node=>node.type==='button'&&(node.props['aria-label']===label||words(node).trim()===label));assert.ok(node,'Missing button: '+label);return node;}
 async function flush(){for(let i=0;i<8;i++)await Promise.resolve();render();}
 render();
 return{requests,watches,changes,timers,render,button,words:()=>words(render()),
  click(label){button(label).props.onClick();render();},
  submit(){descendants(render()).find(node=>node.type==='form').props.onSubmit({preventDefault(){}});render();},
  resolve(index,data){requests[index].resolve({ok:true,status:200,json:async()=>data,headers:new Headers()});return flush();},
  reject(index,error=new Error('offline')){requests[index].reject(error);return flush();},
  gps(index=0){watches[index].success({coords:{latitude:42.123456,longitude:-71.654321}});render();},
  hide(){document.hidden=true;listeners.get('visibilitychange')?.();render();},
  unmount(){mounted=false;for(const slot of slots)slot?.cleanup?.();},
  async timeout(){for(const [id,timer] of [...timers]){timers.delete(id);timer.fn();}await flush();},
  flush,
 };
}

test('Changing postal lookup mode discards the older completed lookup',async()=>{
 const h=harness();h.submit();h.click('City & state');await h.resolve(0,{locations:[second]});
 assert.equal(h.changes.length,0,'ZIP result must not select an area after switching to city lookup');
 assert.equal(h.requests.length,1,'stale ZIP result must not initiate a nearby query');
});
test('Starting live location supersedes a pending postal lookup immediately',async()=>{
 const h=harness();h.submit();h.click('Use live location');await h.resolve(0,{locations:[second]});
 assert.equal(h.changes.length,0,'old postal result must not win while waiting for first GPS fix');
 h.gps();assert.equal(h.changes.length,1);assert.equal(h.changes[0].precision,'approximate-gps');
});
test('Stopping location rejects a previously queued position callback',()=>{
 const h=harness();h.click('Use live location');h.click('Stop live location');assert.equal(h.watches[0].cleared,true);h.gps();
 assert.equal(h.changes.length,0,'a stopped watcher must never select another area');
 assert.equal(h.requests.length,0);
});
test('Hiding the page rejects a previously queued position callback',()=>{
 const h=harness();h.click('Use live location');h.hide();assert.equal(h.watches[0].cleared,true);h.gps();assert.equal(h.changes.length,0);
});
test('Unmount rejects a previously queued position callback',()=>{
 const h=harness();h.click('Use live location');h.unmount();h.gps();assert.equal(h.changes.length,0,'onArea must not run after modal unmount');
});
test('An old watcher cannot clear or overwrite a newer live watcher',()=>{
 const h=harness();h.click('Use live location');h.click('Stop live location');h.click('Use live location');
 h.watches[0].error({code:2});h.render();assert.equal(h.watches[1].cleared,false,'stale errors must not stop the newer watcher');h.gps(0);assert.equal(h.changes.length,0);
});
test('A postal response after a real GPS fix cannot overwrite the GPS area',async()=>{
 const h=harness();h.submit();h.click('Use live location');h.gps();await h.resolve(0,{locations:[second]});assert.equal(h.changes.length,1);assert.equal(h.changes[0].precision,'approximate-gps');
});
test('Changing nearby filters drops a late prior result',async()=>{
 const h=harness(area);const selects=descendants(h.render()).filter(node=>node.type==='select');selects[1].props.onChange({target:{value:'5000'}});h.render();
 await h.resolve(0,{...nearby,attribution:'STALE'});assert.doesNotMatch(h.words(),/STALE/);await h.resolve(1,{...nearby,attribution:'FRESH'});assert.match(h.words(),/FRESH/);
});
test('Clearing the selected area cancels or invalidates the pending nearby result',async()=>{
 const h=harness(area);h.click('Clear area');await h.resolve(0,{...nearby,attribution:'STALE'});assert.doesNotMatch(h.words(),/STALE/);assert.equal(h.changes.at(-1),null);
});
test('Pending nearby requests have a finite deadline and are aborted on unmount',()=>{
 const h=harness(area);assert.ok(h.requests[0].options.signal,'request must carry an abort signal');assert.ok(h.timers.size>0,'a request deadline is required');h.unmount();assert.equal(h.requests[0].options.signal.aborted,true);
});
test('A timed-out request clears busy state and leaves a retryable form',async()=>{
 const h=harness(area);assert.equal(h.button('Find this location').props.disabled,true);await h.timeout();assert.equal(h.button('Find this location').props.disabled,false);assert.match(h.words(),/timed out/);assert.equal(h.requests[0].options.signal.aborted,true);assert.equal(h.timers.size,0);
});
test('Starting a manual postal lookup invalidates prior GPS callbacks',()=>{
 const h=harness();h.click('Use live location');h.submit();h.gps();assert.equal(h.changes.length,0);assert.equal(h.watches[0].cleared,true);assert.equal(h.requests.length,1);
});
test('Changing postal mode invalidates prior GPS callbacks',()=>{
 const h=harness();h.click('Use live location');h.click('City & state');h.gps();assert.equal(h.changes.length,0);assert.equal(h.watches[0].cleared,true);
});
test('Clearing the area invalidates prior GPS callbacks',()=>{
 const h=harness(area);h.click('Use live location');h.click('Clear area');h.gps();assert.equal(h.changes.length,1);assert.equal(h.changes[0],null);
});
test('Two postal submits preserve the newer request despite late prior JSON',async()=>{
 const h=harness();h.submit();const late=deferred();h.requests[0].resolve({ok:true,status:200,json:()=>late.promise});await h.flush();h.submit();late.resolve({locations:[area]});await h.flush();assert.equal(h.changes.length,0);await h.resolve(1,{locations:[second]});assert.equal(h.changes[0].zip,'10002');
});
test('Nearby requests carry rounded GPS only in a same-origin POST body',()=>{
 const h=harness();h.click('Use live location');h.gps();const req=h.requests[0];assert.equal(req.url,'/api/location');assert.equal(req.options.method,'POST');assert.deepEqual(JSON.parse(req.options.body),{action:'nearby',lat:42.123,lon:-71.654,radiusMeters:3000,category:'all'});assert.deepEqual(Object.keys(req.options.headers),['Content-Type']);
});
test('Repeated live start before rerender clears the earlier handle',()=>{
 const h=harness();const start=h.button('Use live location').props.onClick;start();start();h.render();assert.equal(h.watches.length,2);assert.equal(h.watches[0].cleared,true);assert.equal(h.watches[1].cleared,false);h.gps(0);assert.equal(h.changes.length,0);h.gps(1);assert.equal(h.changes.length,1);
});
