import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createHash,webcrypto,randomUUID} from 'node:crypto';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const SITE=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(SITE+'/package.json'),ts=require('typescript');
const BASE=1789370400500;
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
const flush=async()=>{for(let i=0;i<180;i++)await Promise.resolve();};
const watch=promise=>{const state={done:false};promise.then(value=>Object.assign(state,{done:true,value}),error=>Object.assign(state,{done:true,error}));return state;};

export function harness(){
 let now=BASE,rev='revision-a',nextTimer=0;
 const hooks={},events=[],records=new Map(),locks=new Map(),timers=new Map(),background=[],logs=[],workerEnv={};
 const rows=Array.from({length:60},(_,i)=>({id:'fixture-'+i,source:'fixture',retailer:'Fixture',retailerId:'fixture',title:'Product '+i,category:'electronics',price:i+10,originalPrice:(i+10)*2,currency:'USD',discount:50,image:'',url:'https://example.test/'+i,condition:'new',availability:'unknown',firstSeen:new Date(BASE-1000).toISOString(),lastChecked:new Date(BASE-1000).toISOString(),availableAt:null,endsAt:null,coupon:null,note:null,reference:'Previous',validUntil:BASE+300000}));
 const timer=(callback,delay=0)=>{const id=++nextTimer;timers.set(id,{callback,at:now+Math.max(0,Number(delay)||0)});return id;};
 const clear=id=>timers.delete(id);
 class Clock extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
 const observed=(method,details={})=>events.push({method,at:now,...details});
 const rawRecord=key=>{const row=records.get(key);return row&&(!row.expiresAt||row.expiresAt>now)?row.value:null;};
 const storage={
  config:()=>({}),storageName:()=> 'D1',
  getRecord:async key=>{observed('getRecord',{key});await hooks.getRecord?.(key);return rawRecord(key);},
  putRecord:async(key,kind,value,expiresAt)=>{observed('put:start',{key,kind});await hooks.putRecord?.(key,kind,value);records.set(key,{value,expiresAt});observed('put:finish',{key,kind});},
  claim:async(key,owner,ttl)=>{observed('claim:start',{key,owner});const old=locks.get(key),won=!old||old.until<=now;if(won)locks.set(key,{owner,until:now+ttl});await hooks.claim?.(key,owner,won);observed('claim:finish',{key,owner,won});return won;},
  release:async(key,owner)=>{observed('release:start',{key,owner});await hooks.release?.(key,owner);if(locks.get(key)?.owner===owner)locks.delete(key);observed('release:finish',{key,owner});},
 };
 // Fault injection models the SQL guard; a separate SQLite test runs the real helper.
 const guardedPublish=async(...args)=>{
   observed('pointer:guard:start',{args});await hooks.publishPointer?.(...args);
   const x=typeof args[0]==='object'?args[0]:null;
   if(!x)throw Error('Adapt pointer helper positional signature: '+args.map(v=>typeof v).join(','));
   const key=x.key??x.pointerKey,lock=x.lock??x.lockName??key?.replace('feed-v7:latest:','feed-v7:build:'),owner=x.owner,id=x.id??x.pointer?.id;
   const expiresAt=x.expiresAt??x.pointer?.expiresAt,deadline=x.deadlineAt??x.deadline??x.publicationDeadline;
   if(!key||!lock||!owner||!id||!expiresAt||!deadline)throw Error('Adapt pointer helper object signature: '+Object.keys(x).join(','));
   const lease=locks.get(lock),won=lease?.owner===owner&&lease.until>now&&deadline>now&&expiresAt>now;
   if(won)records.set(key,{value:{id,expiresAt},expiresAt});observed('pointer:guard:finish',{key,won});return won;
 };
 storage.publishFeedPointer=guardedPublish;
 function instance(){
  const cache=new Map(),overrides=new Map();
  const globals={Date:Clock,Error,TypeError,DOMException,URL,URLSearchParams,Buffer,TextEncoder,TextDecoder,ReadableStream,Response,Request,AbortController,AbortSignal,atob,btoa,crypto:webcrypto,performance:{now:()=>now-BASE},setTimeout:timer,clearTimeout:clear,setInterval:()=>{throw Error('No interval expected');},clearInterval:clear,console:{error:(...args)=>logs.push(args),info:(...args)=>logs.push(args),warn:(...args)=>logs.push(args)}};
  const override=(file,value)=>overrides.set(path.resolve(SITE,file),value);
  override('lib/storage.ts',storage);
  override('lib/scanner.ts',{revision:async()=>{observed('revision:start');await hooks.revision?.();observed('revision:finish');return rev;},catalog:async()=>{observed('catalog:start');await hooks.catalog?.();observed('catalog:finish');return{deals:rows,sources:[{id:'fixture',name:'Fixture',state:'live',count:rows.length,checkedAt:new Date(BASE).toISOString(),message:'Fixture'}],updatedAt:new Date(BASE).toISOString(),scanning:true,storage:'D1'};}});
  override('lib/security.ts',{digest:async value=>createHash('sha256').update(value).digest('hex')});
  override('lib/stores.ts',{retailerDirectory:[{id:'fixture'}],nearbyBrands:[]});
  override('lib/catalog.ts',{categoryIds:['electronics']});
  override('lib/feed-codec.ts',{MAX_MULTIPART_ENCODED_BYTES:32100000,MAX_RAW_BYTES:24000000,encodeSnapshot:async prepared=>{observed('encode:start');await hooks.encode?.();observed('encode:finish');return{encoding:'test-fixture',data:'x',rawBytes:1,payload:prepared};},decodeSnapshot:async encoded=>{observed('decode:start');await hooks.decode?.();observed('decode:finish');return encoded.payload;}});
  const worker={env:workerEnv,waitUntil:promise=>{observed('waitUntil');background.push(promise);void promise.catch(()=>{});}};
  function load(file){
   file=path.resolve(SITE,file);if(overrides.has(file))return overrides.get(file);if(cache.has(file))return cache.get(file);if(file.endsWith('.json'))return JSON.parse(readFileSync(file,'utf8'));
   const exports={};cache.set(file,exports);
   const source=readFileSync(file,'utf8'),code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
   vm.runInNewContext(code,{...globals,exports,require:key=>{if(key==='cloudflare:workers')return worker;if(!key.startsWith('.'))return require(key);const base=path.resolve(path.dirname(file),key),resolved=[base,base+'.ts',base+'.mjs',base+'.js',base+'.json'].find(existsSync);if(!resolved)throw Error('Unresolved '+key);return load(resolved);}}, {filename:file});return exports;
  }
  const route=load('app/api/feed/route.ts');
  return{get:(params='',signal)=>watch(route.GET(new Request('https://example.test/api/feed'+(params?'?'+params:''),{signal}))),load};
 }
 const advance=async ms=>{const target=now+ms;for(let i=0;i<2000;i++){await flush();const pending=[...timers].filter(([,t])=>t.at<=target).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!pending){now=target;await flush();return;}const [id,t]=pending;now=t.at;timers.delete(id);t.callback();}throw Error('Timer loop');};
 const settled=async state=>{await flush();assert(state.done,'Expected operation to have settled');if(state.error)throw state.error;return state.value;};
 return{instance,storage,hooks,events,records,locks,timers,background,logs,rows,workerEnv,advance,settled,now:()=>now,revision:value=>rev=value,count:method=>events.filter(e=>e.method===method).length};
}


test('hung revision coalesces and rejects within bound without launching a late build',async()=>{
 const h=harness(),a=h.instance(),g=deferred();h.hooks.revision=()=>g.promise;
 const requests=Array.from({length:12},()=>a.get());await flush();assert.equal(h.count('revision:start'),1);
 await h.advance(13000);for(const p of requests)assert.equal((await h.settled(p)).status,503);
 const again=Array.from({length:12},()=>a.get());await flush();for(const p of again)assert.equal((await h.settled(p)).status,503);assert.equal(h.count('revision:start'),1);
 delete h.hooks.revision;g.resolve();await flush();assert.equal(h.count('catalog:start'),0);assert.equal(h.count('claim:start'),0);
 const healthy=a.get();assert.equal((await h.settled(healthy)).status,200);
});

test('four hung pointer raw drains retain admission slots after result deadlines',async()=>{
 const h=harness(),a=h.instance(),gates=[];h.hooks.getRecord=key=>{if(key.includes(':latest:')){const g=deferred();gates.push(g);return g.promise;}};
 const work=[];for(let i=0;i<4;i++){h.revision('rev-'+i);work.push(a.get());await flush();}
 assert.equal(gates.length,4);await h.advance(25000);for(const p of work)assert.equal((await h.settled(p)).status,503);
 h.revision('rev-fifth');assert.equal((await h.settled(a.get())).status,503);assert.equal(gates.length,4);assert.equal(h.count('claim:start'),0);
 delete h.hooks.getRecord;for(const g of gates)g.resolve();await flush();assert.equal(h.count('claim:start'),0);assert.equal(h.count('decode:start'),0);
 assert.equal((await h.settled(a.get())).status,200);
});

test('hung cursor reads coalesce, time out, and cannot decode late',async()=>{
 const h=harness(),seed=h.instance(),initial=await h.settled(seed.get());assert.equal(initial.status,200);const page=await initial.json();assert(page.nextCursor);
 const a=h.instance(),g=deferred(),before=h.count('decode:start');h.hooks.getRecord=key=>key.includes(':snapshot:')?g.promise:undefined;
 const path='cursor='+encodeURIComponent(page.nextCursor),jobs=Array.from({length:10},()=>a.get(path));await flush();const reads=h.events.filter(e=>e.method==='getRecord'&&e.key.includes(':snapshot:')).length;assert.equal(reads,1);
 await h.advance(13000);for(const p of jobs)assert.equal((await h.settled(p)).status,503);
 delete h.hooks.getRecord;g.resolve();await flush();assert.equal(h.count('decode:start'),before);
 assert.equal((await h.settled(a.get(path))).status,200);
});

test('cursor and latest jobs share the same four heavy admission slots',async()=>{
 const h=harness(),seed=h.instance(),response=await h.settled(seed.get()),page=await response.json(),a=h.instance(),gates=[];
 h.hooks.getRecord=key=>{if(key.includes(':latest:')){const g=deferred();gates.push(g);return g.promise;}};
 for(let i=0;i<4;i++){h.revision('new-'+i);a.get();await flush();}
 const before=h.events.filter(e=>e.method==='getRecord'&&e.key.includes(':snapshot:')).length;
 assert.equal((await h.settled(a.get('cursor='+encodeURIComponent(page.nextCursor)))).status,503);
 assert.equal(h.events.filter(e=>e.method==='getRecord'&&e.key.includes(':snapshot:')).length,before);
 delete h.hooks.getRecord;for(const g of gates)g.resolve();await h.advance(25000);
});

test('claim=true delivered after deadline cannot publish or release a replacement owner',async()=>{
 const h=harness(),a=h.instance(),g=deferred();h.hooks.claim=()=>g.promise;const work=a.get();await flush();assert.equal(h.count('claim:start'),1);const claim=h.events.find(e=>e.method==='claim:start');
 await h.advance(25000);assert.equal((await h.settled(work)).status,503);assert.equal(h.count('catalog:start'),0);assert.equal(h.count('release:start'),0);
 h.locks.set(claim.key,{owner:'replacement',until:h.now()+20000});delete h.hooks.claim;g.resolve();await flush();assert.equal(h.count('catalog:start'),0);assert.equal(h.locks.get(claim.key).owner,'replacement');assert(h.events.filter(e=>e.method==='release:start').every(e=>e.owner===claim.owner));
});

test('started snapshot write drains after timeout with no pointer or early release',async()=>{
 const h=harness(),a=h.instance(),g=deferred();h.hooks.putRecord=(_key,kind)=>kind==='feed-snapshot'?g.promise:undefined;const work=a.get();await flush();assert(h.events.some(e=>e.method==='put:start'&&e.kind==='feed-snapshot'));
 await h.advance(25000);assert.equal((await h.settled(work)).status,503);assert.equal(h.count('release:start'),0);assert.equal(h.count('pointer:guard:start'),0);
 delete h.hooks.putRecord;g.resolve();await flush();assert.equal(h.count('pointer:guard:start'),0);assert(!h.events.some(e=>e.method==='put:start'&&e.kind==='feed-pointer'));assert.equal(h.count('release:start'),1);
 h.revision('healthy-after-drain');assert.equal((await h.settled(a.get())).status,200);
});

test('one aborted caller cannot cancel a shared build still needed by another caller',async()=>{
 const h=harness(),a=h.instance(),g=deferred(),controller=new AbortController();h.hooks.catalog=()=>g.promise;
 const first=a.get('',controller.signal);await flush();const second=a.get();await flush();assert.equal(h.count('catalog:start'),1);controller.abort();await flush();assert(first.done,'Aborted caller should stop waiting');assert(!second.done,'Peer should remain waiting');
 if(first.value)assert.notEqual(first.value.status,503,'Client abort is not a real returned server503');
 delete h.hooks.catalog;g.resolve();assert.equal((await h.settled(second)).status,200);assert.equal(h.count('catalog:start'),1);
});

test('pointer persistence queued past deadline cannot admit a late publication',async()=>{
 const h=harness(),a=h.instance(),g=deferred();h.hooks.publishPointer=()=>g.promise;const work=a.get();await flush();assert.equal(h.count('pointer:guard:start'),1);
 await h.advance(25000);assert.equal((await h.settled(work)).status,503);assert.equal(h.count('release:start'),0);
 delete h.hooks.publishPointer;g.resolve();await flush();assert.equal(h.events.find(e=>e.method==='pointer:guard:finish').won,false);assert(![...h.records.keys()].some(key=>key.includes(':latest:')));
});

test('failed release cannot hold response or heavy slots and release jobs remain capped',async()=>{
 const h=harness(),a=h.instance(),g=deferred();h.hooks.catalog=async()=>{throw Error('Injected catalog failure');};h.hooks.release=()=>g.promise;
 for(let i=0;i<8;i++){h.revision('release-test-'+i);const result=a.get();await flush();assert.equal((await h.settled(result)).status,503);}
 assert.equal(h.count('catalog:start'),8,'Cleanup must not consume all heavy admission slots');assert(h.count('release:start')<=2,'Only the proposed two cleanup jobs may remain pending');
 delete h.hooks.release;delete h.hooks.catalog;g.resolve();await flush();h.revision('recovered');assert.equal((await h.settled(a.get())).status,200);
});

test('rejected multipart read still retains its stalled raw siblings in admission accounting',async()=>{
 const h=harness(),seed=h.instance(),initial=await h.settled(seed.get()),page=await initial.json(),id=page.snapshot.id.split('.')[0];
 const key=[...h.records.keys()].find(k=>k.endsWith(':snapshot:'+id));assert(key);
 h.records.set(key,{value:{encoding:'gzip-base64-parts',parts:3,dataLength:1800016,rawBytes:1},expiresAt:h.now()+120000});
 for(let i=0;i<3;i++)h.records.set(key+':part:'+i,{value:{snapshot:id,index:i,data:'x'.repeat(i===2?16:900000)},expiresAt:h.now()+120000});
 const a=h.instance(),siblings=deferred(),latestGates=[];
 h.hooks.getRecord=k=>{if(k===key+':part:0')throw Error('Injected part read failure');if(k===key+':part:1'||k===key+':part:2')return siblings.promise;if(k.includes(':latest:')){const g=deferred();latestGates.push(g);return g.promise;}};
 const cursor=a.get('cursor='+encodeURIComponent(page.nextCursor));await flush();await h.advance(13000);assert.equal((await h.settled(cursor)).status,503);
 for(let i=0;i<3;i++){h.revision('sibling-'+i);a.get();await flush();}
 assert.equal(latestGates.length,3);h.revision('no-fifth-job');assert.equal((await h.settled(a.get())).status,503);assert.equal(latestGates.length,3);
 delete h.hooks.getRecord;siblings.resolve();for(const g of latestGates)g.resolve();await h.advance(25000);
});

test('late R2 GET body cancellation remains owned after the read result and retains heavy admission',async()=>{
 const h=harness(),seed=h.instance(),first=await h.settled(seed.get()),page=await first.json(),id=page.snapshot.id.split('.')[0];
 const key=[...h.records.keys()].find(k=>k.endsWith(':snapshot:'+id));
 const manifest={encoding:'gzip-base64-r2',dataLength:900004,rawBytes:1,expiresAt:h.now()+120000,etag:'fake-etag'};
 h.records.set(key,{value:manifest,expiresAt:manifest.expiresAt});
 const fetched=deferred(),cancellation=deferred();let cancels=0,gets=0;
 h.workerEnv.BUCKET={get:()=>{gets++;return fetched.promise;}};
 const a=h.instance(),read=a.get('cursor='+encodeURIComponent(page.nextCursor));await flush();assert.equal(gets,1);
 await h.advance(6000);assert.equal((await h.settled(read)).status,503);
 fetched.resolve({body:new ReadableStream({cancel(){cancels++;return cancellation.promise;}})});await flush();assert.equal(cancels,1);
 const gates=[];h.hooks.getRecord=k=>{if(k.includes(':latest:')){const g=deferred();gates.push(g);return g.promise;}};
 for(let i=0;i<3;i++){h.revision('r2-other-'+i);a.get();await flush();}assert.equal(gates.length,3);
 h.revision('r2-capacity');assert.equal((await h.settled(a.get())).status,503);assert.equal(gates.length,3);
 cancellation.resolve();await flush();a.get();await flush();assert.equal(gates.length,4,'Only actual cancellation drain frees the prior R2 slot');
 delete h.hooks.getRecord;for(const g of gates)g.resolve();await h.advance(25000);
});

test('hung encoding stops callers at 12s, retains owner through 20s, then prevents late writes',async()=>{
 const h=harness(),a=h.instance(),gate=deferred();h.hooks.encode=()=>gate.promise;
 const request=a.get();await flush();assert.equal(h.count('encode:start'),1);
 await h.advance(12000);assert.equal((await h.settled(request)).status,503);assert.equal(h.count('release:start'),0);
 assert(h.logs.some(args=>args[0]==='feed_request_failed'&&args[1]?.code==='request_timeout'&&args[1]?.failedStage==='load'));
 await h.advance(8000);assert(h.logs.some(args=>args[0]==='feed_prepare_timing'&&args[1]?.code==='operation_timeout'&&args[1]?.failedStage==='encode'));
 gate.resolve();delete h.hooks.encode;await flush();assert.equal(h.count('put:start'),0);assert.equal(h.count('pointer:guard:start'),0);assert.equal(h.count('release:start'),1);
});

test('failed catalog retains raw read ownership until its last sibling resolves',async()=>{
 const h=harness(),a=h.instance(),gate=deferred();
 // The actual scanner is separately inspected; this captures its allSettled contract at the feed boundary.
 h.hooks.catalog=()=>Promise.allSettled([Promise.reject(Error('read failed')),gate.promise]).then(results=>{for(const r of results)if(r.status==='rejected')throw r.reason;});
 const request=a.get();await h.advance(25000);assert.equal((await h.settled(request)).status,503);assert.equal(h.count('release:start'),0);
 gate.resolve();await flush();assert.equal(h.count('release:start'),1);assert.equal(h.count('encode:start'),0);
});

test('pre-aborted request performs no revision reads or builds and returns499',async()=>{
 const h=harness(),a=h.instance(),c=new AbortController();c.abort();assert.equal((await h.settled(a.get('',c.signal))).status,499);assert.equal(h.events.filter(e=>e.method==='revision:start'||e.method==='claim:start'||e.method==='catalog:start').length,0);assert(!h.logs.some(args=>args[0]==='feed_request_failed'));
});
