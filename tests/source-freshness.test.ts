import test from 'node:test';
import assert from 'node:assert/strict';
import {createSourceFreshness} from '../lib/source-freshness';
import {createFeedEngine,type Deal,type Catalog} from '../lib/feed-query';
import {encodeSnapshot,decodeSnapshot} from '../lib/feed-codec';
const now=Date.parse('2026-09-13T12:00:00Z'),iso=(at:number)=>new Date(at).toISOString();
const row=(id:string,source:string,minutes:number,extra:Partial<Deal>={}):Deal=>({id,source,retailer:source,retailerId:source,title:'Synthetic '+id,category:'gaming',price:5,originalPrice:10,currency:'USD',discount:50,image:'',url:'https://example.test/'+id,condition:'new',availability:'unknown',firstSeen:iso(now-86400000),lastChecked:iso(now-minutes*60000),availableAt:null,endsAt:null,coupon:null,note:null,reference:'Synthetic reference',...extra});
const source=(id:string,state:'live'|'error'='live')=>({id,name:id,state,count:900,checkedAt:iso(now),lastSuccess:iso(now),message:'A single page responded'});
const engine=createFeedEngine({categoryIds:['gaming'],bestCouponPlan:()=>null});
const prepare=(deals:Deal[])=>engine.prepareCatalog({deals,sources:[source('amazon'),source('bestbuy','error'),source('empty')],updatedAt:iso(now),scanning:true} as Catalog,{revision:'freshness',asOf:now});
function page(prepared:ReturnType<typeof prepare>,at=now,query={}){const result=engine.page(engine.createQuerySnapshot(prepared,query,{id:'freshness-test'}),{now:at,limit:1});assert(result.ok);return result;}

test('observation ages distinguish recent, old and unknown times with exact threshold boundaries',()=>{
 const a=createSourceFreshness(now);for(const age of [0,15,16,60,61])a.record('a',iso(now-age*60000));a.record('a','invalid');a.record('a',iso(now+1));
 assert.deepEqual(a.summarize('a'),{asOf:now,total:7,known:5,unknown:2,within15Minutes:2,overOneHour:1,medianAgeMs:16*60000,p95AgeMs:61*60000,oldestAgeMs:61*60000});
 assert.equal(a.summarize('missing').total,0);assert.equal(a.summarize('missing').medianAgeMs,null);
});
test('median averages the two middle values and p95 uses the observed upper rank',()=>{
 const a=createSourceFreshness(now);for(let minutes=1;minutes<=20;minutes++)a.record('a',iso(now-minutes*60000));
 assert.equal(a.summarize('a').medianAgeMs,10.5*60000);assert.equal(a.summarize('a').p95AgeMs,19*60000);
 assert.deepEqual(a.summarize('a'),a.summarize('a'));
});
test('a fresh source request does not renew its older listing ages',()=>{
 const p=page(prepare([row('old','amazon',100),row('new','amazon',1),row('retained','bestbuy',70)]));
 const amazon=p.summary.sources.find(s=>s.id==='amazon')!,bestbuy=p.summary.sources.find(s=>s.id==='bestbuy')!;
 assert.equal(amazon.checkedAt,iso(now));assert.equal(amazon.freshness?.medianAgeMs,50.5*60000);assert.equal(amazon.freshness?.oldestAgeMs,100*60000);
 assert.equal(bestbuy.state,'error');assert.equal(bestbuy.freshness?.total,1);assert.equal(bestbuy.freshness?.overOneHour,1);
});
test('freshness covers all current source rows rather than only the filtered visible page',()=>{
 const prepared=prepare([row('a','amazon',5),row('b','amazon',50),row('c','bestbuy',20)]),p=page(prepared,now,{query:'Synthetic a'});
 assert.equal(p.results.length,1);assert.equal(p.summary.sources.find(s=>s.id==='amazon')?.freshness?.total,2);
 assert.equal(p.summary.sources.find(s=>s.id==='bestbuy')?.freshness?.total,1);
});
test('expired listings leave both counts and freshness while remaining ages retain the snapshot date',()=>{
 const prepared=prepare([row('old','amazon',60,{endsAt:iso(now+1000)}),row('young','amazon',10)]);
 const p=page(prepared,now+1000),s=p.summary.sources.find(s=>s.id==='amazon')!;
 assert.equal(s.count,1);assert.equal(s.freshness?.total,1);assert.equal(s.freshness?.oldestAgeMs,10*60000);assert.equal(s.freshness?.asOf,now);
});
test('future check times remain unknown and cannot inflate recently checked counts',()=>{
 const p=page(prepare([row('future','amazon',-1),row('current','amazon',0)])),s=p.summary.sources.find(s=>s.id==='amazon')!;
 assert.equal(s.count,2);assert.equal(s.freshness?.known,1);assert.equal(s.freshness?.unknown,1);assert.equal(s.freshness?.within15Minutes,1);
});
test('stored gzip snapshots and independent requests recompute isolated freshness results',async()=>{
 const prepared=prepare([row('a','amazon',5)]),decoded=await decodeSnapshot(await encodeSnapshot(prepared)) as typeof prepared;
 const first=page(decoded);first.summary.sources[0].freshness!.total=999;
 const later=page(decoded,now+1000);assert.equal(later.summary.sources[0].freshness?.total,1);assert.equal(later.summary.sources[0].freshness?.medianAgeMs,300000);assert.equal(later.summary.sources[0].freshness?.asOf,now);
});
