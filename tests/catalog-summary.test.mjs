import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {moduleLoader} from './plain-cart-harness.mjs';
const require=createRequire(import.meta.url),{Miniflare}=require('miniflare');
const at=Date.parse('2026-09-14T03:00:00Z'),iso=ms=>new Date(ms).toISOString();
class FixedDate extends Date{static now(){return at;}}
const json=value=>JSON.parse(JSON.stringify(value));
const storageStubs={'./retailer-core':{},'./public-collector-atomic.mjs':{},'./promotion-collector-atomic.mjs':{},'./public-collector':{},'./price-history-key.mjs':{},'./price-history':{}};

for(const failure of ['read','abort'])test('actual catalog drains sibling reads before reporting '+failure,async()=>{
 let settle,finished=false;
 const gate=new Promise(resolve=>{settle=resolve;}),controller=new AbortController(),reason=new Error('Stopped catalog');
 const storage={readDeals:()=>failure==='read'?Promise.reject(reason):Promise.resolve([]),readSourceSummaries:()=>gate,readPublisherExpiries:()=>gate,getRecord:()=>gate,config:()=>assert.fail('Late catalog projected rows')};
 const scanner=moduleLoader({'./storage':storage,'./providers':{},'./public-images':{},'./public-collector':{}})('lib/scanner');
 const work=scanner.catalog(controller.signal);void work.then(()=>{finished=true;},()=>{finished=true;});
 if(failure==='abort')controller.abort(reason);
 for(let i=0;i<20;i++)await Promise.resolve();assert.equal(finished,false);
 const rejection=assert.rejects(work,error=>error===reason);settle([]);await rejection;
});

test('actual D1 projection preserves record/entry expiry, empty feeds and public source state',async()=>{
 const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("test")}}',compatibilityDate:'2026-05-22',d1Databases:['DB']});
 try{
  const db=await mf.getD1Database('DB');
  for(const sql of readFileSync(new URL('../drizzle/0000_brown_bedlam.sql',import.meta.url),'utf8').split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
  const source={id:'example',name:'Example',state:'error',count:500,nextCheck:at+10000,failures:1,lastSuccess:iso(at-1000),checkedAt:iso(at),message:'Retry scheduled',scopeIds:Array.from({length:500},(_,i)=>'private-product-'+i),cursor:'private-cursor'};
  const entry=until=>({validUntil:until,title:'A'.repeat(500),descriptionHtml:'B'.repeat(1000),url:'https://www.dealnews.com/123.html'});
  const feed={retailerId:'example',observedAt:iso(at),entries:[entry(iso(at+1)),entry(iso(at)),entry(iso(at-1)),entry('2026-09-13T22:01:00-05:00'),entry('invalid'),entry(null),entry(undefined),'ordinary text','{"validUntil":"2030-01-01"}']};
  const rows=[['source:example','source',source,null],['source:expired','source',{...source,id:'expired'},at],['publisher:example','publisher-feed',feed,at+1],['publisher:empty','publisher-feed',{retailerId:'empty',entries:[]},null],['publisher:expired','publisher-feed',{...feed,retailerId:'expired'},at],['unrelated','private',{secret:'not selected'},null]];
  await db.batch(rows.map(([key,kind,value,expiry])=>db.prepare('INSERT INTO price_records(key,kind,value,updated_at,expires_at) VALUES(?,?,?,?,?)').bind(key,kind,JSON.stringify(value),at,expiry)));
  const load=moduleLoader({...storageStubs,'cloudflare:workers':{env:{DB:db}}},{Date:FixedDate,process:{env:{}}});
  const storage=load('lib/storage');
  const summaries=await storage.readSourceSummaries(),expected=await storage.listRecords('source');
  assert.deepEqual(json(summaries),expected.map(({scopeIds,cursor,...s})=>s));
  assert(!JSON.stringify(summaries).includes('private-'));
  const reduced=await storage.readPublisherExpiries(),full=await storage.listRecords('publisher-feed');
  assert.deepEqual(reduced.map(f=>f.retailerId),full.map(f=>f.retailerId));
  for(const now of [at-1,at,at+1,at+60000])for(let i=0;i<full.length;i++)assert.equal(reduced[i].expiries.filter(v=>Date.parse(v)>now).length,full[i].entries.filter(v=>Date.parse(v.validUntil)>now).length);
  assert(!JSON.stringify(reduced).includes('descriptionHtml'));
  assert(!JSON.stringify(reduced).includes('https:'));
  assert.equal((await storage.listRecords('source'))[0].scopeIds.length,500,'full scanner reads remain intact');
  const invalid=[null,{},'text',{validUntil:'2030-01-01'},[null,true,3,[],{validUntil:3}]];
  for(let i=0;i<invalid.length;i++)await db.prepare('INSERT INTO price_records(key,kind,value,updated_at,expires_at) VALUES(?,?,?,?,?)').bind('invalid:'+i,'publisher-feed',JSON.stringify({retailerId:'invalid-'+i,entries:invalid[i]}),at,null).run();
  const hardened=await storage.readPublisherExpiries();
  for(const row of hardened.filter(row=>row.retailerId.startsWith('invalid-')))assert.equal(row.expiries.filter(v=>v!==null&&Date.parse(v)>at).length,0);
  const many=Array.from({length:1001},()=>({validUntil:iso(at+1)}));
  await db.prepare('INSERT INTO price_records(key,kind,value,updated_at,expires_at) VALUES(?,?,?,?,?)').bind('many','publisher-feed',JSON.stringify({retailerId:'many',entries:many}),at,null).run();
  assert.equal((await storage.readPublisherExpiries()).find(row=>row.retailerId==='many').expiries.length,1001,'record limit never truncates a feed entries array');
  const plan=await db.prepare('EXPLAIN QUERY PLAN '+load('lib/catalog-records').PUBLISHER_EXPIRIES_SQL).bind(at).all();
  assert(plan.results.some(row=>/USING INDEX/.test(row.detail)));
 }finally{await mf.dispose();}
});

test('Supabase fallback projects existing RPC results without changing backend or adding RPCs',async()=>{
 const calls=[],source={id:'example',scopeIds:['private'],cursor:'private',state:'live'},feed={retailerId:'example',entries:[{validUntil:iso(at+1),description:'body'}]};
 const storage=moduleLoader({...storageStubs,'cloudflare:workers':{env:{SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic-test-key'}}},{Date:FixedDate,process:{env:{}},fetch:async(url,init)=>{const body=JSON.parse(init.body);calls.push({url,body});return new Response(JSON.stringify(body.p_kind==='source'?[source]:[feed]));}})('lib/storage');
 assert.deepEqual(await storage.readSourceSummaries(),[{id:'example',state:'live'}]);
 assert.deepEqual(await storage.readPublisherExpiries(),[{retailerId:'example',expiries:[iso(at+1)]}]);
 assert.deepEqual(calls.map(c=>c.url),Array(2).fill('https://example.supabase.co/rest/v1/rpc/pd_list_records'));
 assert.deepEqual(calls.map(c=>c.body),[{p_kind:'source',p_now:at},{p_kind:'publisher-feed',p_now:at}]);
});

test('catalog keeps source order, first-match semantics, exact counts and external status behavior',async()=>{
 const providers=[{id:'a',name:'A',configured:true},{id:'dealnews-shop',name:'Shop',configured:true},{id:'external',name:'External',external:true,configured:false},{id:'missing',name:'Missing',configured:true},{id:'key',name:'Key',configured:false}];
 const sources=[{id:'a',state:'live',count:999,checkedAt:iso(at),lastSuccess:iso(at),message:'First'},{id:'a',state:'error',count:999,checkedAt:iso(at),message:'Duplicate'},{id:'dealnews-shop',state:'live',count:999,reportCount:999,checkedAt:iso(at),message:'Reports'},{id:'external',state:'error',count:999,checkedAt:iso(at),message:'External'}];
 const deals=Array.from({length:100},(_,i)=>({id:String(i),source:i%2?'a':'external',image:'test'}));
 const calls=[];
 const storage={readDeals:async()=>deals,readSourceSummaries:async()=>sources,readPublisherExpiries:async()=>[{retailerId:'shop',expiries:[iso(at+1),iso(at),'invalid']},{retailerId:'shop',expiries:[]}],getRecord:async()=>({at:iso(at)}),config:()=>({IMAGE_SOURCE_PERMISSIONS:'*'}),storageName:()=> 'D1',listRecords:()=>assert.fail('catalog fetched full records')};
 const scanner=moduleLoader({'./storage':storage,'./providers':{getProviders:()=>providers},'./public-images':{publicImages:d=>d},'./public-collector':{collectorPublicStatus:(s,external,now)=>{calls.push({id:s.id,external,now});return s;}}},{Date:FixedDate})('lib/scanner');
 const result=await scanner.catalog();
 assert.deepEqual(result.sources.map(s=>s.id),providers.map(p=>p.id));
 assert.deepEqual(result.sources.map(s=>s.count),[50,0,50,0,0]);
 assert.equal(result.sources[0].message,'First');assert.equal(result.sources[1].reportCount,1);
 assert.equal(result.sources[3].state,'pending');assert.equal(result.sources[4].state,'needs-key');
 assert.deepEqual(calls,[{id:'a',external:false,now:at},{id:'dealnews-shop',external:false,now:at},{id:'external',external:true,now:at}]);
 assert.equal(result.updatedAt,iso(at));assert.equal(result.scanning,true);assert.deepEqual(result.deals,deals);
});
