import test from 'node:test';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import * as productIdentity from '../lib/product-identity.js';
const site=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(site+'/package.json'),ts=require('typescript');
const compiled={};for(const name of ['coupons','coupon-catalog','coupon-feed'])compiled[name]=ts.transpileModule(await readFile(`${site}/lib/${name}.ts`,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const epoch=Date.parse('2026-09-13T18:00:01.000Z');
const deal=(id='walmart-123',extra={})=>({id,source:'walmart',retailer:'Walmart',retailerId:'walmart',title:'Example product '+id,category:'electronics',price:20,originalPrice:30,currency:'USD',discount:33,image:'',url:'https://www.walmart.com/ip/123',condition:'unknown',availability:'unknown',firstSeen:new Date(epoch-1000).toISOString(),lastChecked:new Date(epoch-1000).toISOString(),availableAt:null,endsAt:null,coupon:null,note:null,reference:'Source',validUntil:epoch+120000,couponCandidates:[{id:'offer-'+id,title:'Extra saving',code:null,requirements:['Check terms'],additionalSavingCents:100}],...extra});
function shared(){return {clock:epoch,rev:'revision-a',deals:[deal()],records:new Map(),locks:new Map(),counts:{read:0,get:0,put:0,claim:0,release:0,encode:0,decode:0,revision:0},reads:[],writes:[],readError:null,beforeRead:null};}
function isolate(s){
 const modules={};class Clock extends Date{static now(){return s.clock;}}
 const globals={Date:Clock,URLSearchParams,crypto,console};
 const run=(name,deps)=>{const exports={};vm.runInNewContext(compiled[name],{...globals,exports,require:key=>{if(!(key in deps))throw Error(key);return deps[key];}});return exports;};
 modules.coupons=run('coupons',{});modules.catalog=run('coupon-catalog',{'./coupons':modules.coupons,'./product-identity.js':productIdentity});
 const storage={
  readDeals:async()=>{s.counts.read++;await s.beforeRead?.();if(s.readError)throw s.readError;return structuredClone(s.deals);},
  getRecord:async key=>{s.counts.get++;s.reads.push(key);const record=s.records.get(key);return record&&record.expiresAt>s.clock?structuredClone(record.value):null;},
  putRecord:async(key,kind,value,expiresAt)=>{s.counts.put++;s.writes.push({key,kind,expiresAt});s.records.set(key,{value:structuredClone(value),expiresAt});},
  claim:async(key,owner,ttl)=>{s.counts.claim++;const lock=s.locks.get(key);if(lock&&lock.until>s.clock)return false;s.locks.set(key,{owner,until:s.clock+ttl});return true;},
  release:async(key,owner)=>{s.counts.release++;if(s.locks.get(key)?.owner===owner)s.locks.delete(key);},
 };
 const codec={encodeSnapshot:async rows=>{s.counts.encode++;return {encoding:'test-json',data:JSON.stringify(rows)};},decodeSnapshot:async record=>{s.counts.decode++;return JSON.parse(record.data);}};
 const exports=run('coupon-feed',{'./storage':storage,'./feed-codec':codec,'./coupon-catalog':modules.catalog,'./scanner':{revision:async()=>{s.counts.revision++;return s.rev;}}});
 return params=>exports.couponFeed(new URLSearchParams(params));
}

test('Same bucket and revision reuse one full projection across query/page/ID filters',async()=>{
 const s=shared();s.deals=[deal(),deal('walmart-456')];const feed=isolate(s);
 assert.equal((await feed('')).total,2);assert.equal((await feed('q=walmart-123')).total,1);assert.equal((await feed('dealIds=walmart-456&retailer=walmart')).rows[0].dealId,'walmart-456');await feed('page=9999');
 assert.equal(s.counts.read,1);assert.equal(s.counts.put,1);assert.equal(s.counts.encode,1);assert.equal(s.counts.decode,0);assert.equal(s.locks.size,0);
 assert.ok(s.writes.every(entry=>!entry.key.includes('q=')&&!entry.key.includes('walmart-123')));
});
test('New isolate reuses shared encoded catalog without reading products',async()=>{
 const s=shared(),a=isolate(s);const expected=await a('');const b=isolate(s),actual=await b('');
 assert.equal(JSON.stringify(actual),JSON.stringify(expected));assert.equal(s.counts.read,1);assert.equal(s.counts.put,1);assert.equal(s.counts.decode,1);
});
test('Catalog revision changes within one 30-second bucket immediately reflect withdrawal',async()=>{
 const s=shared(),feed=isolate(s);assert.equal((await feed('')).total,1);
 s.rev='revision-b';s.deals=[];s.clock+=1000;const withdrawn=await feed('');assert.equal(withdrawn.total,0);assert.equal(withdrawn.rows.length,0);assert.equal(s.counts.read,2);
 assert.equal(new Set(s.writes.map(write=>write.key.split(':')[1])).size,1);assert.notEqual(s.writes[0].key,s.writes[1].key);
 assert.equal((await isolate(s)('')).total,0);assert.equal(s.counts.read,2);
});
test('Expired storage TTL and coupon deadlines are filtered on memo hit without catalog rebuild',async()=>{
 const s=shared();s.deals=[deal('walmart-123',{validUntil:epoch+3000}),deal('walmart-456',{couponCandidates:[{id:'limited',title:'Extra saving',code:null,requirements:[],additionalSavingCents:100,expiresAt:new Date(epoch+4000).toISOString()}]})];const feed=isolate(s);
 assert.equal((await feed('')).total,2);s.clock=epoch+3000;assert.equal((await feed('')).total,1);s.clock=epoch+4000;const page=await feed('');assert.equal(page.total,0);assert.equal(page.rows.length,0);assert.equal(page.validUntil,null);assert.equal(s.counts.read,1);
});
test('A shared cache hit also removes rows that expired after serialization',async()=>{
 const s=shared();s.deals=[deal('walmart-123',{validUntil:epoch+3000})];await isolate(s)('');s.clock=epoch+3000;
 assert.equal((await isolate(s)('')).total,0);assert.equal(s.counts.read,1);assert.equal(s.counts.decode,1);
});
test('New bucket refreshes and shared records retain bounded 120-second storage TTL',async()=>{
 const s=shared(),feed=isolate(s);await feed('');assert.equal(s.writes[0].expiresAt,epoch+120000);
 s.clock=epoch+30000;await feed('');assert.equal(s.counts.read,2);assert.equal(s.writes[1].expiresAt,s.clock+120000);assert.notEqual(s.writes[0].key,s.writes[1].key);
});
test('Malformed input fails before revision or storage IO, including forbidden controls',async()=>{
 for(const query of ['other=x','q=a&q=b','page=0','page=-1','page=1.5','page=10001','retailer=https%3A%2F%2Fevil.test','q='+('x'.repeat(121)),'q=%00','q=%01','q=%7f','dealIds=','dealIds=amazon-123','dealIds=walmart-0','dealIds=walmart-001','dealIds='+Array.from({length:51},(_,i)=>'walmart-'+(i+1)).join(',')]){
  const s=shared(),feed=isolate(s);await assert.rejects(feed(query),undefined,query);assert.equal(s.counts.read,0,query);assert.equal(s.counts.get,0,query);assert.equal(s.counts.revision,0,query);
 }
});
test('Contended build does not duplicate catalog work or release another owner lock',async()=>{
 const s=shared();const key=`coupon-feed-v2:${Math.floor(epoch/30000)}:revision-a:build`;s.locks.set(key,{owner:'other',until:epoch+20000});
 await assert.rejects(isolate(s)(''),/refreshing/);assert.equal(s.counts.read,0);assert.equal(s.counts.release,0);assert.equal(s.locks.get(key).owner,'other');
});
test('Failed read releases its lease, does not cache failure, and can recover',async()=>{
 const s=shared(),feed=isolate(s);s.readError=Error('database unavailable');await assert.rejects(feed(''),/database unavailable/);assert.equal(s.locks.size,0);assert.equal(s.counts.put,0);
 s.readError=null;assert.equal((await feed('')).total,1);assert.equal(s.counts.read,2);assert.equal(s.counts.release,2);
});
test('Empty catalogs are cached and do not rebuild on each filter change',async()=>{
 const s=shared();s.deals=[];const feed=isolate(s);await feed('');await feed('q=example');await feed('retailer=walmart');assert.equal(s.counts.read,1);assert.equal(s.counts.put,1);
});
