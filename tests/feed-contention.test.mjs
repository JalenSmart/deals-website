import {runFeedModule} from './feed-module-harness.mjs';
import * as feedObject from '../lib/feed-object.ts';
import {feedTiming} from './feed-timing-harness.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {webcrypto,createHash,randomUUID} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
const site=process.env.FEED_TEST_SITE||fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(site+'/package.json'),ts=require('typescript');
const text=readFileSync(process.env.FEED_MODULE||site+'/lib/feed.ts','utf8');
const compiled=ts.transpileModule(text,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const start=Date.parse('2026-09-13T07:00:00Z');
const gate=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
function harness(){
  const records=new Map(),locks=new Map(),events=[],timers=[],activeTimers=new Map(),clearedTimers=[];let time=start,revision='rev-a',builds=0,decodes=0,fail=false,onRead=null,onBuild=null,onDecode=null;
  const digest=async value=>createHash('sha256').update(value).digest('hex');
  class Clock extends Date{constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}}
  const storage={getRecord:async key=>{events.push(['read',key]);if(onRead){const result=await onRead(key);if(result?.override)return result.value;}return records.get(key)||null;},
    putRecord:async(key,kind,value)=>{events.push(['put',key]);records.set(key,value);},
    claim:async(key,owner)=>{events.push(['claim',key]);if(locks.has(key))return false;locks.set(key,owner);return true;},
    release:async(key,owner)=>{events.push(['release',key]);assert.equal(locks.get(key),owner);locks.delete(key);}};
  const scanner={revision:async()=>revision,catalog:async()=>{builds++;if(onBuild)await onBuild();if(fail)throw Error('Storage failed');return {deals:[],scanning:false};}};
  function instance(){const exports={};const stubs={
    './scanner':scanner,'./storage':storage,'./security':{digest},'./coupons':{bestCouponPlan:()=>null},'./stores':{retailerDirectory:[],nearbyBrands:[]},'./catalog':{categoryIds:[]},
    './feed-query':{cursorSnapshotId:cursor=>cursor,createFeedEngine:()=>({
      queryFromParams:params=>{if(params.has('invalid'))throw new TypeError('Invalid query');return {query:{q:params.get('q')||'',sort:params.get('sort')||'best'},cursor:params.get('cursor'),limit:24};},
      prepareCatalog:(_data,options)=>({rows:[],expiresAt:time+120000,revision:options.revision,asOf:time}),
      createQuerySnapshot:(prepared,query,{id})=>({prepared,query,id}),page:value=>({ok:true,id:value.id,revision:value.prepared.revision,asOf:value.prepared.asOf}),
    })},'./feed-codec':{encodeSnapshot:async x=>x,decodeSnapshot:async x=>{decodes++;events.push(['decode']);return onDecode?await onDecode(x):x;}},};
    runFeedModule(compiled,{exports,require:key=>{if(key==='./feed-object')return feedObject;if(key==='./feed-timing'||key==='../../../lib/feed-timing')return feedTiming;if(key==='cloudflare:workers')return {waitUntil:()=>{}};assert.ok(Object.hasOwn(stubs,key),key);return stubs[key];},AbortController,Date:Clock,Error,TypeError,Promise,Map,Set,URLSearchParams,crypto:webcrypto,
      setTimeout:(fn,delay)=>{timers.push(delay);const handle=setTimeout(()=>{activeTimers.delete(handle);fn();},delay);activeTimers.set(handle,delay);return handle;},
      clearTimeout:handle=>{assert.notEqual(handle,undefined,'Do not pass undefined to the Worker timer API');if(activeTimers.has(handle)){clearedTimers.push(activeTimers.get(handle));activeTimers.delete(handle);}clearTimeout(handle);}});return exports;}
  return {instance,records,locks,events,timers,activeTimers,clearedTimers,get builds(){return builds;},get decodes(){return decodes;},advance:ms=>{time+=ms;},rev:value=>{revision=value;},fail:value=>{fail=value;},onBuild:value=>{onBuild=value;},onRead:value=>{onRead=value;},onDecode:value=>{onDecode=value;},
    publish:(rev='rev-a',expires=time+120000)=>{const id=randomUUID();records.set(`feed-v7:snapshot:${id}`,{rows:[],revision:rev,expiresAt:expires,asOf:time});records.set(`feed-v7:latest:${rev}:${Math.floor(time/10000)}`,{id,expiresAt:expires});return id;}};
}
const query=value=>new URLSearchParams(value);

test('same-isolate sorts/searches share one in-flight build but keep distinct query-bound IDs',async()=>{
  const h=harness(),started=gate(),release=gate(),a=h.instance();h.onBuild(async()=>{started.resolve();await release.promise;});
  const first=a.feed(query('sort=price-desc'));await started.promise;
  const second=a.feed(query('sort=ending-soon')),third=a.feed(query('q=private-looking-search'));
  await pause(0);assert.equal(h.builds,1);assert.equal(h.events.filter(x=>x[0]==='claim').length,1);
  release.resolve();const result=await Promise.all([first,second,third]);
  assert.equal(new Set(result.map(x=>x.id.split('.')[0])).size,1);assert.equal(new Set(result.map(x=>x.id)).size,3);
  assert.ok(!JSON.stringify([...h.records]).includes('private-looking-search'));
});

test('a second isolate waits for the first owner shared pointer without a second catalog build',async()=>{
  const h=harness(),started=gate(),release=gate(),a=h.instance(),b=h.instance();h.onBuild(async()=>{started.resolve();await release.promise;});
  const first=a.feed(query());await started.promise;const second=b.feed(query());
  await pause(25);release.resolve();const result=await Promise.all([first,second]);
  assert.equal(h.builds,1);assert.equal(result[0].id,result[1].id);assert.equal(h.events.filter(x=>x[0]==='release').length,1);
});

test('failed local flight is removed and the next request can build again',async()=>{
  const h=harness(),a=h.instance();h.fail(true);
  const out=await Promise.allSettled([a.feed(query()),a.feed(query('q=other'))]);assert.ok(out.every(x=>x.status==='rejected'));assert.equal(h.builds,1);assert.equal(h.locks.size,0);
  h.fail(false);assert.equal((await a.feed(query())).ok,true);assert.equal(h.builds,2);
});

test('shared pointer timeout is bounded and never releases a foreign owner or starts duplicate work',async()=>{
  const h=harness(),a=h.instance();h.locks.set(`feed-v7:build:rev-a:${Math.floor(start/10000)}`,'other');
  const began=performance.now();await assert.rejects(a.feed(query()),a.FeedBusy);
  const duration=performance.now()-began;assert.ok(duration>=4000&&duration<6000,duration);
  assert.equal(h.builds,0);assert.equal(h.events.filter(x=>x[0]==='claim').length,1);assert.equal(h.events.filter(x=>x[0]==='release').length,0);
  assert.ok(h.events.filter(x=>x[0]==='read').length<=10);
});

test('expired or different-revision pointer is never returned while waiting',async()=>{
  const h=harness(),a=h.instance(),key=`feed-v7:latest:rev-a:${Math.floor(start/10000)}`;
  h.locks.set(key.replace(':latest:',':build:'),'other');h.publish('rev-a',start-1);
  let reads=0;h.onRead(async k=>{if(k===key&&++reads===3){const id=h.publish('rev-b');return {override:true,value:{id,expiresAt:start+120000}};}return null;});
  await assert.rejects(a.feed(query()),a.FeedBusy);assert.equal(h.builds,0);
});

test('new revision and status bucket do not join old-key flights',async()=>{
  const h=harness(),a=h.instance(),release=gate();h.onBuild(()=>release.promise);
  const old=a.feed(query());await pause(0);h.rev('rev-b');const newer=a.feed(query());await pause(0);h.advance(10000);const bucket=a.feed(query());await pause(0);
  assert.equal(h.builds,3);release.resolve();const result=await Promise.all([old,newer,bucket]);
  assert.equal(result[0].revision,'rev-a');assert.equal(result[1].revision,'rev-b');assert.equal(result[2].revision,'rev-b');assert.equal(new Set(result.map(x=>x.id)).size,3);
});

test('pointer recheck after acquiring a lease still avoids a duplicate build',async()=>{
  const h=harness(),a=h.instance();let pointerReads=0,original;
  h.onRead(async key=>{if(key.includes(':latest:')&&++pointerReads===1){original=h.publish();return {override:true,value:null};}return null;});
  const result=await a.feed(query());assert.equal(result.id.split('.')[0],original);assert.equal(h.builds,0);assert.equal(h.events.filter(x=>x[0]==='release').length,1);
});

test('invalid query never participates in catalog flights or storage IO',async()=>{
  const h=harness(),a=h.instance();await assert.rejects(a.feed(query('invalid=1')),TypeError);assert.equal(h.events.length,0);assert.equal(h.builds,0);
});

test('pending trusted revision churn is bounded without reusing another revision',async()=>{
  const h=harness(),a=h.instance(),release=gate();h.onBuild(()=>release.promise);const pending=[];
  for(let i=0;i<4;i++){h.rev('rev-'+i);pending.push(a.feed(query()));await pause(0);}
  h.rev('rev-over-limit');await assert.rejects(a.feed(query()),a.FeedBusy);assert.equal(h.builds,4);
  release.resolve();await Promise.all(pending);assert.equal((await a.feed(query())).revision,'rev-over-limit');assert.equal(h.builds,5);
});

test('shared wait deadline also bounds a stalled pointer read and late completion has no side effects',async()=>{
  const h=harness(),a=h.instance(),stalled=gate(),key=`feed-v7:latest:rev-a:${Math.floor(start/10000)}`;
  h.locks.set(key.replace(':latest:',':build:'),'other');let reads=0;
  h.onRead(async k=>{if(k===key&&++reads===2){await stalled.promise;return {override:true,value:null};}return null;});
  const began=performance.now();await assert.rejects(a.feed(query()),a.FeedBusy);assert.ok(performance.now()-began<6000);
  const before=h.events.length;stalled.resolve();await pause(20);assert.equal(h.events.length,before);assert.equal(h.builds,0);
  h.onRead(null);const published=h.publish();assert.equal((await a.feed(query())).id.split('.')[0],published);
});

test('old cursor reads bypass latest flights and expired cursors do not start new builds',async()=>{
  const h=harness(),a=h.instance(),release=gate();const id=h.publish('older');h.onBuild(()=>release.promise);
  const latest=a.feed(query());await pause(0);
  const cursor=await a.feed(query('cursor='+id+'.querybinding'));assert.equal(cursor.revision,'older');assert.equal(h.builds,1);
  h.records.get(`feed-v7:snapshot:${id}`).expiresAt=start-1;
  const expired=await a.feed(query('cursor='+id+'.querybinding'));assert.equal(expired.ok,false);assert.equal(expired.code,'RESET_REQUIRED');assert.equal(h.builds,1);
  release.resolve();await latest;
});

test('late valid pointer cannot start a snapshot read or decode after the wait deadline',async()=>{
  const h=harness(),a=h.instance(),stalled=gate(),key=`feed-v7:latest:rev-a:${Math.floor(start/10000)}`,id=randomUUID();
  h.records.set(`feed-v7:snapshot:${id}`,{rows:[],revision:'rev-a',expiresAt:start+120000,asOf:start});
  h.locks.set(key.replace(':latest:',':build:'),'other');let reads=0;
  h.onRead(async k=>{if(k===key&&++reads===2){await stalled.promise;return {override:true,value:{id,expiresAt:start+120000}};}return null;});
  await assert.rejects(a.feed(query()),a.FeedBusy);const before=h.events.length;
  stalled.resolve();await pause(25);
  assert.deepEqual(h.events.slice(before),[]);assert.equal(h.decodes,0);assert.equal(h.activeTimers.size,0);
});

test('late valid encoded snapshot cannot start decoding after the wait deadline',async()=>{
  const h=harness(),a=h.instance(),stalled=gate(),key=`feed-v7:latest:rev-a:${Math.floor(start/10000)}`,id=randomUUID();
  const encoded={rows:[],revision:'rev-a',expiresAt:start+120000,asOf:start};
  h.locks.set(key.replace(':latest:',':build:'),'other');let reads=0;
  h.onRead(async k=>{if(k===key&&++reads===2)return {override:true,value:{id,expiresAt:start+120000}};
    if(k===`feed-v7:snapshot:${id}`){await stalled.promise;return {override:true,value:encoded};}return null;});
  await assert.rejects(a.feed(query()),a.FeedBusy);const before=h.events.length;
  stalled.resolve();await pause(25);
  assert.deepEqual(h.events.slice(before),[]);assert.equal(h.decodes,0);assert.equal(h.activeTimers.size,0);
});

test('a decode already underway is discarded before validation when its result arrives late',async()=>{
  const h=harness(),a=h.instance(),stalled=gate(),key=`feed-v7:latest:rev-a:${Math.floor(start/10000)}`,id=randomUUID();
  h.records.set(`feed-v7:snapshot:${id}`,{});h.locks.set(key.replace(':latest:',':build:'),'other');let reads=0,validated=0;
  h.onRead(async k=>k===key&&++reads===2?{override:true,value:{id,expiresAt:start+120000}}:null);
  h.onDecode(async()=>{await stalled.promise;return {get rows(){validated++;return [];},revision:'rev-a',expiresAt:start+120000,asOf:start};});
  await assert.rejects(a.feed(query()),a.FeedBusy);assert.equal(h.decodes,1);
  const before=h.events.length;stalled.resolve();await pause(25);
  assert.equal(validated,0);assert.deepEqual(h.events.slice(before),[]);assert.equal(h.activeTimers.size,0);
});

test('deadline clears and settles a pending inter-attempt delay without another read',async()=>{
  const h=harness(),a=h.instance(),key=`feed-v7:latest:rev-a:${Math.floor(start/10000)}`;let reads=0;
  h.locks.set(key.replace(':latest:',':build:'),'other');
  h.onRead(async k=>{if(k===key&&++reads===3)await pause(500);return null;});
  await assert.rejects(a.feed(query()),a.FeedBusy);
  assert.equal(h.activeTimers.size,0);assert.ok(h.clearedTimers.some(delay=>delay>0&&delay<5000),'deadline cancels a pending retry delay');
  const before=h.events.length;await pause(125);assert.equal(h.events.length,before);
});


test('same-revision previous bucket serves during contention without a second build',async()=>{
 const h=harness(),id=h.publish(),a=h.instance();h.advance(10000);
 const lock='feed-v7:build:rev-a:'+Math.floor((start+10000)/10000);h.locks.set(lock,'foreign');
 const result=await a.feed(query('q=private-fallback-query'));
 assert.equal(result.id.split('.')[0],id);assert.equal(result.asOf,start);assert.equal(h.builds,0);assert.equal(h.locks.get(lock),'foreign');
 assert(!JSON.stringify([...h.records]).includes('private-fallback-query'));assert.equal(h.activeTimers.size,0);
});

test('fallback memo cannot extend its fifteen-second observation age',async()=>{
 const h=harness(),id=h.publish(),a=h.instance();h.advance(10000);h.locks.set('feed-v7:build:rev-a:'+Math.floor((start+10000)/10000),'foreign');
 assert.equal((await a.feed(query())).id.split('.')[0],id);h.advance(5000);
 await assert.rejects(a.feed(query()),a.FeedBusy);assert.equal(h.builds,0);
});

test('a changed revision cannot use the preceding revision as a fallback',async()=>{
 const h=harness();h.publish();h.advance(10000);h.rev('rev-b');const a=h.instance();h.locks.set('feed-v7:build:rev-b:'+Math.floor((start+10000)/10000),'foreign');
 await assert.rejects(a.feed(query()),a.FeedBusy);assert.equal(h.builds,0);
});

test('revision is rechecked after fallback storage read and stale candidate is rejected',async()=>{
 const h=harness();h.publish();h.advance(10000);const a=h.instance(),oldKey='feed-v7:latest:rev-a:'+Math.floor(start/10000);
 h.locks.set('feed-v7:build:rev-a:'+Math.floor((start+10000)/10000),'foreign');
 h.onRead(async key=>{if(key===oldKey)h.rev('rev-b');return null;});
 await assert.rejects(a.feed(query()),a.FeedBusy);assert.equal(h.builds,0);
});

test('future or expired prior snapshot is not a usable contention fallback',async()=>{
 for(const invalid of ['future','expired']){
  const h=harness(),id=h.publish();h.advance(10000);const a=h.instance();h.locks.set('feed-v7:build:rev-a:'+Math.floor((start+10000)/10000),'foreign');
  const prepared=h.records.get('feed-v7:snapshot:'+id);if(invalid==='future')prepared.asOf=start+10001;else prepared.expiresAt=start+9999;
  await assert.rejects(a.feed(query()),a.FeedBusy);assert.equal(h.builds,0);
 }
});

test('stalled prior-pointer read is bounded by existing shared deadline; late result cannot decode',async()=>{
 const h=harness(),id=h.publish(),a=h.instance(),stalled=gate();h.advance(10000);h.locks.set('feed-v7:build:rev-a:'+Math.floor((start+10000)/10000),'foreign');
 const oldKey='feed-v7:latest:rev-a:'+Math.floor(start/10000);h.onRead(async key=>{if(key===oldKey)await stalled.promise;return null;});
 const began=performance.now();await assert.rejects(a.feed(query()),a.FeedBusy);assert(performance.now()-began<6000);const before=h.events.length;
 stalled.resolve();await pause(20);assert.equal(h.events.length,before);assert.equal(h.decodes,0);assert.equal(h.activeTimers.size,0);
});

test('an old cursor remains snapshot-bound while the latest request uses a short fallback',async()=>{
 const h=harness(),id=h.publish(),a=h.instance();h.advance(10000);h.locks.set('feed-v7:build:rev-a:'+Math.floor((start+10000)/10000),'foreign');
 const first=await a.feed(query());h.advance(6000);
 const old=await a.feed(query('cursor='+first.id));assert.equal(old.id.split('.')[0],id);assert.equal(h.builds,0);
});

test('fallback query bindings remain distinct while sharing the retained public snapshot',async()=>{
 const h=harness(),id=h.publish(),a=h.instance();h.advance(10000);h.locks.set('feed-v7:build:rev-a:'+Math.floor((start+10000)/10000),'foreign');
 const result=await Promise.all([a.feed(query('q=one')),a.feed(query('q=two'))]);
 assert.equal(result[0].id.split('.')[0],id);assert.equal(result[1].id.split('.')[0],id);assert.notEqual(result[0].id,result[1].id);
});
