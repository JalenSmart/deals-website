import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {createHash} from 'node:crypto';
const source=readFileSync(new URL('../app/api/deal/route.ts',import.meta.url),'utf8');
const now=Date.parse('2026-09-13T08:00:00Z');
const deal={id:'one',price:10,image:'restricted-image',lastChecked:new Date(now).toISOString(),validUntil:now+10000};
function route({historyError=false,missing=false,expireDuringHistory=false}={}){
  let time=now,reads=0,histories=0,points=[];
  class Clock extends Date{static now(){return time;}}
  const exports={},stubs={
    '../../../lib/storage':{config:()=>({}),readDeal:async()=>{reads++;return missing?null:deal;},readPriceHistory:async captured=>{histories++;assert.equal(captured,deal);if(historyError)throw Error('History offline');if(expireDuringHistory)time+=20000;return {status:'available',points,windowDays:30};}},
    '../../../lib/price-history':{emptyHistory:status=>({status,windowDays:30,points:[]})},
    '../../../lib/public-images':{publicImages:value=>({...value,image:''})},
    '../../../lib/deal-freshness':{isCurrentOffer:(d,t)=>d.validUntil>t},
    '../../../lib/security':{digest:async value=>createHash('sha256').update(value).digest('hex')},
    '../../../lib/http':{matchesEtag:(a,b)=>a===b},
  };
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{exports,require:key=>{assert.ok(Object.hasOwn(stubs,key),key);return stubs[key];},Date:Clock,Request,Response,URL,Set,JSON});
  return {GET:exports.GET,get reads(){return reads;},get histories(){return histories;},change:()=>{points=[{observedAt:now,recordedAt:now,priceCents:1000}];}};
}
test('history failures leave a readable active deal with an explicit unavailable state',async()=>{
  const h=route({historyError:true}),r=await h.GET(new Request('https://example.test/api/deal?id=one'));
  assert.equal(r.status,200);const body=await r.json();assert.equal(body.history.status,'unavailable');assert.equal(body.deal.price,10);assert.equal(body.deal.image,'');
});
test('expiry during history work returns unavailable instead of a stale buyable offer',async()=>{
  const h=route({expireDuringHistory:true}),r=await h.GET(new Request('https://example.test/api/deal?id=one'));assert.equal(r.status,404);
});
test('missing and invalid deals never query price history',async()=>{
  const h=route({missing:true});assert.equal((await h.GET(new Request('https://example.test/api/deal?id=one'))).status,404);
  assert.equal((await h.GET(new Request('https://example.test/api/deal?id=one&extra=1'))).status,400);assert.equal(h.histories,0);assert.equal(h.reads,1);
});
test('detail validators include history so new recorded evidence reaches the client',async()=>{
  const h=route(),url='https://example.test/api/deal?id=one',first=await h.GET(new Request(url)),etag=first.headers.get('etag');
  assert.equal((await h.GET(new Request(url,{headers:{'If-None-Match':etag}}))).status,304);
  h.change();const changed=await h.GET(new Request(url,{headers:{'If-None-Match':etag}}));assert.equal(changed.status,200);assert.notEqual(changed.headers.get('etag'),etag);assert.equal(changed.headers.get('cache-control'),'private, no-cache');
});
