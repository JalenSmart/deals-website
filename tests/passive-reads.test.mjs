import {runFeedModule} from './feed-module-harness.mjs';
import {feedTiming} from './feed-timing-harness.mjs';
import * as shoppingFacets from '../lib/shopping-facets.ts';
import * as shoppingFilters from '../lib/shopping-filters.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createHash, webcrypto} from 'node:crypto';
import {pathToFileURL,fileURLToPath} from 'node:url';
import vm from 'node:vm';
const site = fileURLToPath(new URL('../',import.meta.url));
const require = createRequire(`${site}/package.json`), ts = require('typescript');
const START = Date.parse('2026-09-13T07:00:00.000Z');
function compile(path, stubs, extras = {}) {
  const source = readFileSync(`${site}/${path}`, 'utf8');
  const exports = {};
  runFeedModule(ts.transpileModule(source, {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,
    {exports, require:key=>{if(key==='../../../lib/feed-object-cleanup')return {cleanupFeedObjects:async()=>{}};if(key==='./feed-timing'||key==='../../../lib/feed-timing')return feedTiming;if(key==='cloudflare:workers')return {waitUntil:()=>{}};if (!Object.hasOwn(stubs,key)) throw Error(`Unexpected import: ${key}`); return stubs[key];},
      Date, Error, TypeError, RangeError, Map, Set, URL, URLSearchParams, Request, Response, TextEncoder, TextDecoder, crypto:webcrypto,
      btoa, atob, setTimeout, clearTimeout, ...extras}, {filename:path});
  return exports;
}
function fixture(now) {
  return {id:'walmart-1',source:'walmart',retailer:'Walmart',retailerId:'walmart',title:'Observed item',category:'electronics',
    price:10,originalPrice:20,currency:'USD',discount:50,image:'',url:'https://www.walmart.com/ip/1',condition:'unknown',availability:'unknown',
    firstSeen:new Date(now).toISOString(),lastChecked:new Date(now).toISOString(),availableAt:null,endsAt:null,coupon:null,note:null,reference:'Source reference',validUntil:now+3_600_000};
}
function harness({empty=false,failed=false,scanning=false} = {}) {
  let now=START, revision='revision-a', scans=0, catalogs=0; const after=[], records=new Map();
  class Clock extends Date {constructor(...args){super(...(args.length?args:[now]));} static now(){return now;}}
  const engine=compile('lib/feed-query.ts',{'./shopping-facets':shoppingFacets,'./shopping-filters':shoppingFilters,'./coupons':compile('lib/coupons.ts',{}, {Date:Clock}),'./product-search':compile('lib/product-search.ts',{}),'./source-freshness':compile('lib/source-freshness.ts',{})}, {Date:Clock});
  const digest=async value=>createHash('sha256').update(value).digest('hex');
  const scanner={revision:async()=>revision,scan:async()=>{scans++;},catalog:async()=>{
    catalogs++; if(failed)throw Error('Storage unavailable');
    return {deals:empty?[]:[fixture(START)],sources:[],updatedAt:new Date(now).toISOString(),storage:'mock',scanning};
  }};
  const storage={claim:async()=>true,release:async()=>{},getRecord:async key=>records.get(key)||null,putRecord:async(key,_kind,value)=>records.set(key,value)};
  const next={after:fn=>after.push(fn)}, http={matchesEtag:(raw,tag)=>raw===tag};
  const feed=compile('lib/feed.ts',{'./scanner':scanner,'./storage':storage,'./security':{digest},'./coupons':{bestCouponPlan:()=>null},'./stores':{retailerDirectory:[],nearbyBrands:[]},'./catalog':{categoryIds:['electronics']},'./feed-query':engine,'./feed-codec':{encodeSnapshot:async x=>x,decodeSnapshot:async x=>x},'next/server':next},{Date:Clock});
  const legacy=compile('app/api/deals/route.ts',{'../../../lib/scanner':scanner,'next/server':next,'../../../lib/http':http},{Date:Clock});
  const route=compile('app/api/feed/route.ts',{'../../../lib/feed':feed,'../../../lib/security':{digest},'../../../lib/http':http},{Date:Clock});
  return {feed,route,legacy,records,after,get scans(){return scans;},get catalogs(){return catalogs;},advance:ms=>{now+=ms;},rev:value=>{revision=value;},
    drain:async()=>{for(const callback of after.splice(0))await callback();}};
}

test('paged public reads never enqueue or execute scanning on cold cache, idle scanner, bucket or revision change',async()=>{
  const h=harness();
  assert.equal((await h.feed.feed(new URLSearchParams())).results.length,1);
  h.advance(1000);await h.feed.feed(new URLSearchParams('q=Observed'));
  h.advance(11000);await h.feed.feed(new URLSearchParams());
  h.rev('revision-b');await h.feed.feed(new URLSearchParams());
  assert.equal(h.catalogs,3);assert.equal(h.after.length,0,'Public snapshot builds must not queue scans');
  await h.drain();assert.equal(h.scans,0);
});

test('legacy public reads stay passive for 200/304, idle periods and new revisions',async()=>{
  const h=harness(), request=etag=>new Request('https://example.test/api/deals',{headers:etag?{'If-None-Match':etag}:{}});
  const first=await h.legacy.GET(request());assert.equal(first.status,200);
  assert.equal((await h.legacy.GET(request(first.headers.get('etag')))).status,304);
  h.advance(32000);assert.equal((await h.legacy.GET(request())).status,200);
  h.advance(3000);h.rev('revision-b');assert.equal((await h.legacy.GET(request())).status,200);
  assert.equal(h.catalogs,3);assert.equal(h.after.length,0,'Legacy reads must not queue scans');
  await h.drain();assert.equal(h.scans,0);
});

test('empty catalog remains honest and does not trigger unauthenticated cold-start collection',async()=>{
  const h=harness({empty:true});
  const page=await h.feed.feed(new URLSearchParams());assert.equal(page.summary.totalCurrent,0);assert.equal(page.results.length,0);
  const legacy=await h.legacy.GET(new Request('https://example.test/api/deals'));assert.equal((await legacy.json()).deals.length,0);
  assert.equal(h.after.length,0);await h.drain();assert.equal(h.scans,0);
});

test('storage failure and invalid query return errors without scanner fallback',async()=>{
  const h=harness({failed:true});
  assert.equal((await h.route.GET(new Request('https://example.test/api/feed'))).status,503);
  assert.equal((await h.legacy.GET(new Request('https://example.test/api/deals'))).status,503);
  const calls=h.catalogs;assert.equal((await h.route.GET(new Request('https://example.test/api/feed?limit=99999'))).status,400);
  assert.equal(h.catalogs,calls);assert.equal(h.after.length,0);assert.equal(h.scans,0);
});

test('fresh external revision becomes visible to public reads without their initiating collection',async()=>{
  const h=harness({scanning:true});
  const first=await h.route.GET(new Request('https://example.test/api/feed'));
  const a=await first.json();assert.equal(a.snapshot.revision,'revision-a');
  h.rev('revision-after-authenticated-scan');h.advance(1);
  const next=await h.route.GET(new Request('https://example.test/api/feed',{headers:{'If-None-Match':first.headers.get('etag')}}));
  assert.equal(next.status,200);assert.equal((await next.json()).snapshot.revision,'revision-after-authenticated-scan');
  assert.equal(h.after.length,0);assert.equal(h.scans,0);
});

test('only the authenticated scan route invokes scanning and retains exact lane validation',async()=>{
  const calls=[], lanes=compile('lib/scan-lanes.ts',{});
  const scanRoute=compile('app/api/scan/route.ts',{'../../../lib/scan-lanes':lanes,'../../../lib/storage':{config:()=>({SCANNER_TOKEN:'test-scanner-token'})},
    '../../../lib/security':{authorize:async request=>request.headers.get('authorization')==='Bearer test-scanner-token'},
    '../../../lib/scanner':{scan:async lane=>{calls.push(lane);return {sources:[],nextCheck:START+30000};}}});
  for(const query of ['', '?lane=heavy','?lane=fast'])assert.equal((await scanRoute.POST(new Request('https://example.test/api/scan'+query,{method:'POST'}))).status,401);
  assert.equal(calls.length,0);
  const auth={'Authorization':'Bearer test-scanner-token'};
  assert.equal((await scanRoute.POST(new Request('https://example.test/api/scan?lane=other',{method:'POST',headers:auth}))).status,400);
  for(const query of ['', '?lane=heavy','?lane=fast'])assert.equal((await scanRoute.POST(new Request('https://example.test/api/scan'+query,{method:'POST',headers:auth}))).status,200);
  assert.deepEqual(calls,['all','heavy','fast']);
});

test('scheduled worker drives all three fixed production lanes with zero visitor reads',async()=>{
  const {createRunner,runScheduledLanes,SCAN_URL}=await import(pathToFileURL(`${site}/worker/scheduled-scanner.mjs`));
  const calls=[];
  // Independent clocks keep the test from implying the lane waits serialize.
  const run=(_env,lane)=>{let time=START;return createRunner({now:()=>time,sleep:async ms=>{time+=ms;},setTimer:()=>0,clearTimer:()=>{},
    fetchImpl:async(url,init)=>{calls.push({url,init,at:time});return Response.json({sources:[{id:'walmart',state:'live'}],nextCheck:time+30000});}})(_env,lane);};
  const out=await runScheduledLanes({SCANNER_TOKEN:'test-token-scanner-only',SITES_API_TOKEN:'test-token-sites-only'},run);
  assert.equal(out.ok,true);assert.equal(calls.length,6);
  for(const lane of ['penny','fast','heavy'])assert.deepEqual(calls.filter(c=>c.url===SCAN_URL+'?lane='+lane).map(c=>c.at),[START,START+30000]);
  for(const call of calls){assert.equal(call.init.method,'POST');assert.equal(call.init.redirect,'manual');assert.ok(call.init.headers.Authorization);assert.equal(new URL(call.url).pathname,'/api/scan');}
});
