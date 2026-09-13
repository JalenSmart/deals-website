import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {webcrypto} from 'node:crypto';
import {collectorPublicStatus} from '../lib/public-collector.ts';
import {publicImages} from '../lib/public-images.ts';
const require=createRequire(process.env.PRICE_DEALS_TEST_DEPENDENCY_PACKAGE || new URL('../package.json',import.meta.url));
const ts=require('typescript');
const root=fileURLToPath(new URL('../',import.meta.url));
function compile(file,imports={}){
 const module={exports:{}};
 const js=ts.transpileModule(fs.readFileSync(root+file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(js,{module,exports:module.exports,require:name=>{if(!(name in imports))throw Error('Unexpected import '+name);return imports[name];},crypto:webcrypto,Date,URL,URLSearchParams,Response,Request,TextEncoder,TextDecoder,setTimeout,clearTimeout,console});
 return module.exports;
}
const lanes=compile('lib/scan-lanes.ts'),security=compile('lib/security.ts');
const plain=value=>JSON.parse(JSON.stringify(value));
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};}
function harness(providers,{keepa=false,bestbuy=true}={}){
 const records=new Map(),locks=new Map(),claims=[],releases=[],budgets=[],writes=[],cleanups=[];
 const storage={config:()=>({SCANNER_TOKEN:'local-test-scanner-token-long',...(keepa?{KEEPA_API_KEY:'test-keepa-not-real'}:{}),...(bestbuy?{BESTBUY_API_KEY:'test-bestbuy-not-real'}:{})}),getRecord:async k=>records.get(k),putRecord:async(k,type,v)=>records.set(k,v),claim:async(k,owner,ms)=>{claims.push(k);if(locks.has(k))return false;locks.set(k,owner);return true;},release:async(k,owner)=>{releases.push(k);if(locks.get(k)===owner)locks.delete(k);},consumeLimit:async(...args)=>{budgets.push(args);return true;},writeDeals:async d=>writes.push(d),withdrawDeals:async()=>{},readWatchedDeals:async()=>[],listRecords:async()=>[],readDeals:async()=>[],storageName:()=> 'test',cleanup:async()=>cleanups.push(true)};
 class SourceError extends Error{}
 const scanner=compile('lib/scanner.ts',{'./scan-lanes':lanes,'./public-collector':{collectorPublicStatus},'./public-images':{publicImages},'./providers':{getProviders:()=>providers,validDeal:()=>true,SourceError,bestbuyRefresh:async()=>({deals:[],withdraw:[]})},'./storage':storage});
 return{...scanner,storage,records,claims,releases,locks,budgets,writes,cleanups,SourceError};
}
const provider=(id,run=async()=>[])=>({id,name:id,configured:true,intervalMs:30000,run});
test('lane parser rejects unknown, empty and duplicate values; omission remains all',()=>{
 for(const [query,want]of [['','all'],['lane=all','all'],['lane=fast','fast'],['lane=heavy','heavy'],['lane=',null],['lane=FAST',null],['lane=other',null],['lane=fast&lane=heavy',null],['lane=all&lane=all',null]])assert.equal(lanes.parseScanLane(new URLSearchParams(query)),want);
});
test('Amazon and Best Buy use heavy for public HTML and fast for their APIs',()=>{assert.equal(lanes.fastSource('amazon',false),false);assert.equal(lanes.fastSource('amazon',true),true);assert.equal(lanes.fastSource('bestbuy',false,false),false);assert.equal(lanes.fastSource('bestbuy',false,true),true);assert.equal(lanes.fastSource('walmart',false),false);});
test('Best Buy public collection never consumes API allowance or refreshes API watches',async()=>{let calls=0;const h=harness([provider('bestbuy',async()=>{calls++;return {deals:[],snapshot:false,cursor:'public'};})],{bestbuy:false});h.storage.readWatchedDeals=async()=>{throw Error('API watches must not run');};assert.equal((await h.scan('fast')).sources.length,0);const result=await h.scan('heavy');assert.equal(calls,1);assert.equal(result.sources[0].state,'live');assert.equal(h.budgets.length,0);assert(h.claims.includes('scanner:bestbuy'));});
test('provider cursor recovery is saved with error status and retry backoff',async()=>{const p=provider('bestbuy'),h=harness([p],{bestbuy:false});h.records.set('source:bestbuy',{cursor:'broken-page',lastSuccess:new Date().toISOString(),nextCheck:0});p.run=async()=>{const error=new h.SourceError('Restart discovery');error.nextCursor='first-page';error.retryAfterMs=240000;throw error;};const now=Date.now();await h.scan('heavy');const status=h.records.get('source:bestbuy');assert.equal(status.cursor,'first-page');assert.equal(status.state,'error');assert(status.nextCheck>=now+240000);assert.equal(h.writes.length,0);});
test('default/job1 full scan retains all providers and cleanup',async()=>{const seen=[];const h=harness(['bestbuy','walmart','amazon'].map(id=>provider(id,async()=>{seen.push(id);return [];})));const result=await h.scan();assert.deepEqual(seen.sort(),['amazon','bestbuy','walmart']);assert.equal(result.sources.length,3);assert.equal(h.cleanups.length,1);});
test('fast and heavy are disjoint, covering all configured providers',async()=>{const seen=[];const h=harness(['bestbuy','walmart','amazon'].map(id=>provider(id,async()=>{seen.push(id);return [];})),{keepa:true});const fast=await h.scan('fast');assert.deepEqual(plain(fast.sources.map(p=>p.id).sort()),['amazon','bestbuy']);assert.equal(h.cleanups.length,0);const heavy=await h.scan('heavy');assert.deepEqual(plain(heavy.sources.map(p=>p.id)),['walmart']);assert.equal(h.cleanups.length,1);assert.deepEqual(seen.sort(),['amazon','bestbuy','walmart']);});
test('slow HTML does not prevent a separate fast scan completing',async()=>{const gate=deferred(),started=deferred();const h=harness([provider('walmart',async()=>{started.resolve();await gate.promise;return [];}),provider('bestbuy')]);const heavy=h.scan('heavy');await started.promise;const fast=await h.scan('fast');assert.equal(fast.sources[0].id,'bestbuy');assert(h.locks.has('scanner:walmart'));gate.resolve();await heavy;});
test('all and fast share source lease and budget, preventing duplicate source work',async()=>{const gate=deferred(),started=deferred();let count=0;const h=harness([provider('bestbuy',async()=>{count++;started.resolve();await gate.promise;return [];})]);const all=h.scan();await started.promise;await h.scan('fast');assert.equal(count,1);assert.equal(h.budgets.length,1);assert.match(h.budgets[0][0],/^source-budget:bestbuy:/);assert.equal(h.claims.filter(k=>k==='scanner:bestbuy').length,2);assert(!h.claims.some(k=>/^scanner:(all|fast|heavy):/.test(k)));gate.resolve();await all;assert.equal(h.releases.filter(k=>k==='scanner:bestbuy').length,1);});
test('fast scheduling ignores earlier heavy nextCheck and preserves provider backoff',async()=>{let calls=0;const h=harness([provider('bestbuy',async()=>{calls++;return [];}),provider('walmart')]);const next=Date.now()+20000;h.records.set('source:bestbuy',{id:'bestbuy',name:'bestbuy',state:'error',nextCheck:next});h.records.set('source:walmart',{id:'walmart',name:'walmart',state:'live',nextCheck:Date.now()});const out=await h.scan('fast');assert.equal(calls,0);assert.equal(out.nextCheck,next);});
test('invalid internal lane fails before claiming or consuming quota',async()=>{const h=harness([provider('bestbuy')]);await assert.rejects(h.scan('other'),/Invalid scan lane/);assert.equal(h.claims.length,0);assert.equal(h.budgets.length,0);});
test('route authorizes every lane before parsing or executing it',async()=>{
 const calls=[];const secret='local-test-scanner-token-long';const route=compile('app/api/scan/route.ts',{'../../../lib/scan-lanes':lanes,'../../../lib/security':security,'../../../lib/storage':{config:()=>({SCANNER_TOKEN:secret})},'../../../lib/scanner':{scan:async lane=>{calls.push(lane);return{sources:[],nextCheck:Date.now()+1000};}}});
 for(const query of ['','?lane=fast','?lane=heavy','?lane=bad']){const r=await route.POST(new Request('https://example.test/api/scan'+query,{method:'POST'}));assert.equal(r.status,401);}assert.equal(calls.length,0);
 for(const query of ['?lane=bad','?lane=','?lane=fast&lane=heavy']){const r=await route.POST(new Request('https://example.test/api/scan'+query,{method:'POST',headers:{Authorization:'Bearer '+secret}}));assert.equal(r.status,400);}assert.equal(calls.length,0);
 for(const query of ['','?lane=all','?lane=fast','?lane=heavy']){const r=await route.POST(new Request('https://example.test/api/scan'+query,{method:'POST',headers:{Authorization:'Bearer '+secret}}));assert.equal(r.status,200);}assert.deepEqual(calls,['all','all','fast','heavy']);
});
