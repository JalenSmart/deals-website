import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {webcrypto} from 'node:crypto';
const root=(process.env.PRICE_DEALS_SITE||process.cwd()).replace(/[\\/]$/,'')+'/';
const {collectorPublicStatus}=await import(pathToFileURL(root+'lib/public-collector.ts'));
const {publicImages}=await import(pathToFileURL(root+'lib/public-images.ts'));
const harbor=await import(pathToFileURL(root+'lib/harborfreight-coupons.ts'));
const require=createRequire(process.env.PRICE_DEALS_TEST_DEPENDENCY_PACKAGE || root+'package.json');
const ts=require('typescript');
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
 const records=new Map(),locks=new Map(),claims=[],releases=[],budgets=[],writes=[],cleanups=[],productWrites=[],productCleanups=[],events=[];
 const storage={config:()=>({SCANNER_TOKEN:'local-test-scanner-token-long',...(keepa?{KEEPA_API_KEY:'test-keepa-not-real'}:{}),...(bestbuy?{BESTBUY_API_KEY:'test-bestbuy-not-real'}:{})}),getRecord:async k=>records.get(k),putRecord:async(k,type,v)=>{events.push({kind:'record',key:k,value:plain(v)});return records.set(k,v);},claim:async(k,owner,ms)=>{claims.push(k);if(locks.has(k))return false;locks.set(k,owner);return true;},release:async(k,owner)=>{releases.push(k);if(locks.get(k)===owner)locks.delete(k);},consumeLimit:async(...args)=>{budgets.push(args);return true;},writeDeals:async d=>{events.push({kind:'deals'});writes.push(d);},withdrawDeals:async()=>{},readWatchedDeals:async()=>[],listRecords:async()=>[],readDeals:async()=>[],storageName:()=> 'test',cleanup:async()=>cleanups.push(true)};
 const productRepository={writeProductObservations:async observations=>{events.push({kind:'products'});productWrites.push(observations);},cleanupProducts:async()=>productCleanups.push(true)};
 class SourceError extends Error{}
 storage.readSourceSummaries=async()=>Array.from(records,([key,value])=>key.startsWith('source:')?{...value,id:value.id??key.slice(7)}:null).filter(Boolean).map(({scopeIds,cursor,...status})=>status);
 const scanner=compile('lib/scanner.ts',{'./scan-lanes':lanes,'./public-collector':{collectorPublicStatus},'./public-images':{publicImages},'./harborfreight-coupons':harbor,'./providers':{getProviders:()=>providers,validDeal:()=>true,SourceError,bestbuyRefresh:async()=>({deals:[],withdraw:[]})},'./storage':storage,'./product-repository':productRepository});
 return{...scanner,storage,records,claims,releases,locks,budgets,writes,cleanups,productWrites,productCleanups,productRepository,events,SourceError};
}
const provider=(id,run=async()=>[])=>({id,name:id,configured:true,intervalMs:30000,run});
test('lane parser rejects unknown, empty and duplicate values; omission remains all',()=>{
 for(const [query,want]of [['','all'],['lane=all','all'],['lane=penny','penny'],['lane=fast','fast'],['lane=heavy','heavy'],['lane=',null],['lane=FAST',null],['lane=other',null],['lane=fast&lane=heavy',null],['lane=all&lane=all',null]])assert.equal(lanes.parseScanLane(new URLSearchParams(query)),want);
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

test('80 sleeping sources share one projected schedule read without loading private state',async()=>{
 const h=harness(Array.from({length:80},(_,i)=>provider('shop-'+i,async()=>assert.fail('Sleeping source ran'))));
 for(let i=0;i<80;i++)h.records.set('source:shop-'+i,{id:'shop-'+i,name:'Shop',state:'live',count:4,nextCheck:Date.now()+600000,cursor:'private-cursor',scopeIds:['private-id']});
 let summaries=0,points=0;const read=h.storage.readSourceSummaries;
 h.storage.readSourceSummaries=async()=>{summaries++;return read();};
 h.storage.getRecord=async()=>{points++;assert.fail('Sleeping state was reloaded');};
 const result=await h.scan('heavy');assert.equal(summaries,1);assert.equal(points,0);assert.equal(result.sources.length,80);
 assert(result.sources.every(row=>!('cursor'in row)&&!('scopeIds'in row)));
});

test('a cooldown advanced after schedule read prevents even claiming the source',async()=>{
 const h=harness([provider('walmart',async()=>assert.fail('Cooling source ran'))]);
 const old={id:'walmart',name:'Walmart',state:'live',count:1,nextCheck:0};h.records.set('source:walmart',old);
 const read=h.storage.readSourceSummaries;h.storage.readSourceSummaries=async()=>{const view=await read();h.records.set('source:walmart',{...old,nextCheck:Date.now()+600000,cursor:'new'});return view;};
 const result=await h.scan('heavy');assert.equal(result.sources[0].nextCheck,h.records.get('source:walmart').nextCheck);assert(!h.claims.includes('scanner:walmart'));
});

test('post-claim state still prevents a source refreshed by a competing scanner',async()=>{
 const h=harness([provider('walmart',async()=>assert.fail('Source ran after a competing refresh'))]);
 const old={id:'walmart',name:'Walmart',state:'live',count:1,nextCheck:0};h.records.set('source:walmart',old);
 const claim=h.storage.claim;h.storage.claim=async(key,...args)=>{const won=await claim(key,...args);if(key==='scanner:walmart')h.records.set('source:walmart',{...old,nextCheck:Date.now()+600000,cursor:'new',scopeIds:['new-id']});return won;};
 const result=await h.scan('heavy');assert.equal(result.sources[0].nextCheck,h.records.get('source:walmart').nextCheck);assert(h.releases.includes('scanner:walmart'));assert(!('cursor'in result.sources[0]));assert.deepEqual(h.records.get('source:walmart').scopeIds,['new-id']);
});

test('unavailable scheduler storage fails before issuing store requests',async()=>{
 const h=harness([provider('walmart',async()=>assert.fail('Source ran without its schedule'))]);h.storage.readSourceSummaries=async()=>{throw Error('Database unavailable');};
 await assert.rejects(h.scan('heavy'),/Database unavailable/);assert.equal(h.claims.length,0);
});

test('D1 record housekeeping runs only on a cleanup-owning heavy or all lane',async()=>{
 const h=harness([]);let cleanups=0;h.storage.storageName=()=> 'D1';h.storage.cleanupRecords=async()=>{cleanups++;};
 await h.scan('fast');assert.equal(cleanups,0);await h.scan('heavy');assert.equal(cleanups,1);await h.scan('all');assert.equal(cleanups,1);
 assert.equal(h.claims.filter(key=>key==='cleanup:records').length,2);
});
test('route authorizes every lane before parsing or executing it',async()=>{
 const calls=[];const secret='local-test-scanner-token-long';const route=compile('app/api/scan/route.ts',{'cloudflare:workers':{waitUntil(){}},'../../../lib/feed-object-cleanup':{cleanupFeedObjects:async()=>{}},'../../../lib/scan-lanes':lanes,'../../../lib/security':security,'../../../lib/storage':{config:()=>({SCANNER_TOKEN:secret})},'../../../lib/scanner':{scan:async lane=>{calls.push(lane);return{sources:[],nextCheck:Date.now()+1000};}}});
 for(const query of ['','?lane=fast','?lane=heavy','?lane=bad']){const r=await route.POST(new Request('https://example.test/api/scan'+query,{method:'POST'}));assert.equal(r.status,401);}assert.equal(calls.length,0);
 for(const query of ['?lane=bad','?lane=','?lane=fast&lane=heavy']){const r=await route.POST(new Request('https://example.test/api/scan'+query,{method:'POST',headers:{Authorization:'Bearer '+secret}}));assert.equal(r.status,400);}assert.equal(calls.length,0);
 for(const query of ['','?lane=all','?lane=fast','?lane=heavy']){const r=await route.POST(new Request('https://example.test/api/scan'+query,{method:'POST',headers:{Authorization:'Bearer '+secret}}));assert.equal(r.status,200);}assert.deepEqual(calls,['all','all','fast','heavy']);
});

test('product repository failure keeps the previous source cursor and marks the check non-live',async()=>{
 const observation={version:1,listingKey:'synthetic-exact-listing',state:'observed'},received=[];
 let scans=0,productWrites=0;
 const p=provider('walmart',async cursor=>{scans++;received.push(cursor);return {deals:[{id:'walmart-1'}],productObservations:[observation],snapshot:false,cursor:'next-page'};});
 const h=harness([p]),previousSuccess=new Date(Date.now()-1000).toISOString();
 h.records.set('source:walmart',{id:'walmart',name:'Walmart',state:'live',count:7,lastSuccess:previousSuccess,cursor:'previous-page',nextCheck:0,failures:0});
 h.productRepository.writeProductObservations=async observations=>{productWrites++;assert.deepEqual(plain(observations),[observation]);throw new Error('Product database unavailable');};
 const result=await h.scan('heavy'),status=h.records.get('source:walmart');
 assert.equal(status.state,'error');assert.equal(status.cursor,'previous-page');assert.equal(status.lastSuccess,previousSuccess);assert.equal(status.count,7);assert.equal(status.failures,1);
 assert.equal(result.sources[0].state,'error');assert.equal(h.writes.length,0);assert.equal(scans,1);assert.equal(productWrites,1);assert.deepEqual(received,['previous-page']);
 assert(!h.events.some(event=>event.key==='source:walmart'&&event.value.state==='live'));
 assert(!h.locks.has('scanner:walmart'));
 // Scheduled retry backoff also prevents immediately scanning upstream again.
 await h.scan('heavy');assert.equal(scans,1);
});

test('successful product persistence precedes deal writes and source cursor progress with one upstream scan',async()=>{
 const started=deferred(),committed=deferred(),observation={version:1,listingKey:'synthetic-exact-listing',state:'observed'};
 let scans=0;
 const p=provider('walmart',async cursor=>{scans++;assert.equal(cursor,'previous-page');return {deals:[{id:'walmart-1'}],productObservations:[observation],snapshot:false,cursor:'next-page'};});
 const h=harness([p]);h.records.set('source:walmart',{id:'walmart',name:'Walmart',state:'live',count:1,lastSuccess:new Date(Date.now()-1000).toISOString(),cursor:'previous-page',nextCheck:0,failures:0});
 h.productRepository.writeProductObservations=async observations=>{assert.deepEqual(plain(observations),[observation]);h.events.push({kind:'products-started'});started.resolve();await committed.promise;h.events.push({kind:'products-committed'});};
 const scanning=h.scan('heavy');await started.promise;
 assert.equal(h.records.get('source:walmart').cursor,'previous-page');assert.equal(h.writes.length,0);assert(h.locks.has('scanner:walmart'));
 assert(!h.events.some(event=>event.key==='source:walmart'));
 // A concurrent invocation observes the same lease and cannot duplicate upstream work.
 await h.scan('heavy');assert.equal(scans,1);
 committed.resolve();await scanning;
 const status=h.records.get('source:walmart');assert.equal(status.state,'live');assert.equal(status.cursor,'next-page');assert.equal(scans,1);
 const commitIndex=h.events.findIndex(event=>event.kind==='products-committed'),dealsIndex=h.events.findIndex(event=>event.kind==='deals'),statusIndex=h.events.findIndex(event=>event.key==='source:walmart'&&event.value.state==='live');
 assert(commitIndex>=0&&dealsIndex>commitIndex&&statusIndex>dealsIndex);
 assert.equal(h.writes.length,1);assert(!h.locks.has('scanner:walmart'));
 await h.scan('heavy');assert.equal(scans,1);
});

test('scheduled cleanup includes products only on the cleanup-owning heavy or all lane',async()=>{
 const h=harness([provider('bestbuy'),provider('walmart')]);
 await h.scan('fast');assert.equal(h.productCleanups.length,0);
 await h.scan('heavy');assert.equal(h.productCleanups.length,1);assert.equal(h.cleanups.length,1);
 await h.scan('all');assert.equal(h.productCleanups.length,1);assert.equal(h.cleanups.length,1);
});

test('penny lane prioritizes Home Depot while legacy heavy retains deduplicated coverage',async()=>{
 const seen=[];const h=harness(['homedepot','bestbuy','walmart','lowes'].map(id=>provider(id,async()=>{seen.push(id);return [];})));
 const penny=await h.scan('penny'),fast=await h.scan('fast'),heavy=await h.scan('heavy');
 assert.deepEqual(plain(penny.sources.map(source=>source.id)),['homedepot','lowes']);
 assert.deepEqual(plain(fast.sources.map(source=>source.id)),['bestbuy']);
 assert.deepEqual(plain(heavy.sources.map(source=>source.id)),['homedepot','lowes','walmart']);
 assert.deepEqual(seen.sort(),['bestbuy','homedepot','lowes','walmart']);
});

test('Home Depot completes and publishes while an unrelated heavy source is still waiting',async()=>{
 const gate=deferred(),started=deferred();
 const h=harness([provider('walmart',async()=>{started.resolve();await gate.promise;return [];}),provider('homedepot',async()=>[{id:'homedepot-123',price:0.01}])]);
 h.records.set('source:homedepot',{id:'homedepot',name:'Home Depot',state:'live',nextCheck:Date.now()+120000});
 const heavy=h.scan('heavy');await started.promise;
 h.records.set('source:homedepot',{...h.records.get('source:homedepot'),nextCheck:0});
 const out=await h.scan('penny');
 assert.equal(out.sources[0].state,'live');assert(h.locks.has('scanner:walmart'));
 assert.equal(h.writes[0][0].price,0.01);assert(h.records.has('catalog:revision'));
 assert.equal(h.cleanups.length,0);assert.equal(h.productCleanups.length,0);
 gate.resolve();await heavy;
});

test('legacy heavy scheduler still checks Home Depot without a penny runner or heartbeat',async()=>{
 let calls=0;const h=harness([provider('homedepot',async()=>{calls++;return [];}),provider('walmart')]);
 const result=await h.scan('heavy');assert.equal(calls,1);assert.equal(result.sources[0].id,'homedepot');
 assert.equal(result.sources[0].state,'live');await h.scan('penny');assert.equal(calls,1);
});

test('Home Depot priority does not bypass source due times, backoff or concurrent leases',async()=>{
 const gate=deferred(),started=deferred();let calls=0;
 const h=harness([provider('homedepot',async()=>{calls++;started.resolve();await gate.promise;return [];}),provider('walmart')]);
 const next=Date.now()+120000;
 h.records.set('source:homedepot',{id:'homedepot',name:'Home Depot',state:'error',nextCheck:next,failures:1});
 await h.scan('penny');assert.equal(calls,0);assert.equal(h.claims.length,0);assert.equal(h.records.get('source:homedepot').nextCheck,next);
 h.records.set('source:homedepot',{...h.records.get('source:homedepot'),nextCheck:0});
 const penny=h.scan('penny');await started.promise;await h.scan('all');assert.equal(calls,1);
 gate.resolve();await penny;await h.scan('penny');assert.equal(calls,1);
});

test('a full scan publishes Home Depot before unrelated HTML work begins',async()=>{
 const order=[];const h=harness(['walmart','homedepot','amazon'].map(id=>provider(id,async()=>{order.push(id);if(id!=='homedepot')assert.equal(h.records.get('source:homedepot').state,'live');return [];})));
 await h.scan('all');assert.deepEqual(order,['homedepot','walmart','amazon']);
});

test('penny lane never starts housekeeping or unauthorized scans through the route',async()=>{
 const calls=[],cleanup=[],secret='local-test-scanner-token-long';
 const route=compile('app/api/scan/route.ts',{'cloudflare:workers':{waitUntil(){}},'../../../lib/feed-object-cleanup':{cleanupFeedObjects:async()=>{cleanup.push(true);}},'../../../lib/scan-lanes':lanes,'../../../lib/security':security,'../../../lib/storage':{config:()=>({SCANNER_TOKEN:secret})},'../../../lib/scanner':{scan:async lane=>{calls.push(lane);return {sources:[],nextCheck:Date.now()+1000};}}});
 assert.equal((await route.POST(new Request('https://example.test/api/scan?lane=penny',{method:'POST'}))).status,401);
 assert.equal(calls.length,0);
 assert.equal((await route.POST(new Request('https://example.test/api/scan?lane=penny',{method:'POST',headers:{Authorization:'Bearer '+secret}}))).status,200);
 assert.deepEqual(calls,['penny']);assert.equal(cleanup.length,0);
});
