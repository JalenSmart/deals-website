import {runFeedModule} from './feed-module-harness.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {createFeedEngine} from '../lib/feed-query.ts';
import {FeedCoordinator} from '../lib/feed-coordinator.ts';
import {bestCouponPlan} from '../lib/coupons.ts';
import {matchesEtag} from '../lib/http.ts';
import {createFeedTiming} from '../lib/feed-timing.ts';

const BASE=Date.parse('2026-09-14T06:00:00Z'),iso=offset=>new Date(BASE+offset).toISOString();
const routeCode=ts.transpileModule(readFileSync(new URL('../app/api/feed/route.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
function harness(patch={}){
  let now=BASE;
  const engine=createFeedEngine({categoryIds:['electronics'],storeIds:['fixture'],bestCouponPlan});
  const rows=Array.from({length:80},(_,i)=>({id:'fixture-'+i,source:'fixture',retailer:'Fixture',retailerId:'fixture',title:'Product '+i,category:'electronics',price:100+i,originalPrice:200+i,currency:'USD',discount:50,image:'',url:'https://example.test/'+i,condition:'new',availability:'in-stock',firstSeen:iso(-60000),lastChecked:iso(-60000),availableAt:null,endsAt:null,coupon:null,note:null,reference:'Previous',...(i===0?patch:{})}));
  const query=engine.normalizeQuery({});
  const prepared=engine.prepareCatalog({deals:rows,sources:[{id:'fixture',name:'Fixture',state:'live',count:80,checkedAt:iso(-60000),message:'Current source'}],updatedAt:iso(0),scanning:true},{revision:'stable-revision',asOf:BASE});
  const snapshot=engine.createQuerySnapshot(prepared,query,{id:'stable-snapshot'});
  class FeedBusy extends Error{}
  const modules={
    '../../../lib/feed':{FeedBusy,feed:async params=>engine.page(snapshot,{cursor:params.get('cursor'),limit:24,now})},
    '../../../lib/security':{digest:async value=>createHash('sha256').update(value).digest('hex')},
    '../../../lib/http':{matchesEtag},
    '../../../lib/feed-timing':{createFeedTiming:scope=>createFeedTiming(scope,{sample:()=>1,write(){}})},
  };
  const exported={};
  runFeedModule(routeCode,{exports:exported,require:key=>{assert(key in modules,key);return modules[key];},Request,Response,URL,TypeError});
  const calls=[];
  const fetch=async(url,init={})=>{
    const response=await exported.GET(new Request('https://example.test'+url,init));
    calls.push({status:response.status,cursor:new URL(url,'https://example.test').searchParams.get('cursor')});
    return response;
  };
  return {query,fetch,calls,advance:ms=>now+=ms,clock:()=>now};
}

test('unchanged retained snapshot returns the same bytes and a bodyless conditional 304 after three seconds',async()=>{
  const h=harness(),first=await h.fetch('/api/feed'),etag=first.headers.get('etag'),body=await first.text();
  h.advance(3000);
  const ordinary=await h.fetch('/api/feed');assert.equal(await ordinary.text(),body);assert.equal(ordinary.headers.get('etag'),etag);
  const conditional=await h.fetch('/api/feed',{headers:{'If-None-Match':etag}});
  assert.equal(conditional.status,304);assert.equal(await conditional.text(),'');assert.equal(conditional.headers.get('etag'),etag);
  assert.equal(JSON.parse(body).summary.sources[0].freshness.asOf,BASE);
});

test('an unchanged refresh retains three loaded pages with one request and no continuation reloads',async()=>{
  const h=harness(),client=new FeedCoordinator({fetch:h.fetch,now:h.clock});
  try{
    await client.setQuery(h.query);await client.loadMore();await client.loadMore();
    assert.equal(client.getState().loadedPages,3);
    const ids=client.getState().results.map(row=>row.id),before=h.calls.length;
    h.advance(3000);await client.refresh();
    assert.deepEqual(h.calls.slice(before),[{status:304,cursor:null}]);
    assert.equal(client.getState().loadedPages,3);assert.deepEqual(client.getState().results.map(row=>row.id),ids);
  }finally{client.cancel();}
});

test('real listing and coupon expirations still replace the conditional response at their exact deadline',async()=>{
  for(const patch of [
    {endsAt:iso(3000)},
    {promotions:[{id:'extra',code:'EXTRA20',label:'Extra 20% off',type:'percent',value:20,requirements:[],stackWith:[],expiresAt:iso(3000)}]},
  ]){
    const h=harness(patch),first=await h.fetch('/api/feed'),initial=await first.json(),etag=first.headers.get('etag');
    h.advance(2999);assert.equal((await h.fetch('/api/feed',{headers:{'If-None-Match':etag}})).status,304);
    h.advance(1);const changed=await h.fetch('/api/feed',{headers:{'If-None-Match':etag}}),body=await changed.json();
    assert.equal(changed.status,200);assert.notEqual(changed.headers.get('etag'),etag);
    assert.equal(body.snapshot.id,initial.snapshot.id);assert.equal(body.summary.sources[0].freshness.asOf,BASE);
    if(patch.endsAt){assert.equal(body.totalMatching,79);assert.equal(body.summary.sources[0].count,79);assert(!body.results.some(row=>row.id==='fixture-0'));}
    else{assert(initial.results.find(row=>row.id==='fixture-0')?.coupon);assert.equal(body.results.find(row=>row.id==='fixture-0')?.coupon,null);assert.equal(body.totalMatching,80);}
  }
});
