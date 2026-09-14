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
import vm from 'node:vm';
const site=process.env.FEED_TEST_SITE||fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(site+'/package.json'),ts=require('typescript');
const compile=source=>ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
let feedSource=readFileSync(process.env.FEED_MODULE||site+'/lib/feed.ts','utf8');
if(process.env.FEED_TEST_WIDER_WAIT==='1')feedSource=feedSource.replace('const SHARED_WAIT_MS=2500;','const SHARED_WAIT_MS=5000;').replace('[0,80,160,320,400,400,400,400]','[0,100,200,400,800,1000,1000,1000]');
const feedCode=compile(feedSource),loadCode=file=>compile(readFileSync(site+'/lib/'+file,'utf8'));
const engine={},coupons={},search={},freshness={};
runFeedModule(loadCode('product-search.ts'),{exports:search,URL});
runFeedModule(loadCode('source-freshness.ts'),{exports:freshness,Date,TypeError});
runFeedModule(loadCode('feed-query.ts'),{exports:engine,require:key=>{if(key==='./feed-object')return feedObject;if(key==='./feed-timing'||key==='../../../lib/feed-timing')return feedTiming;if(key==='./shopping-facets')return shoppingFacets;if(key==='./shopping-filters')return shoppingFilters;if(key==='./coupons')return coupons;if(key==='./product-search')return search;if(key==='./source-freshness')return freshness;throw Error('Unexpected engine import '+key);},Date,URLSearchParams,Buffer,atob,btoa,TypeError});
runFeedModule(loadCode('coupons.ts'),{exports:coupons,Date});
const epoch=Date.parse('2026-09-13T12:00:00Z');
const query=value=>new URLSearchParams(value);
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
function harness(){
 let now=epoch,timerId=0,revision='revision-a',catalogDelay=0,decodeDelay=0,builds=0,prepares=0,decodes=0;
 const timers=new Map(),records=new Map(),locks=new Map(),events=[],hooks={},lifetimes=[];
 class Clock extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
 const timeout=(fn,ms)=>{timers.set(++timerId,{at:now+ms,fn});return timerId;};
 const sleep=ms=>new Promise(resolve=>timeout(resolve,ms));
 const flush=async()=>{for(let i=0;i<100;i++)await Promise.resolve();};
 const advance=async target=>{assert.ok(target>=now);for(;;){await flush();let earliest=null;for(const [id,timer]of timers)if(timer.at<=target&&(!earliest||timer.at<earliest.timer.at||timer.at===earliest.timer.at&&id<earliest.id))earliest={id,timer};if(!earliest)break;now=earliest.timer.at;timers.delete(earliest.id);earliest.timer.fn();}now=target;await flush();};
 const drive=async promise=>{let settled=false,value,error;promise.then(result=>{value=result;settled=true;},failure=>{error=failure;settled=true;});for(let count=0;!settled&&count<100;count++){await flush();if(settled)break;assert.ok(timers.size,'Operation stalled without a deadline');await advance(Math.min(...[...timers.values()].map(t=>t.at)));}assert.ok(settled,'Operation exceeded test scheduler bound');if(error)throw error;return value;};
 const rows=Array.from({length:40},(_,i)=>({id:'item-'+String(i).padStart(2,'0'),source:'fixture',retailer:'Fixture',retailerId:'fixture',title:'Thing '+i,category:'electronics',price:i+1,originalPrice:(i+1)*2,currency:'USD',discount:50,image:'',url:'https://example.test/'+i,condition:'new',availability:'unknown',firstSeen:new Date(epoch-1000).toISOString(),lastChecked:new Date(epoch).toISOString(),availableAt:null,endsAt:null,coupon:null,note:null,reference:'Previous',validUntil:epoch+60000,sourceLocation:{postalCode:i%2?'01001':'10001'}}));
 const storage={
  getRecord:async key=>{events.push({type:'read',key,at:now});const override=await hooks.read?.(key);if(override)return override.value;const record=records.get(key);return record&&record.until>now?record.value:null;},
  putRecord:async(key,kind,value,until)=>{events.push({type:'put',key,kind,at:now});await hooks.put?.(key,kind);records.set(key,{value,until});},
  claim:async(key,owner,ttl)=>{events.push({type:'claim',key,owner,at:now});const old=locks.get(key);if(old&&old.until>now)return false;locks.set(key,{owner,until:now+ttl});return true;},
  release:async(key,owner)=>{events.push({type:'release',key,owner,at:now});if(locks.get(key)?.owner===owner)locks.delete(key);},
 };
 function instance(){const exports={};const dependencies={
  './scanner':{revision:async()=>revision,catalog:async()=>{builds++;events.push({type:'catalog',at:now});if(catalogDelay)await sleep(catalogDelay);return{deals:rows,sources:[{id:'fixture',name:'Fixture',state:'live',count:rows.length,checkedAt:new Date(epoch).toISOString(),message:'Fixture'}],updatedAt:new Date(epoch).toISOString(),scanning:false};}},
  './storage':storage,'./security':{digest:async value=>createHash('sha256').update(value).digest('hex')},'./stores':{retailerDirectory:[],nearbyBrands:[]},'./catalog':{categoryIds:['electronics']},'./coupons':coupons,
  './feed-query':{...engine,createFeedEngine:input=>{const actual=engine.createFeedEngine(input);return{...actual,prepareCatalog:(...args)=>{prepares++;return actual.prepareCatalog(...args);}};}},
  './feed-codec':{encodeSnapshot:async value=>value,decodeSnapshot:async value=>{decodes++;if(decodeDelay)await sleep(decodeDelay);return value;}},
  'cloudflare:workers':{waitUntil:promise=>lifetimes.push(promise.catch(()=>{}))},
 };runFeedModule(feedCode,{exports,require:key=>{if(key==='./feed-object')return feedObject;if(key==='./feed-timing'||key==='../../../lib/feed-timing')return feedTiming;assert.ok(Object.hasOwn(dependencies,key),key);return dependencies[key];},AbortController,Date:Clock,Error,TypeError,URLSearchParams,crypto:webcrypto,setTimeout:timeout,clearTimeout:id=>{assert.notEqual(id,undefined);timers.delete(id);}});return exports;}
 return{instance,events,records,locks,rows,hooks,timers,lifetimes,drive,advance,flush,sleep,get now(){return now;},get builds(){return builds;},get prepares(){return prepares;},get decodes(){return decodes;},catalogDelay:ms=>catalogDelay=ms,decodeDelay:ms=>decodeDelay=ms,revision:value=>revision=value,lock:()=>`feed-v7:build:${revision}:${Math.floor(now/10000)}`};
}

for(const delay of [3000,4200])test(`A live cold owner publishing at ${delay} ms serves two ZIP peers without duplicate preparation`,async()=>{
 const h=harness(),leader=h.instance(),a=h.instance(),b=h.instance();h.catalogDelay(delay);h.decodeDelay(180);
 const first=leader.feed(query('limit=24&sort=best'));await h.flush();assert.equal(h.builds,1);
 const second=a.feed(query('sourceZip=10001&limit=24&sort=best')),third=b.feed(query('sourceZip=01001&limit=1&sort=newest'));
 const results=await h.drive(Promise.all([first,second,third]));assert.ok(results.every(page=>page.ok));assert.equal(h.builds,1);assert.equal(h.prepares,1);assert.equal(new Set(results.map(page=>page.snapshot.id.split('.')[0])).size,1);assert.equal(new Set(results.map(page=>page.snapshot.id)).size,3);assert.equal(results[1].totalMatching,20);assert.equal(results[2].totalMatching,20);assert.equal(results[2].results.length,1);assert.equal(h.events.filter(e=>e.type==='release').length,1);assert.equal(h.timers.size,0);
 const stored=JSON.stringify([...h.records]);assert.doesNotMatch(stored,/sourceZip/,'query filters must not become shared storage keys or persisted query objects');
});

test('The wider wait still limits pointer reads and never steals an abandoned live lease',async()=>{
 const h=harness(),a=h.instance(),lock=h.lock();h.locks.set(lock,{owner:'abandoned',until:epoch+20000});
 await assert.rejects(h.drive(a.feed(query('sourceZip=10001'))),a.FeedBusy);assert.ok(h.now>=epoch+4000&&h.now<=epoch+5000);assert.equal(h.builds,0);assert.equal(h.locks.get(lock).owner,'abandoned');assert.equal(h.events.filter(e=>e.type==='claim').length,1);assert.equal(h.events.filter(e=>e.type==='release').length,0);assert.ok(h.events.filter(e=>e.type==='read').length<=10);assert.equal(h.timers.size,0);
 await h.advance(epoch+20000);assert.equal((await h.drive(a.feed(query('sourceZip=10001')))).ok,true);assert.equal(h.builds,1);assert.equal(h.prepares,1);
});

test('A late valid pointer cannot continue into snapshot retrieval after the five-second deadline',async()=>{
 const h=harness(),a=h.instance(),lock=h.lock(),late=deferred();h.locks.set(lock,{owner:'other',until:epoch+20000});let reads=0;
 h.hooks.read=async key=>{if(key.includes(':latest:')&&++reads===2){await late.promise;return{value:{id:'00000000-0000-4000-8000-000000000000',expiresAt:epoch+120000}};}};
 await assert.rejects(h.drive(a.feed(query())),a.FeedBusy);assert.equal(h.now,epoch+5000);const before=h.events.length;late.resolve();await h.flush();assert.equal(h.events.length,before);assert.equal(h.decodes,0);assert.equal(h.timers.size,0);
});

test('A waited ZIP page expires rows and coupons using response time, then preserves its cursor binding',async()=>{
 const h=harness(),leader=h.instance(),peer=h.instance();h.catalogDelay(3000);h.decodeDelay(180);h.rows[0].validUntil=epoch+3400;h.rows[2].coupon='SAVE';h.rows[2].promotions=[{id:'save',code:'SAVE',label:'Save one dollar',type:'amount',value:1,requirements:[],stackWith:[],expiresAt:new Date(epoch+3400).toISOString()}];
 const first=leader.feed(query('limit=1&sort=price'));await h.flush();const second=peer.feed(query('sourceZip=10001&limit=1&sort=price'));const [original,page]=await h.drive(Promise.all([first,second]));assert.equal(original.ok,true);assert.equal(page.ok,true);assert.equal(page.results[0].id,'item-02');assert.equal(page.results[0].coupon,null);assert.equal(page.results[0].filterPrice,3);assert.equal(page.summary.totalCurrent,39);assert.equal(page.totalMatching,19);assert.equal(page.summary.localZipCounts.find(row=>row.postalCode==='10001').count,19);
 const continuation=await h.drive(peer.feed(query('sourceZip=10001&limit=1&sort=price&cursor='+encodeURIComponent(page.nextCursor))));assert.equal(continuation.results[0].id,'item-04');assert.equal(continuation.snapshot.id,page.snapshot.id);
 const wrongZip=await h.drive(peer.feed(query('sourceZip=01001&limit=1&sort=price&cursor='+encodeURIComponent(page.nextCursor))));assert.equal(wrongZip.ok,false);assert.equal(wrongZip.code,'RESET_REQUIRED');assert.equal(h.builds,1);
});

test('The owner still rejects a catalog read that finishes after its twenty-second fence',async()=>{
 const h=harness(),a=h.instance();h.catalogDelay(20001);await assert.rejects(h.drive(a.feed(query())),a.FeedBusy);assert.equal(h.prepares,0);assert.equal(h.events.filter(e=>e.type==='put').length,0);
 assert.equal(h.now,epoch+20000);assert.equal(h.locks.size,1,'raw catalog read must drain before owned cleanup');
 await h.advance(epoch+20001);assert.equal(h.locks.size,0);h.catalogDelay(0);assert.equal((await h.drive(a.feed(query()))).ok,true);
});
