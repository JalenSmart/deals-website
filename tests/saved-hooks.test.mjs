import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL,fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
const require=createRequire(root+'/package.json'),ts=require('typescript');
const model=await import(pathToFileURL(root+'/lib/saved-finds.ts'));
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const gate=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
const events=()=>{const callbacks=new Map();return {addEventListener(k,v){if(!callbacks.has(k))callbacks.set(k,new Set());callbacks.get(k).add(v);},removeEventListener(k,v){callbacks.get(k)?.delete(v);},emit(k,v){for(const fn of callbacks.get(k)||[])fn(v);}};};
const find=(n,p)=>{if(!n||typeof n!=='object')return null;if(p(n))return n;for(const v of [n.props?.children].flat(Infinity)){const hit=find(v,p);if(hit)return hit;}return null;};
const words=n=>typeof n==='string'?n:typeof n==='number'?String(n):n&&typeof n==='object'?[n.props?.children].flat(Infinity).map(words).join(''):'';
function hooks(){
  const slots=[];let cursor=0,dirty=true,renderFn,output,unmounted=false,updates=0;
  let effects=[];
  const react={
    useState(init){const index=cursor++;slots[index]??={value:typeof init==='function'?init():init};return [slots[index].value,next=>{slots[index].value=typeof next==='function'?next(slots[index].value):next;dirty=true;updates++;}];},
    useRef(value){const index=cursor++;return slots[index]??(slots[index]={current:value});},
    useEffect(fn,deps){const index=cursor++,prev=slots[index];if(!prev||!deps||deps.some((d,i)=>!Object.is(d,prev.deps?.[i]))){slots[index]={deps,cleanup:prev?.cleanup};effects.push(()=>{slots[index].cleanup?.();slots[index].cleanup=fn();});}},
  };
  return {react,bind(fn){renderFn=fn;return this;},render(){if(unmounted)throw Error('Unmounted');let count=0;do{if(++count>20)throw Error('Render loop');dirty=false;cursor=0;output=renderFn();const pending=effects;effects=[];for(const effect of pending)effect();}while(dirty);return output;},unmount(){unmounted=true;for(const slot of slots)slot?.cleanup?.();},get updates(){return updates;}};
}
function compile(file,react,env={},extra={}){
  const output=ts.transpileModule(fs.readFileSync(root+'/app/'+file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const exp={},dependencies={react,'../lib/saved-finds':model,'react/jsx-runtime':{jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})},'lucide-react':new Proxy({},{get:(_,key)=>key}),'./modal':{default:'Modal'},'./saved-finds.css':{},...extra};
  const context={window:{},navigator:{},document:{},fetch:()=>{throw Error('Unmocked fetch');},setInterval:()=>1,clearInterval:()=>{},AbortSignal,...env};
  Function('require','exports',...Object.keys(context),output)(key=>{if(!(key in dependencies))throw Error(key);return dependencies[key];},exp,...Object.values(context));return exp;
}
function controller(initial=null,locks={request:async(name,options,fn)=>fn()}){
  const browser=events(),memory={raw:initial,writes:0,getItem(){return this.raw;},setItem(key,value){this.raw=value;this.writes++;}};
  browser.localStorage=memory;
  const h=hooks(),exp=compile('use-saved-finds.ts',h.react,{window:browser,navigator:{locks}});
  h.bind(()=>exp.useSavedFinds());h.render();
  return {...h,get updates(){return h.updates;},memory,storage(raw){memory.raw=raw;browser.emit('storage',{key:model.SAVED_FINDS.storageKey});return h.render();}};
}
function checker(initialIds){
  const document={hidden:false,...events()},calls=[],intervals=new Set(),timeouts=[];
  let inFlight=0,maxInFlight=0,ids=initialIds;
  const h=hooks(),exp=compile('use-saved-checks.ts',h.react,{document,
    AbortSignal:{any:AbortSignal.any,timeout:()=>{const c=new AbortController();timeouts.push(c);return c.signal;}},
    setInterval(fn){intervals.add(fn);return fn;},clearInterval(fn){intervals.delete(fn);},
    fetch(url,{signal}){const pending=gate();inFlight++;maxInFlight=Math.max(maxInFlight,inFlight);let done=false;const call={url,signal,pending,finish(value){if(done)return;done=true;inFlight--;pending.resolve(value);}};signal.addEventListener('abort',()=>{if(!done)call.finish(Promise.reject(Error('aborted')));},{once:true});calls.push(call);return pending.promise;}
  });
  h.bind(()=>exp.useSavedChecks(ids.map(id=>({id}))));h.render();
  return {...h,get updates(){return h.updates;},calls,document,timeouts,get maxInFlight(){return maxInFlight;},setIds(next){ids=next;return h.render();},poll(){for(const fn of intervals)fn();},respond(index,deal={id:'synthetic'},status=200){calls[index].finish({status,ok:status>=200&&status<300,json:async()=>({deal})});}};
}
const futureState=()=>({version:1,revision:17,items:[]});

test('device mutations publish only after the storage operation succeeds',async()=>{
  const h=controller();assert.equal(h.render().mode,'device');const ok=await h.render().mutate({type:'clear'});assert.equal(ok,true);assert.equal(h.render().busy,false);assert.equal(h.memory.writes,0);h.unmount();
});
test('tab-only state ignores external storage events',()=>{
  const h=controller();h.render().useTab();assert.equal(h.render().mode,'tab');h.storage(JSON.stringify(futureState()));assert.equal(h.render().state.revision,0);assert.equal(h.render().mode,'tab');h.unmount();
});
test('reset refuses if another tab restored valid data after invalid-data confirmation',async()=>{
  const h=controller('{broken');assert.equal(h.render().mode,'invalid');assert.equal(h.render().prepareReset(),true);
  const newRaw=JSON.stringify(futureState());h.storage(newRaw);assert.equal(h.render().mode,'device');
  const ok=await h.render().reset();assert.equal(ok,false,'must refuse a reset after invalid mode changed');assert.equal(h.memory.raw,newRaw);h.unmount();
});
test('invalid-to-invalid replacement invalidates the confirmation token',async()=>{
  const h=controller('{broken');assert.equal(h.render().prepareReset(),true);
  h.storage('{different malformed saved data');const ok=await h.render().reset();
  assert.equal(ok,false);assert.equal(h.memory.raw,'{different malformed saved data');h.unmount();
});
test('an unchanged invalid record resets only after explicit preparation',async()=>{
  const h=controller('{broken');assert.equal(await h.render().reset(),false);assert.equal(h.memory.writes,0);
  assert.equal(h.render().prepareReset(),true);assert.equal(await h.render().reset(),true);
  assert.equal(h.render().mode,'device');assert.equal(h.render().state.items.length,0);assert.equal(h.memory.writes,1);h.unmount();
});
test('storage change without an event is caught by the frozen raw token',async()=>{
  const h=controller('{broken');assert.equal(h.render().prepareReset(),true);
  const newer=JSON.stringify(futureState());h.memory.raw=newer;assert.equal(await h.render().reset(),false);assert.equal(h.memory.raw,newer);h.unmount();
});
test('a late reset completion cannot regress a newer storage event revision',async()=>{
  const wait=gate(),h=controller('{broken',{request:async(name,options,fn)=>{const result=fn();await wait.promise;return result;}});
  assert.equal(h.render().prepareReset(),true);const pending=h.render().reset();
  const newer={version:1,revision:Date.now()+10000,items:[]};h.storage(JSON.stringify(newer));wait.resolve();await pending;
  assert.equal(h.render().state.revision,newer.revision);h.unmount();
});
test('reset UI dismisses its confirmation when external recovery changes invalid mode',()=>{
  const c=controller('{broken'),h=hooks();let saved=c.render();
  const exp=compile('saved-finds.tsx',h.react,{}, {'./use-saved-checks':{useSavedChecks:()=>({checks:{},refresh(){}})}});
  h.bind(()=>exp.default({saved,onClose(){},onOpen(){},now:Date.now(),sourceStates:new Map()}));
  let tree=h.render();find(tree,n=>n.type==='button'&&words(n)==='Reset saved data').props.onClick();
  assert(find(h.render(),n=>n.type==='button'&&words(n)==='Yes, reset saved data'));
  saved=c.storage(JSON.stringify(futureState()));tree=h.render();
  assert.equal(find(tree,n=>n.type==='button'&&words(n)==='Yes, reset saved data'),null);c.unmount();h.unmount();
});
test('explicit pagination focuses the named list start once and exposes the new page politely',()=>{
  const now=Date.now(),items=Array.from({length:13},(_,i)=>{
    const result=model.createSavedFind({id:`walmart-${100+i}`,source:'walmart',retailerId:'walmart',retailer:'Walmart',title:`Synthetic product ${i}`,price:5,currency:'USD',condition:'new',availability:'unknown',url:`https://www.walmart.com/ip/${100+i}`,lastChecked:new Date(now-1000).toISOString(),validUntil:now+60000,productIdentity:{itemId:String(100+i)}},{now});
    assert.equal(result.ok,true);return result.value;
  });
  const saved={state:{version:1,revision:1,items},mode:'device',resetGeneration:0,busy:false,error:'',notice:''},h=hooks(),actions=[];
  const exp=compile('saved-finds.tsx',h.react,{}, {'./use-saved-checks':{useSavedChecks:()=>({checks:{},refresh(){}})}});
  h.bind(()=>exp.default({saved,onClose(){},onOpen(){},now,sourceStates:new Map()}));let tree=h.render();
  const heading=find(tree,n=>n.type==='h3'&&n.props.className==='saved-list-heading');assert.equal(heading.props.tabIndex,-1);
  heading.props.ref.current={focus:options=>actions.push(['focus',options]),scrollIntoView:options=>actions.push(['scroll',options])};
  find(tree,n=>n.type==='button'&&words(n)==='Next').props.onClick();tree=h.render();
  assert.deepEqual(actions,[['focus',{preventScroll:true}],['scroll',{block:'start'}]]);
  assert.match(words(find(tree,n=>n.type==='h3'&&n.props.className==='saved-list-heading')),/Page 2 of 2/);
  assert.equal(words(find(tree,n=>n.props?.['aria-live']==='polite')),'2 / 2');h.render();assert.equal(actions.length,2);h.unmount();
});
test('passive checks use at most three concurrent requests and drain one page',async()=>{
  const h=checker(['a','b','c','d','e']);assert.equal(h.calls.length,3);
  h.respond(0,{id:'a'});await settle();assert.equal(h.calls.length,4);
  h.respond(1,{id:'b'});await settle();assert.equal(h.calls.length,5);
  h.respond(2,{id:'c'});h.respond(3,{id:'d'});h.respond(4,{id:'e'});await settle();
  assert.equal(h.maxInFlight,3);assert.equal(Object.values(h.render().checks).filter(c=>c.status==='ok').length,5);h.unmount();
});
test('hidden pages do not start checks and returning visible starts one batch',async()=>{
  const h=checker([]);h.document.hidden=true;h.setIds(['a']);assert.equal(h.calls.length,0);h.poll();assert.equal(h.calls.length,0);
  h.document.hidden=false;h.document.emit('visibilitychange');assert.equal(h.calls.length,1);h.document.emit('visibilitychange');assert.equal(h.calls.length,1);h.respond(0);await settle();h.unmount();
});
test('closing aborts all three in-flight checks and never starts queued requests',async()=>{
  const h=checker(['a','b','c','d']);h.unmount();const before=h.updates;await settle();assert.equal(h.calls.length,3);assert(h.calls.every(c=>c.signal.aborted));assert.equal(h.updates,before);
});
test('a removed page cannot publish a late decoded response over the replacement page',async()=>{
  const h=checker(['old']),decoded=gate();h.calls[0].finish({status:200,ok:true,json:()=>decoded.promise});await settle();
  h.setIds(['new']);assert.equal(h.calls[0].signal.aborted,true);decoded.resolve({deal:{id:'old'}});h.respond(1,{id:'new'});await settle();
  assert.deepEqual(Object.keys(h.render().checks),['new']);assert.equal(h.render().checks.new.deal.id,'new');h.unmount();
});
test('404 remains unavailable and cannot create an ok target assessment',async()=>{
  const h=checker(['gone']);h.respond(0,{},404);await settle();assert.equal(h.render().checks.gone.status,'not-found');h.unmount();
});
test('polls do not overlap an in-progress batch and timeout gives every queued row an error',async()=>{
  const h=checker(['a','b','c','d']);h.poll();assert.equal(h.calls.length,3);h.timeouts[0].abort();await settle();
  assert.equal(Object.values(h.render().checks).filter(c=>c.status==='error').length,4);assert.equal(h.calls.length,3);h.unmount();
});
test('hiding midway aborts the batch and prevents queued requests until visible',async()=>{
  const h=checker(['a','b','c','d']);
  try{
    h.document.hidden=true;h.document.emit('visibilitychange');assert(h.calls.every(call=>call.signal.aborted));
    await settle();assert.equal(h.calls.length,3);h.poll();assert.equal(h.calls.length,3);
    h.document.hidden=false;h.document.emit('visibilitychange');assert.equal(h.calls.length,6);assert.equal(h.maxInFlight,3);
    h.respond(3,{id:'a'});h.respond(4,{id:'b'});h.respond(5,{id:'c'});await settle();assert.equal(h.calls.length,7);h.respond(6,{id:'d'});await settle();
    assert.equal(Object.values(h.render().checks).filter(check=>check.status==='ok').length,4);
  }finally{h.unmount();await settle();}
});
test('rapid hide/show resumes after cancellation without waiting for the next poll or overlapping batches',async()=>{
  const h=checker(['a','b','c','d']);
  try{
    h.document.hidden=true;h.document.emit('visibilitychange');h.document.hidden=false;h.document.emit('visibilitychange');
    await settle();assert.equal(h.calls.length,6);assert(h.calls.slice(0,3).every(call=>call.signal.aborted));assert.equal(h.maxInFlight,3);
  }finally{h.unmount();await settle();}
});

