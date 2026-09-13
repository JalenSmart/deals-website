import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import vm from 'node:vm';
const site=process.env.COUPON_TEST_SITE||fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(site+'/package.json'),ts=require('typescript');
const identity=await import(pathToFileURL(site+'/lib/product-identity.js').href);
const compile=async path=>ts.transpileModule(await readFile(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const requestCode=await compile(process.env.COUPON_REQUEST_MODULE||site+'/lib/coupon-request.ts');
const hookCode=await compile(process.env.COUPON_HOOK_MODULE||site+'/app/use-coupon-feed.ts');
const epoch=Date.parse('2026-09-13T12:00:00Z');
const flush=async()=>{for(let i=0;i<24;i++)await Promise.resolve();};
const gate=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const page=(extra={})=>({rows:[],retailers:[],total:0,queryTotal:0,pageSize:24,page:1,totalPages:0,nextPage:null,validUntil:null,...extra});
const row=()=>({id:'coupon',candidateId:'coupon',dealId:'walmart-123',source:'walmart',retailerId:'walmart',retailer:'Walmart',title:'Example',category:'home',price:20,currency:'USD',checkedAt:new Date(epoch-1000).toISOString(),expiresAt:null,validUntil:epoch+60000,code:null,label:'Saving',requirements:['Confirm terms'],scope:'deal',evidence:'needs-verification',origin:'source-candidate',offerType:'text',value:null,additionalSavingCents:100,sourceLabel:'Listing'});
function response(status=200,payload=page(),retryAfter=null){return {ok:status>=200&&status<300,status,headers:new Headers(retryAfter===null?{}:{'Retry-After':retryAfter}),json:async()=>payload,body:{cancel:async()=>{}}};}
function harness(){
 const banks=new Map([['default',[]]]),effects=[],timers=new Map(),listeners=new Map(),calls=[],responses=[];let slots=banks.get('default'),clock=epoch,cursor=0,nextTimer=0,hidden=false;
 const set=(fn,delay,interval=0)=>{const id=++nextTimer;timers.set(id,{fn,due:clock+delay,interval});return id;};
 const advance=async ms=>{const target=clock+ms;await flush();for(let n=0;n<1000;n++){const next=[...timers].filter(([,v])=>v.due<=target).sort((a,b)=>a[1].due-b[1].due)[0];if(!next){clock=target;await flush();return;}const [id,t]=next;clock=t.due;if(t.interval)t.due+=t.interval;else timers.delete(id);t.fn();await flush();}throw Error('Timer loop');};
 class Clock extends Date{constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}}
 const react={useRef(value){const i=cursor++;if(!(i in slots))slots[i]={current:value};return slots[i];},useState(value){const store=slots,i=cursor++;if(!(i in store))store[i]=value;return [store[i],next=>{store[i]=typeof next==='function'?next(store[i]):next;}];},useEffect(fn,deps){const store=slots,i=cursor++,old=store[i];if(!old||deps.some((v,j)=>v!==old.deps[j]))effects.push(()=>{old?.cleanup?.();store[i]={deps,cleanup:fn()};});}};
 const globals={Date:Clock,Error,TypeError,DOMException,Promise,Number,Array,Object,Headers,AbortController,URLSearchParams,
  setTimeout:(fn,ms)=>set(fn,ms),clearTimeout:id=>{assert.notEqual(id,undefined);timers.delete(id);},setInterval:(fn,ms)=>set(fn,ms,ms),clearInterval:id=>timers.delete(id),
  AbortSignal:{any:signals=>AbortSignal.any(signals),timeout:ms=>{const ctrl=new AbortController();set(()=>ctrl.abort(new DOMException('Timeout','TimeoutError')),ms);return ctrl.signal;}},
  document:{get hidden(){return hidden;},addEventListener:(name,fn)=>{if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},removeEventListener:(name,fn)=>listeners.get(name)?.delete(fn)},
  fetch:async(url,options)=>{calls.push({url,signal:options.signal,at:clock});const item=responses.shift();if(item instanceof Error)throw item;return typeof item==='function'?await item(url,options):item??response();},
 };
 const run=(code,deps)=>{const exports={};vm.runInNewContext(code,{...globals,exports,require:key=>{if(key==='cloudflare:workers')return {waitUntil:()=>{}};if(!(key in deps))throw Error(key);return deps[key];}});return exports;};
 const request=run(requestCode,{'./product-identity.js':identity});
 const hook=run(hookCode,{react,'../lib/coupon-request':request});
 const render=(key='q=a',enabled=true,instance='default')=>{if(!banks.has(instance))banks.set(instance,[]);slots=banks.get(instance);cursor=0;const value=hook.useCouponFeed(new URLSearchParams(key),enabled);while(effects.length)effects.shift()();return value;};
 return {request,render,advance,calls,responses,timers,get clock(){return clock;},setHidden(value,notify=true){hidden=value;if(notify)for(const callback of listeners.get('visibilitychange')??[])callback();},unmount(){for(const bank of banks.values())for(const slot of bank)slot?.cleanup?.();},options:{visible:()=>!hidden}};
}

test('One transient 503 recovers with exactly one retry and reports its deadline',async()=>{
 const h=harness(),deadlines=[];h.responses.push(response(503,page(),'1'),response(200,page({marker:'recovered'})));const result=h.request.readCouponPage('q=a',new AbortController().signal,{...h.options,onRetryAt:v=>deadlines.push(v)});await h.advance(999);assert.equal(h.calls.length,1);await h.advance(1);assert.equal((await result).marker,'recovered');assert.equal(h.calls.length,2);assert.deepEqual(deadlines,[epoch+1000]);
});
test('Second transient response stops after two attempts and still reports a longer cooldown',async()=>{
 const h=harness(),deadlines=[];h.responses.push(response(429,page(),'1'),response(429,page(),'60'));const result=assert.rejects(h.request.readCouponPage('',new AbortController().signal,{onRetryAt:v=>deadlines.push(v)}),/refreshing/);await h.advance(1000);await result;assert.equal(h.calls.length,2);assert.deepEqual(deadlines,[epoch+1000,epoch+61000]);await h.advance(60000);assert.equal(h.calls.length,2);
});
test('Abort during wait cancels its timer and never issues the second request',async()=>{
 const h=harness(),ctrl=new AbortController();h.responses.push(response(503,page(),'3'));const result=assert.rejects(h.request.readCouponPage('',ctrl.signal),error=>error.name==='AbortError');await flush();assert.equal(h.calls.length,1);ctrl.abort();await result;await h.advance(4000);assert.equal(h.calls.length,1);assert.equal(h.timers.size,0);
});
test('Already aborted signal performs no fetch',async()=>{const h=harness(),ctrl=new AbortController();ctrl.abort();await assert.rejects(h.request.readCouponPage('',ctrl.signal),e=>e.name==='AbortError');assert.equal(h.calls.length,0);});
test('Hidden initial page and hiding during retry wait both prevent automatic requests',async()=>{
 const a=harness();a.setHidden(true);await assert.rejects(a.request.readCouponPage('',new AbortController().signal,a.options));assert.equal(a.calls.length,0);
 const b=harness();b.responses.push(response(503,page(),'1'));const result=assert.rejects(b.request.readCouponPage('',new AbortController().signal,b.options));await flush();b.setHidden(true);await b.advance(1000);await result;assert.equal(b.calls.length,1);
});
test('Ordinary 4xx and network failures are not automatically retried',async()=>{
 for(const status of [400,401,403,404]){const h=harness();h.responses.push(response(status,page(),'1'));await assert.rejects(h.request.readCouponPage('',new AbortController().signal));assert.equal(h.calls.length,1);assert.equal(h.timers.size,0);}
 const h=harness();h.responses.push(Error('network down'));await assert.rejects(h.request.readCouponPage('',new AbortController().signal),/network down/);assert.equal(h.calls.length,1);
});
test('Retry-After supports default, seconds and HTTP date, never parses malformed numbers as dates',()=>{
 const h=harness(),f=h.request.couponRetryDelay;
 assert.equal(f(response(503),epoch),3000);assert.equal(f(response(429,page(),'0'),epoch),200);assert.equal(f(response(503,page(),'5'),epoch),5000);assert.equal(f(response(503,page(),'6'),epoch),null);
 assert.equal(f(response(503,page(),new Date(epoch+4000).toUTCString()),epoch),4000);assert.equal(f(response(503,page(),new Date(epoch-1000).toUTCString()),epoch),200);
 for(const bad of ['1.5','-1','bogus',''])assert.equal(f(response(503,page(),bad),epoch),null,bad);
 assert.equal(f(response(400,page(),'1'),epoch),null);
});
test('Long or unrepresentable Retry-After is reported without a shortened inline retry',async()=>{
 for(const header of ['90','9'.repeat(400)]){const h=harness(),deadlines=[];h.responses.push(response(429,page(),header));await assert.rejects(h.request.readCouponPage('',new AbortController().signal,{onRetryAt:v=>deadlines.push(v)}));assert.equal(h.calls.length,1);assert.equal(h.timers.size,0);assert.equal(deadlines[0],header==='90'?epoch+90000:Number.MAX_SAFE_INTEGER);}
});
test('Invalid successful payloads fail cleanly before reaching card renderers',async()=>{
 const bad=[null,page({rows:[null]}),page({rows:[{...row(),requirements:null}]}),page({retailers:[null]}),page({rows:[{...row(),productIdentity:{itemId:'123',variantId:4}}]}),page({rows:Array(25).fill(row())}),page({total:-1}),page({page:0}),page({nextPage:0}),page({pageSize:100})];
 for(const payload of bad){const h=harness();h.responses.push(response(200,payload));await assert.rejects(h.request.readCouponPage('',new AbortController().signal),/could not be read/);assert.equal(h.calls.length,1);}
 const h=harness();h.responses.push(response(200,page({rows:[row()],total:1,queryTotal:1,totalPages:1,validUntil:epoch+60000})));assert.equal((await h.request.readCouponPage('',new AbortController().signal)).rows.length,1);
});

test('supported composite coupon IDs survive the browser boundary while oversized IDs fail',async()=>{
 const candidateId=['a'.repeat(80),'b'.repeat(80),'c'.repeat(80)].join(':');
 const h=harness();h.responses.push(response(200,page({rows:[{...row(),candidateId}],total:1,queryTotal:1,totalPages:1,validUntil:epoch+60000})));
 assert.equal((await h.request.readCouponPage('',new AbortController().signal)).rows[0].candidateId,candidateId);
 for(const change of [{candidateId:'a'.repeat(301)},{dealId:'a'.repeat(201)}]){const bad=harness();bad.responses.push(response(200,page({rows:[{...row(),...change}]})));await assert.rejects(bad.request.readCouponPage('',new AbortController().signal),/could not be read/);}
});
test('Abort during late JSON prevents delivery even if the body parser ignores the signal',async()=>{
 const h=harness(),ctrl=new AbortController(),body=gate();h.responses.push({...response(),json:()=>body.promise});const result=assert.rejects(h.request.readCouponPage('',ctrl.signal),e=>e.name==='AbortError');await flush();ctrl.abort();body.resolve(page());await result;
});
test('Hook ignores changed-query late JSON and keeps the new query result',async()=>{
 const h=harness(),body=gate();h.responses.push({...response(),json:()=>body.promise});h.render('q=old');await h.advance(200);h.responses.push(response(200,page({marker:'new'})));h.render('q=new');await h.advance(200);assert.equal(h.render('q=new').data.marker,'new');body.resolve(page({marker:'old'}));await flush();const view=h.render('q=new');assert.equal(view.data.marker,'new');assert.equal(view.error,'');assert.equal(h.calls[0].signal.aborted,true);h.unmount();
});
test('Hook preserves long cooldown across query changes, polling, visibility and manual Retry',async()=>{
 const h=harness();h.responses.push(response(429,page(),'90'));h.render('q=a');await h.advance(200);assert.equal(h.calls.length,1);h.render('q=b');await h.advance(200);assert.equal(h.calls.length,1);assert.match(h.render('q=b').error,/wait/);await h.advance(30000);assert.equal(h.calls.length,1);
 h.render('q=b').retry();h.render('q=b');await h.advance(200);h.setHidden(true);h.setHidden(false);await flush();assert.equal(h.calls.length,1);
 await h.advance(epoch+90199-h.clock);h.setHidden(false);await flush();assert.equal(h.calls.length,1);await h.advance(1);h.responses.push(response(200,page({marker:'allowed'})));h.setHidden(false);await flush();assert.equal(h.calls.length,2);assert.equal(h.render('q=b').data.marker,'allowed');h.unmount();
});
test('Hook second-response cooldown cannot be cleared by a new query',async()=>{
 const h=harness();h.responses.push(response(503,page(),'1'),response(503,page(),'60'));h.render();await h.advance(1200);assert.equal(h.calls.length,2);h.render('q=next');await h.advance(200);await h.advance(30000);h.setHidden(false);await flush();assert.equal(h.calls.length,2);h.unmount();
});
test('Hook hidden state aborts a pending wait and does not poll until visible',async()=>{
 const h=harness();h.responses.push(response(503,page(),'1'));h.render();await h.advance(200);h.setHidden(true);await h.advance(40000);assert.equal(h.calls.length,1);assert.equal(h.calls[0].signal.aborted,true);h.responses.push(response());h.setHidden(false);await flush();assert.equal(h.calls.length,2);h.unmount();
});
test('Hook never fetches while disabled or initially hidden',async()=>{
 const h=harness();h.render('q=a',false);await h.advance(60000);assert.equal(h.calls.length,0);h.setHidden(true);h.render('q=a',true);await h.advance(60000);assert.equal(h.calls.length,0);h.setHidden(false);await flush();assert.equal(h.calls.length,1);h.unmount();
});
test('Hook total 12-second signal budget includes the retry delay and second request',async()=>{
 const h=harness();h.responses.push(response(503,page(),'5'),(_url,{signal})=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true})));h.render();await h.advance(5200);assert.equal(h.calls.length,2);await h.advance(7000);assert.equal(h.calls[1].signal.aborted,true);assert.equal(h.render().loading,false);h.unmount();
});
test('Basket cooldown is shared with the separate library hook and newly mounted instances',async()=>{
 const h=harness();h.responses.push(response(429,page(),'90'));h.render('dealIds=walmart-123',true,'basket');await h.advance(200);assert.equal(h.calls.length,1);h.render('q=library',true,'library');await h.advance(200);await h.advance(30000);assert.equal(h.calls.length,1);h.render('q=third',true,'newly-mounted');await h.advance(200);h.setHidden(false);await flush();assert.equal(h.calls.length,1);assert.match(h.render('q=library',true,'library').error,/wait/);h.unmount();
});
test('An already waiting short retry stops when the other hook receives a longer cooldown',async()=>{
 const h=harness(),first=gate(),second=gate();h.responses.push(()=>first.promise,()=>second.promise);h.render('dealIds=walmart-123',true,'basket');h.render('q=library',true,'library');await h.advance(200);assert.equal(h.calls.length,2);first.resolve(response(429,page(),'1'));second.resolve(response(429,page(),'90'));await flush();await h.advance(1000);assert.equal(h.calls.length,2,'The shorter inline retry must not bypass the longer endpoint deadline');h.unmount();
});
