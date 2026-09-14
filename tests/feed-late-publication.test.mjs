import {runFeedModule} from './feed-module-harness.mjs';
import * as feedObject from '../lib/feed-object.ts';
import {feedTiming} from './feed-timing-harness.mjs';
import * as shoppingFacets from '../lib/shopping-facets.ts';
import * as shoppingFilters from '../lib/shopping-filters.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {webcrypto,createHash} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import vm from 'node:vm';
const site=process.env.FEED_TEST_SITE||fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(site+'/package.json'),ts=require('typescript');
const compile=path=>ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const code=compile(process.env.FEED_MODULE||site+'/lib/feed.ts');
const engine={},coupons={},search={};
runFeedModule(compile(site+'/lib/product-search.ts'),{exports:search,URL});
const freshness={};runFeedModule(compile(site+'/lib/source-freshness.ts'),{exports:freshness,Date,TypeError});
runFeedModule(compile(site+'/lib/feed-query.ts'),{exports:engine,require:key=>{if(key==='./feed-object')return feedObject;if(key==='./feed-timing'||key==='../../../lib/feed-timing')return feedTiming;if(key==='./shopping-facets')return shoppingFacets;if(key==='./shopping-filters')return shoppingFilters;if(key==='cloudflare:workers')return {waitUntil:()=>{}};if(key==='./coupons')return coupons;if(key==='./product-search')return search;if(key==='./source-freshness')return freshness;throw Error('Unexpected import '+key);},Date,URLSearchParams,Buffer,atob,btoa,TypeError});
runFeedModule(compile(site+'/lib/coupons.ts'),{exports:coupons,Date});
const start=Date.parse('2026-09-13T12:00:00Z');
const gate=()=>{let resolve;return {promise:new Promise(done=>resolve=done),resolve:value=>resolve(value)};};
const query=value=>new URLSearchParams(value);
function harness(){
 let now=start,rev='rev-a',builds=0,decodes=0,prepares=0,encodes=0;
 const records=new Map(),locks=new Map(),events=[],hooks={},activeTimers=new Set();
 const rows=Array.from({length:40},(_,i)=>({id:'item-'+String(i).padStart(2,'0'),source:'fixture',retailer:'Fixture',retailerId:'fixture',title:'Thing '+i,category:'electronics',price:i+1,originalPrice:(i+1)*2,currency:'USD',discount:50,image:'',url:'https://example.test/'+i,condition:'new',availability:'unknown',firstSeen:new Date(start-1000).toISOString(),lastChecked:new Date(start).toISOString(),availableAt:null,endsAt:null,coupon:null,note:null,reference:'Previous',validUntil:start+60000}));
 class Clock extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
 const storage={
  getRecord:async key=>{events.push(['read',key]);const changed=await hooks.read?.(key);return changed?.override?changed.value:records.get(key)||null;},
  putRecord:async(key,kind,value,until)=>{events.push(['put',key]);await hooks.put?.(key,kind,value,until);records.set(key,value);},
  claim:async(key,owner,ttl)=>{events.push(['claim',key,owner]);const prev=locks.get(key);if(prev&&prev.until>now)return false;locks.set(key,{owner,until:now+ttl});await hooks.claim?.(key,owner);return true;},
  release:async(key,owner)=>{events.push(['release',key,owner]);if(locks.get(key)?.owner===owner)locks.delete(key);},
 };
 function instance(){const exports={};const dependencies={
  './scanner':{revision:async()=>rev,catalog:async()=>{builds++;await hooks.catalog?.();return {deals:rows,sources:[{id:'fixture',name:'Fixture',state:'live',count:rows.length,checkedAt:new Date(start).toISOString(),message:'Fixture'}],updatedAt:new Date(start).toISOString(),scanning:false};}},
  './storage':storage,'./security':{digest:async value=>createHash('sha256').update(value).digest('hex')},'./stores':{retailerDirectory:[],nearbyBrands:[]},'./catalog':{categoryIds:['electronics']},'./coupons':coupons,
  './feed-query':{...engine,createFeedEngine:dependencies=>{const actual=engine.createFeedEngine(dependencies);return {...actual,prepareCatalog:(...args)=>{prepares++;return actual.prepareCatalog(...args);}};}},
  './feed-codec':{encodeSnapshot:async value=>{encodes++;await hooks.encode?.();return value;},decodeSnapshot:async value=>{decodes++;await hooks.decode?.();return value;}},
 };runFeedModule(code,{exports,require:key=>{if(key==='./feed-object')return feedObject;if(key==='./feed-timing'||key==='../../../lib/feed-timing')return feedTiming;if(key==='cloudflare:workers')return {waitUntil:()=>{}};assert.ok(Object.hasOwn(dependencies,key),key);return dependencies[key];},AbortController,Date:Clock,Error,TypeError,URLSearchParams,crypto:webcrypto,
  setTimeout:(fn,ms)=>{const timer=setTimeout(()=>{activeTimers.delete(timer);fn();},ms);activeTimers.add(timer);return timer;},clearTimeout:timer=>{assert.notEqual(timer,undefined);activeTimers.delete(timer);clearTimeout(timer);}});return exports;}
 return {instance,records,locks,events,hooks,rows,activeTimers,advance:ms=>now+=ms,setRevision:value=>rev=value,get builds(){return builds;},get decodes(){return decodes;},get prepares(){return prepares;},get encodes(){return encodes;},lock:()=>`feed-v7:build:${rev}:${Math.floor(now/10000)}`};
}
for(const publishAfter of [1450,2100])test(`Cold peer accepts publication after ${publishAfter} ms plus 180 ms decode without a second build`,async()=>{
 const h=harness(),began=gate(),a=h.instance(),b=h.instance();h.hooks.catalog=async()=>{began.resolve();await pause(publishAfter);};h.hooks.decode=()=>pause(180);
 const first=a.feed(query('sort=newest&limit=24'));await began.promise;const second=b.feed(query('retailer=fixture&sort=price&limit=24'));
 const out=await Promise.all([first,second]);assert.ok(out.every(x=>x.ok));assert.equal(out[0].snapshot.id.split('.')[0],out[1].snapshot.id.split('.')[0]);assert.notEqual(out[0].snapshot.id,out[1].snapshot.id);assert.equal(h.builds,1);assert.equal(h.prepares,1);assert.equal(h.events.filter(x=>x[0]==='release').length,1);assert.equal(h.activeTimers.size,0);
});
test('Expired owner cannot start preparation after a late catalog read and next call recovers',async()=>{
 const h=harness(),a=h.instance();h.hooks.catalog=()=>h.advance(20001);await assert.rejects(a.feed(query()),a.FeedBusy);assert.equal(h.builds,1);assert.equal(h.prepares,0);assert.equal(h.events.filter(x=>x[0]==='put').length,0);assert.equal(h.locks.size,0);
 h.hooks.catalog=null;assert.equal((await a.feed(query())).ok,true);assert.equal(h.builds,2);assert.equal(h.prepares,1);
});
test('Expired owner cannot publish after a delayed encode',async()=>{
 const h=harness(),a=h.instance();h.hooks.encode=()=>h.advance(20000);await assert.rejects(a.feed(query()),a.FeedBusy);assert.equal(h.encodes,1);assert.equal(h.events.filter(x=>x[0]==='put').length,0);assert.equal(h.locks.size,0);
});
test('Late snapshot storage write cannot be followed by pointer publication',async()=>{
 const h=harness(),a=h.instance();h.hooks.put=(_key,kind)=>{if(kind==='feed-snapshot')h.advance(20001);};await assert.rejects(a.feed(query()),a.FeedBusy);
 assert.equal(h.events.filter(x=>x[0]==='put'&&x[1].includes(':snapshot:')).length,1);assert.equal(h.events.filter(x=>x[0]==='put'&&x[1].includes(':latest:')).length,0);assert.equal(h.locks.size,0);
});
test('An already issued late pointer write is not claimed to be cancelable, and its result is not memoized',async()=>{
 const h=harness(),a=h.instance();h.hooks.put=(_key,kind)=>{if(kind==='feed-pointer')h.advance(20001);};await assert.rejects(a.feed(query()),a.FeedBusy);
 assert.equal(h.events.filter(x=>x[0]==='put').length,2);assert.equal(h.locks.size,0);
});
test('Slow lease acquisition fails before catalog work and does not release a replacement owner',async()=>{
 const h=harness(),a=h.instance();const originalLock=h.lock();h.hooks.claim=(key)=>{h.advance(20001);h.locks.set(key,{owner:'replacement',until:start+40000});};
 await assert.rejects(a.feed(query()),a.FeedBusy);assert.equal(h.builds,0);assert.equal(h.locks.get(originalLock).owner,'replacement');assert.equal(h.events.filter(x=>x[0]==='put').length,0);
});
test('Late post-claim pointer lookup fails before catalog work',async()=>{
 const h=harness(),a=h.instance();let reads=0;h.hooks.read=key=>{if(key.includes(':latest:')&&++reads===2)h.advance(20000);};
 await assert.rejects(a.feed(query()),a.FeedBusy);assert.equal(h.builds,0);assert.equal(h.prepares,0);assert.equal(h.locks.size,0);
});
test('Waited real-engine page rechecks row expiry, coupon expiry, summary and cursor bindings',async()=>{
 const h=harness(),a=h.instance(),b=h.instance(),started=gate(),proceed=gate();
 h.rows[0].validUntil=start+1000;h.rows[1].endsAt=new Date(start+1000).toISOString();
 h.rows[2].coupon='SAVE';h.rows[2].promotions=[{id:'save',code:'SAVE',label:'Save two dollars',type:'amount',value:2,requirements:[],stackWith:[],expiresAt:new Date(start+1000).toISOString()}];
 h.hooks.encode=async()=>{started.resolve();await proceed.promise;};
 const leader=a.feed(query('limit=1&sort=price'));await started.promise;const waiter=b.feed(query('limit=1&sort=price'));await pause(20);h.advance(1001);proceed.resolve();const out=await Promise.all([leader,waiter]);
 assert.equal(out[1].ok,true);assert.equal(out[1].results[0].id,'item-02');assert.equal(out[1].results[0].filterPrice,3);assert.equal(out[1].results[0].coupon,null);assert.equal(out[1].summary.totalCurrent,38);assert.equal(out[1].summary.sources[0].count,38);assert.ok(!out[1].highlights.some(x=>['item-00','item-01'].includes(x.id)));
 const next=await b.feed(query('limit=1&sort=price&cursor='+encodeURIComponent(out[1].nextCursor)));assert.equal(next.results[0].id,'item-03');assert.equal(next.snapshot.id,out[1].snapshot.id);
 const wrong=await b.feed(query('limit=1&sort=price&q=wrong&cursor='+encodeURIComponent(out[1].nextCursor)));assert.equal(wrong.ok,false);assert.equal(wrong.code,'RESET_REQUIRED');assert.equal(h.builds,1);
});
test('Shared wait remains bounded on a stalled read; late valid pointer starts no decode',async()=>{
 const h=harness(),a=h.instance(),stalled=gate();h.locks.set(h.lock(),{owner:'foreign',until:start+20000});let reads=0;
 h.hooks.read=async key=>{if(key.includes(':latest:')&&++reads===2){await stalled.promise;return {override:true,value:{id:'00000000-0000-4000-8000-000000000000',expiresAt:start+120000}};}};
 const before=performance.now();await assert.rejects(a.feed(query()),a.FeedBusy);assert.ok(performance.now()-before>=4500&&performance.now()-before<6000);assert.equal(h.builds,0);assert.equal(h.locks.get(h.lock()).owner,'foreign');assert.equal(h.activeTimers.size,0);
 const events=h.events.length;stalled.resolve();await pause(20);assert.equal(h.events.length,events);assert.equal(h.decodes,0);
});
