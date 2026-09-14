import {runFeedModule} from './feed-module-harness.mjs';
import * as feedObject from '../lib/feed-object.ts';
import {feedTiming} from './feed-timing-harness.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
const site=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(site+'/package.json'),ts=require('typescript');
const source=readFileSync(site+'/lib/feed.ts','utf8');
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const epoch=Date.parse('2026-09-14T01:00:00Z');
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
const flush=async()=>{for(let i=0;i<50;i++)await Promise.resolve();};
function harness(partCount=3){
 let now=epoch,active=0,peak=0,releases=0,locked=false;
 const events=[],pending=new Map(),records=new Map();
 class Clock extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
 const prepared={rows:[],revision:'same',asOf:epoch,expiresAt:epoch+120000};
 const exports={};
 const stubs={
  'cloudflare:workers':{waitUntil(){}},'./scanner':{revision:async()=> 'same',catalog:async()=>({deals:[{id:'one',validUntil:epoch+120000}]})},
  './storage':{claim:async()=>{locked=true;return true;},release:async()=>{events.push(['release']);releases++;locked=false;},getRecord:async key=>records.get(key)||null,
   putRecord:async(key,kind,value,expiresAt)=>{events.push(['start',kind,value.index]);if(kind==='feed-snapshot-part'){active++;peak=Math.max(peak,active);const gate=deferred();pending.set(value.index,gate);try{await gate.promise;}finally{active--;}}records.set(key,value);events.push(['finish',kind,value.index,expiresAt]);}},
  './security':{digest:async()=> 'a'.repeat(64)},'./coupons':{},'./catalog':{categoryIds:[]},'./stores':{retailerDirectory:[],nearbyBrands:[]},
  './feed-codec':{encodeSnapshot:async()=>({encoding:'gzip-base64',data:'x'.repeat(partCount*900000-100),rawBytes:1000}),decodeSnapshot:async()=>prepared},
  './feed-query':{cursorSnapshotId:()=>'',createFeedEngine:()=>({queryFromParams:()=>({query:{},limit:24,cursor:null}),prepareCatalog:()=>prepared,createQuerySnapshot:()=>({}),page:()=>({ok:true})})},
 };
 runFeedModule(code,{exports,require:key=>{if(key==='./feed-object')return feedObject;if(key==='./feed-timing'||key==='../../../lib/feed-timing')return feedTiming;assert.ok(Object.hasOwn(stubs,key),key);return stubs[key];},AbortController,Date:Clock,URLSearchParams,crypto:webcrypto,setTimeout,clearTimeout,Error,TypeError});
 return{events,pending,records,get active(){return active;},get peak(){return peak;},get releases(){return releases;},get locked(){return locked;},advance:ms=>now+=ms,feed:()=>exports.feed(new URLSearchParams())};
}
test('all three real-size chunks start together; manifest and pointer wait for every chunk',async()=>{
 const h=harness(),work=h.feed();await flush();assert.deepEqual([...h.pending.keys()],[0,1,2]);assert.equal(h.peak,3);assert.equal(h.records.size,0);
 h.pending.get(2).resolve();h.pending.get(0).resolve();await flush();assert.equal([...h.records.values()].some(v=>v.encoding==='gzip-base64-parts'),false);assert.equal(h.releases,0);
 h.pending.get(1).resolve();assert.equal((await work).ok,true);
 assert.deepEqual(h.events.filter(e=>e[0]==='finish').map(e=>e[1]),['feed-snapshot-part','feed-snapshot-part','feed-snapshot-part','feed-snapshot','feed-pointer']);
 assert.ok(h.events.filter(e=>e[0]==='finish').every(e=>e[3]===epoch+120000));assert.equal(h.releases,1);
});
test('larger snapshots never exceed four in-flight writes',async()=>{
 const h=harness(9),work=h.feed();await flush();assert.deepEqual([...h.pending.keys()],[0,1,2,3]);
 for(const index of [0,1,2,3])h.pending.get(index).resolve();await flush();assert.deepEqual([...h.pending.keys()],[0,1,2,3,4,5,6,7]);
 for(const index of [4,5,6,7])h.pending.get(index).resolve();await flush();assert.equal(h.pending.size,9);h.pending.get(8).resolve();await work;
 assert.equal(h.peak,4);assert.equal(h.active,0);assert.equal(h.releases,1);
});
test('a failed chunk drains siblings, keeps the lease until settled, and publishes nothing',async()=>{
 const h=harness(6),work=h.feed(),failure=assert.rejects(work,/injected failure/);await flush();h.pending.get(0).reject(Error('injected failure'));await flush();assert.equal(h.releases,0);assert.equal(h.locked,true);assert.equal(h.pending.size,4);
 for(const index of [1,2,3])h.pending.get(index).resolve();await failure;assert.equal(h.pending.size,4);assert.equal(h.active,0);assert.equal(h.releases,1);assert.equal(h.locked,false);
 assert.equal(h.events.some(e=>e[0]==='start'&&['feed-snapshot','feed-pointer'].includes(e[1])),false);
});
test('an expired lease after a batch prevents both later chunks and publication',async()=>{
 const h=harness(6),work=h.feed(),failure=assert.rejects(work,/feed is updating/);await flush();h.advance(20000);for(const gate of h.pending.values())gate.resolve();await failure;
 assert.equal(h.pending.size,4);assert.equal(h.releases,1);assert.equal(h.events.some(e=>e[0]==='start'&&e[1]==='feed-snapshot'),false);
});
test('an expired lease after the last batch also prevents manifest and pointer publication',async()=>{
 const h=harness(),work=h.feed(),failure=assert.rejects(work,/feed is updating/);await flush();h.advance(20000);for(const gate of h.pending.values())gate.resolve();await failure;
 assert.equal(h.pending.size,3);assert.equal(h.releases,1);assert.equal(h.events.some(e=>e[0]==='start'&&e[1]==='feed-snapshot'),false);
});
