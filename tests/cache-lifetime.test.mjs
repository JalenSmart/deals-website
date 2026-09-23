import {feedTiming} from './feed-timing-harness.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash,webcrypto} from 'node:crypto';
import {setImmediate as turn,setTimeout as pause} from 'node:timers/promises';
import {runFeedModule} from './feed-module-harness.mjs';

const site=process.env.CACHE_LIFETIME_SITE||fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(site+'/package.json'),ts=require('typescript');
const actual=async path=>import(pathToFileURL(site+'/lib/'+path));
const [queryModule,catalogModule,couponsModule,candidateModule,codecModule]=await Promise.all([
  actual('feed-query.ts'),actual('catalog.ts'),actual('coupons.ts'),actual('coupon-catalog.ts'),actual('feed-codec.ts'),
]);
const compiled={};
for(const name of ['feed','coupon-feed'])compiled[name]=ts.transpileModule(await readFile(site+'/lib/'+name+'.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const epoch=Date.parse('2026-09-13T20:00:01Z');
function gate(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
const item=(id,title)=>({id:'walmart-'+id,source:'walmart',retailerId:'walmart',retailer:'Walmart',title,category:'clothing',price:10,originalPrice:20,currency:'USD',discount:50,image:'',url:'https://www.walmart.com/ip/'+id,condition:'new',availability:'unknown',firstSeen:new Date(epoch-2000).toISOString(),lastChecked:new Date(epoch-1000).toISOString(),availableAt:null,endsAt:null,coupon:null,note:null,reference:'Advertised reference',validUntil:epoch+120000,couponCandidates:[{id:'candidate-'+id,title:'Extra saving',code:null,requirements:['Check eligibility.'],additionalSavingCents:100}]});
async function until(check){const deadline=performance.now()+5000;while(!check()&&performance.now()<deadline)await pause(10);assert.ok(check(),'Expected mocked async stage was not reached');}

function harness(kind){
  const s={clock:epoch,revision:'r1',deals:[item(123,'Alpha shirt'),item(456,'Beta shirt')],reads:0,writes:0,claims:0,releases:0,readGate:null,writeGate:null,releaseGate:null,readError:null,writeError:null,registrations:[],records:new Map(),locks:new Map()};
  class Clock extends Date{static now(){return s.clock;}}
  const read=async()=>{s.reads++;await s.readGate?.promise;if(s.readError)throw s.readError;return structuredClone(s.deals);};
  const storage={
    readDeals:read,
    getRecord:async key=>{const r=s.records.get(key);return r&&r.until>s.clock?structuredClone(r.value):null;},
    putRecord:async(key,kind,value,until)=>{s.writes++;await s.writeGate?.promise;if(s.writeError)throw s.writeError;s.records.set(key,{kind,value:structuredClone(value),until});},
    claim:async(key,owner,ttl)=>{s.claims++;const old=s.locks.get(key);if(old&&old.until>s.clock)return false;s.locks.set(key,{owner,until:s.clock+ttl});return true;},
    release:async(key,owner)=>{s.releases++;await s.releaseGate?.promise;if(s.locks.get(key)?.owner===owner)s.locks.delete(key);},
  };
  const deps={
    'cloudflare:workers':{waitUntil(promise){assert.equal(typeof promise?.then,'function');const entry={promise,state:'pending',value:undefined,reason:undefined};s.registrations.push(entry);promise.then(value=>{entry.state='fulfilled';entry.value=value;},reason=>{entry.state='rejected';entry.reason=reason;});}},
    './storage':storage,
    './scanner':{revision:async()=>s.revision,catalog:async()=>({deals:await read(),sources:[],updatedAt:new Date(s.clock).toISOString(),scanning:false})},
    './security':{digest:async text=>createHash('sha256').update(text).digest('hex')},
    './stores':{retailerDirectory:[],nearbyBrands:[]},'./catalog':catalogModule,'./coupons':couponsModule,'./feed-query':queryModule,'./coupon-catalog':candidateModule,'./feed-codec':codecModule,
  };
  const exports={};runFeedModule(compiled[kind],{exports,require:key=>{if(key==='./feed-timing'||key==='../../../lib/feed-timing')return feedTiming;assert.ok(key in deps,'Unexpected import '+key);return deps[key];},Date:Clock,crypto:webcrypto,URLSearchParams,URL,Map,Set,Array,Object,Number,Math,JSON,Promise,Error,TypeError,RangeError,setTimeout,clearTimeout,btoa,atob});
  return {s,call:query=>(kind==='feed'?exports.feed:exports.couponFeed)(new URLSearchParams(query)),rows:result=>kind==='feed'?result.results:result.rows};
}

for(const kind of ['feed','coupon-feed']){
  test(kind+': concurrent public queries register one shared build before storage completes',{timeout:5000},async()=>{
    const {s,call,rows}=harness(kind);s.readGate=gate();
    const first=call('q=Alpha');await until(()=>s.reads===1);
    assert.equal(s.registrations.length,1);assert.equal(s.registrations[0].state,'pending');
    const second=call('q=Beta');await turn();assert.equal(s.reads,1);assert.equal(s.claims,1);assert.equal(s.registrations.length,1);
    s.readGate.resolve();const [a,b]=await Promise.all([first,second]);
    assert.equal(rows(a).length,1);assert.equal(rows(b).length,1);assert.ok(rows(a)[0].title.includes('Alpha'));assert.ok(rows(b)[0].title.includes('Beta'));
    assert.equal(await s.registrations[0].promise,undefined);assert.equal(s.registrations[0].state,'fulfilled');assert.equal(s.locks.size,0);
    await call('');assert.equal(s.reads,1);assert.equal(s.registrations.length,1,'A memo hit must not add another lifetime promise');
  });

  test(kind+': failed shared reads settle the background promise while both clients retain the real error',{timeout:5000},async()=>{
    const {s,call}=harness(kind);s.readGate=gate();s.readError=new Error('synthetic database unavailable');
    const callers=Promise.allSettled([call('q=Alpha'),call('q=Beta')]);await until(()=>s.reads===1);assert.equal(s.registrations.length,1);
    s.readGate.resolve();const results=await callers;assert.ok(results.every(r=>r.status==='rejected'&&r.reason===s.readError));
    assert.equal(await s.registrations[0].promise,undefined);assert.equal(s.registrations[0].state,'fulfilled');assert.equal(s.records.size,0);assert.equal(s.locks.size,0);
    s.readError=null;s.readGate=null;await call('q=Alpha');assert.equal(s.reads,2);assert.equal(s.registrations.length,2);assert.equal(await s.registrations[1].promise,undefined);
  });

  test(kind+': cache publication failure is not mistaken for a successful client response or memo',{timeout:5000},async()=>{
    const {s,call}=harness(kind);s.writeGate=gate();s.writeError=new Error('synthetic snapshot write failed');
    const callers=Promise.allSettled([call('q=Alpha'),call('q=Beta')]);await until(()=>s.writes===1);assert.equal(s.registrations.length,1);assert.equal(s.registrations[0].state,'pending');
    s.writeGate.resolve();const results=await callers;assert.ok(results.every(r=>r.status==='rejected'&&r.reason===s.writeError));
    assert.equal(await s.registrations[0].promise,undefined);assert.equal(s.records.size,0);assert.equal(s.locks.size,0);
    s.writeError=null;s.writeGate=null;await call('');assert.equal(s.reads,2);assert.equal(s.registrations.length,2);assert.ok(s.records.size>0);
  });

  test(kind+': registered lifetime includes lease release and then settles without another client',{timeout:5000},async()=>{
    const {s,call}=harness(kind);s.releaseGate=gate();
    let clientState='pending';const client=call('').then(value=>{clientState='fulfilled';return value;});
    await until(()=>s.releases===1);assert.equal(s.registrations.length,1);assert.equal(s.registrations[0].state,'pending');assert.equal(clientState,'pending');assert.equal(s.locks.size,1);
    s.releaseGate.resolve();await s.registrations[0].promise;await client;assert.equal(s.registrations[0].state,'fulfilled');assert.equal(s.locks.size,0);
  });

  test(kind+': settled failed flights release all four capacity slots and allow the rejected key to retry',{timeout:5000},async()=>{
    const {s,call}=harness(kind);s.readGate=gate();s.readError=new Error('synthetic batch read failure');
    const pending=[];
    for(let n=0;n<4;n++){s.revision='bounded-'+n;pending.push(call('').then(value=>({value}),reason=>({reason})));await until(()=>s.reads===n+1);}
    assert.equal(s.registrations.length,4);s.revision='fifth';await assert.rejects(call(''));assert.equal(s.reads,4);assert.equal(s.registrations.length,4);
    s.readGate.resolve();const failures=await Promise.all(pending);assert.ok(failures.every(r=>r.reason===s.readError));
    await Promise.all(s.registrations.map(entry=>entry.promise));assert.ok(s.registrations.every(entry=>entry.state==='fulfilled'));assert.equal(s.locks.size,0);
    s.readGate=null;s.readError=null;
    await call('q=Alpha');assert.equal(s.reads,5);assert.equal(s.registrations.length,5);
    s.revision='bounded-0';await call('q=Beta');assert.equal(s.reads,6);assert.equal(s.registrations.length,6);assert.equal(s.locks.size,0);
  });
}
