import {runFeedModule} from './feed-module-harness.mjs';
import * as feedObject from '../lib/feed-object.ts';
import {feedTiming} from './feed-timing-harness.mjs';
import * as shoppingFacets from '../lib/shopping-facets.ts';
import * as shoppingFilters from '../lib/shopping-filters.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {webcrypto,createHash} from 'node:crypto';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(root+'/package.json'),ts=require('typescript');
const compile=path=>ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const code=compile(new URL('../lib/feed.ts',import.meta.url));
const searchExports={};runFeedModule(compile(root+'/lib/product-search.ts'),{exports:searchExports,URL});
const freshnessExports={};runFeedModule(compile(root+'/lib/source-freshness.ts'),{exports:freshnessExports,Date,TypeError});
const couponExports={};runFeedModule(compile(root+'/lib/coupons.ts'),{exports:couponExports,Date});
const engineExports={};runFeedModule(compile(root+'/lib/feed-query.ts'),{exports:engineExports,require:key=>{if(key==='./feed-timing'||key==='../../../lib/feed-timing')return feedTiming;if(key==='./shopping-facets')return shoppingFacets;if(key==='./shopping-filters')return shoppingFilters;if(key==='./coupons')return couponExports;if(key==='./product-search')return searchExports;if(key==='./source-freshness')return freshnessExports;throw Error('Unexpected import '+key);},Date,URLSearchParams,Buffer,atob,btoa,TypeError});
const start=Date.parse('2026-09-13T07:00:00Z'),at=n=>new Date(start+n).toISOString();
function harness(){
 let now=start,rev='rev-a',builds=0;const records=new Map(),locks=new Map();
 const item=(id,price,extra={})=>({id,source:'fixture',retailer:'Fixture',retailerId:'fixture',title:'Test '+id,category:'electronics',price,originalPrice:price*2,currency:'USD',discount:50,image:'',url:'https://example.test/'+id,condition:'new',availability:'unknown',firstSeen:at(-1000),lastChecked:at(0),availableAt:null,endsAt:null,coupon:null,note:null,reference:'Previous',validUntil:start+60000,...extra});
 const rows=[item('storage-expired',2,{validUntil:start+10000}),item('offer-expired',3,{endsAt:at(10000)}),item('coupon',10,{coupon:'SAVE',promotions:[{id:'save',code:'SAVE',label:'Save',type:'amount',value:5,requirements:[],stackWith:[],expiresAt:at(11000)}]}),item('a',20),item('b',30)];
 class Clock extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
 function instance(){const exports={};const dependencies={
  './scanner':{revision:async()=>rev,catalog:async()=>{builds++;return {deals:rows,sources:[{id:'fixture',name:'Fixture',state:'live',count:rows.length,checkedAt:at(0),message:'Fixture'}],updatedAt:at(0),scanning:false};}},
  './storage':{getRecord:async key=>records.get(key)||null,putRecord:async(key,_kind,value)=>records.set(key,value),claim:async(key,owner)=>{if(locks.has(key))return false;locks.set(key,owner);return true;},release:async(key,owner)=>{assert.equal(locks.get(key),owner);locks.delete(key);}},
  './security':{digest:async value=>createHash('sha256').update(value).digest('hex')},
  './stores':{retailerDirectory:[],nearbyBrands:[]},'./catalog':{categoryIds:['electronics']},'./feed-query':engineExports,
  './coupons':{bestCouponPlan:(d,time)=>d.id==='coupon'&&time<start+11000?{price:5,savings:5,requirements:[],promotions:[]}:null},
  './feed-codec':{encodeSnapshot:async value=>value,decodeSnapshot:async value=>value},
 };runFeedModule(code,{exports,require:key=>key==='./feed-object'?feedObject:key==='./feed-timing'?feedTiming:key==='cloudflare:workers'?{waitUntil:()=>{}}:dependencies[key],AbortController,Date:Clock,Error,TypeError,URLSearchParams,crypto:webcrypto,setTimeout,clearTimeout});return exports;}
 return {instance,get builds(){return builds;},advance:ms=>now+=ms,contend:()=>locks.set('feed-v7:build:'+rev+':'+Math.floor(now/10000),'foreign'),rev:value=>rev=value};
}
const query=s=>new URLSearchParams(s);

test('real engine removes storage/offer expiry from fallback rows, highlights and summary counts',async()=>{
 const h=harness();await h.instance().feed(query('limit=1'));h.advance(10000);h.contend();
 const out=await h.instance().feed(query('limit=24&sort=price'));
 assert.equal(out.ok,true);assert.deepEqual(Array.from(out.results,d=>d.id),['coupon','a','b']);assert.equal(out.summary.totalCurrent,3);assert.equal(out.summary.sources[0].count,3);
 assert(!out.highlights.some(d=>d.id.includes('expired')));assert(out.results.every(d=>d.validUntil>start+10000));assert.equal(h.builds,1);
});

test('real engine keeps query filters and coupon expiry transitions current on reused preparation',async()=>{
 const h=harness();await h.instance().feed(query('limit=1'));h.advance(10000);h.contend();const a=h.instance();
 const before=await a.feed(query('maxPrice=6'));assert.equal(before.results.length,1);assert.equal(before.results[0].id,'coupon');assert.equal(before.results[0].filterPrice,5);assert.equal(before.results[0].validUntil,start+11000);
 h.advance(1500);const after=await a.feed(query('maxPrice=6'));assert.equal(after.results.length,0);assert.equal(after.totalMatching,0);
 const current=await a.feed(query('limit=24&sort=price'));assert.equal(current.results.find(d=>d.id==='coupon').filterPrice,10);assert.equal(current.results.find(d=>d.id==='coupon').couponText,null);assert.equal(h.builds,1);
});

test('real engine keeps cursor snapshot/query/limit binding under fallback and never mixes pages',async()=>{
 const h=harness();await h.instance().feed(query('limit=1'));h.advance(10000);h.contend();const a=h.instance();
 const first=await a.feed(query('limit=1&sort=price'));assert.equal(first.results[0].id,'coupon');assert(first.nextCursor);
 const second=await a.feed(query('limit=1&sort=price&cursor='+encodeURIComponent(first.nextCursor)));assert.equal(second.results[0].id,'a');assert.equal(second.snapshot.id,first.snapshot.id);
 const wrong=await a.feed(query('limit=1&sort=price&q=other&cursor='+encodeURIComponent(first.nextCursor)));assert.equal(wrong.ok,false);assert.equal(wrong.code,'RESET_REQUIRED');
 await assert.rejects(a.feed(query('limit=2&sort=price&cursor='+encodeURIComponent(first.nextCursor))),TypeError);assert.equal(h.builds,1);
});
