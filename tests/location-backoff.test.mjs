import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
const site=process.env.PRICE_DEALS_SITE||fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(site+'/package.json'),ts=require('typescript');
const compile=source=>ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,allowJs:true}}).outputText;
const moduleCode=compile(await readFile(process.env.LOCATION_MODULE||site+'/lib/location.js','utf8'));
const routeCode=compile(await readFile(process.env.LOCATION_ROUTE_MODULE||site+'/app/api/location/route.ts','utf8'));
const epoch=Date.parse('2026-09-13T12:00:00Z');
const query=(lat=40)=>({action:'nearby',lat,lon:-74,radiusMeters:3000,category:'all'});
function harness(){
 let now=epoch,timerId=0;const replies=[],requests=[],timers=new Map();
 class Clock extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
 const exports={};
 vm.runInNewContext(moduleCode,{exports,require,Date:Clock,Error,URL,URLSearchParams,AbortController,TextDecoder,Uint8Array,
  setTimeout:(fn,delay)=>{timers.set(++timerId,{fn,delay});return timerId;},clearTimeout:id=>timers.delete(id),
  fetch:async(url,options)=>{requests.push({url,options});assert.ok(replies.length,'Unexpected upstream request');return replies.shift();},
 });
 class BodyError extends Error{}
 const route={};
 vm.runInNewContext(routeCode,{exports:route,Response,Request,URL,Date:Clock,Error,require:key=>{
  if(key==='zod')return require('zod');if(key.endsWith('/catalog'))return{filterCategoryIds:['all','electronics','grocery','health','food']};
  if(key.endsWith('/location.js'))return exports;
  if(key.endsWith('/storage'))return{config:()=>({ABUSE_HMAC_KEY:'test-only'}),consumeLimit:async()=>true};
  if(key.endsWith('/security'))return{hmac:async()=> 'opaque-test-key',BodyError,readBoundedText:async body=>new Response(body).text()};
  throw Error('Unknown dependency: '+key);
 }});
 return{module:exports,requests,timers,replies,advance:ms=>{now+=ms;},get now(){return now;},
  ok(data={elements:[]}){replies.push(Response.json(data));},
  error(status,after){replies.push(new Response('provider refused',{status,headers:after===undefined?{}:{'Retry-After':after}}));},
  post(body=query()){return route.POST(new Request('https://example.test/api/location',{method:'POST',headers:{Origin:'https://example.test','Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},body:JSON.stringify(body)}));},
 };
}
test('A longer numeric Retry-After survives the route and blocks a different location query',async()=>{
 const h=harness();h.error(429,'3600');let response=await h.post();assert.equal(response.status,429);assert.equal(response.headers.get('Retry-After'),'3600');assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 h.advance(31000);response=await h.post(query(41));assert.equal(response.status,429);assert.equal(response.headers.get('Retry-After'),'3569');assert.equal(h.requests.length,1,'must not perform upstream request after only the previous fixed 30s');
 h.advance(3569000);h.ok();response=await h.post(query(41));assert.equal(response.status,200);assert.equal(h.requests.length,2);assert.equal(h.timers.size,0);
});
test('HTTP-date Retry-After on 503 preserves a server-owned deadline across locations',async()=>{
 const h=harness();h.error(503,new Date(epoch+7200000).toUTCString());let response=await h.post();assert.equal(response.status,503);assert.equal(response.headers.get('Retry-After'),'7200');h.advance(61000);response=await h.post(query(41));assert.equal(response.status,429);assert.equal(response.headers.get('Retry-After'),'7139');assert.equal(h.requests.length,1);
});
test('The 406 map capacity status retains a longer declared retry deadline',async()=>{
 const h=harness();h.error(406,'1800');const response=await h.post();assert.equal(response.status,503);assert.equal(response.headers.get('Retry-After'),'1800');h.advance(31000);await h.post(query(41));assert.equal(h.requests.length,1);
});
test('Missing, malformed and shorter provider delays preserve at least the existing 30-second cooldown',async()=>{
 for(const after of [undefined,'junk','-1','0.1','3',new Date(epoch-1000).toUTCString()]){
  const h=harness();h.error(429,after);const response=await h.post();assert.equal(response.headers.get('Retry-After'),'30',String(after));h.advance(29000);const blocked=await h.post(query(41));assert.equal(blocked.headers.get('Retry-After'),'1');assert.equal(h.requests.length,1);
 }
});
test('Cached maps remain readable during a provider cooldown without renewing upstream work',async()=>{
 const h=harness();h.ok();assert.equal((await h.post()).status,200);h.advance(1000);h.error(429,'3600');assert.equal((await h.post(query(41))).status,429);assert.equal((await h.post()).status,200);assert.equal(h.requests.length,2);
});
test('Requests use only fixed provider URLs and rounded coordinates in the bounded query',async()=>{
 const h=harness();h.ok();assert.equal((await h.post(query(40.123456))).status,200);const req=h.requests[0];assert.equal(req.url,'https://overpass.private.coffee/api/interpreter');assert.equal(req.options.redirect,'manual');assert.equal(req.options.method,'POST');assert.match(req.options.body.toString(),/40\.123/);assert.doesNotMatch(req.options.body.toString(),/40\.123456/);
 assert.throws(()=>h.module.buildQuery({...query(),category:'all"];out;'}),/Unsupported/);
});
test('Huge numeric delays fail closed while invalid date forms do not invent deadlines',()=>{
 const h=harness();assert.equal(h.module.locationRetryAt('9999999999999999999999999999999'),Number.MAX_SAFE_INTEGER);assert.equal(h.module.locationRetryAt('5.5'),null);assert.equal(h.module.locationRetryAt('-1'),null);assert.equal(h.module.locationRetryAt('January 1, 2030'),null);assert.equal(h.module.locationRetryAt(new Date(epoch+10000).toUTCString()),epoch+10000);
});
test('Incomplete map results remain marked capped and never gain local price or stock verification',()=>{
 const h=harness();const elements=Array.from({length:2001},(_,index)=>({type:'node',id:index+1,lat:40,lon:-74,tags:index===0?{name:'Walmart',shop:'supermarket'}:{shop:'vacant'}}));
 const parsed=h.module.parseStores({elements},query());assert.equal(parsed.queryCapped,true);assert.equal(parsed.truncated,true);assert.equal(parsed.returnedCount,1);assert.equal(parsed.stores[0].localPrice,null);assert.equal(parsed.stores[0].stock,'unverified');assert.equal(parsed.stores[0].mapUrl,'https://www.openstreetmap.org/node/1');
});
test('Postal provider cooldown spans different ZIP and city lookups but leaves cached results usable',async()=>{
 const h=harness();h.ok({'country abbreviation':'US','post code':'10001',places:[{latitude:'40.7',longitude:'-74','place name':'New York','state abbreviation':'NY'}]});assert.equal((await h.post({action:'zip',zip:'10001'})).status,200);
 h.error(429,'3600');const blocked=await h.post({action:'zip',zip:'10002'});assert.equal(blocked.status,429);assert.equal(blocked.headers.get('Retry-After'),'3600');
 h.advance(31000);const city=await h.post({action:'city',city:'Albany',state:'NY'});assert.equal(city.status,429);assert.equal(city.headers.get('Retry-After'),'3569');assert.equal(h.requests.length,2);
 assert.equal((await h.post({action:'zip',zip:'10001'})).status,200);assert.equal(h.requests.length,2);
 h.ok();assert.equal((await h.post()).status,200,'postal cooldown must not disable the independent map provider');
});
test('Postal HTTP-date 503 cooldown ends at its exact deadline',async()=>{
 const h=harness();h.error(503,new Date(epoch+60000).toUTCString());let reply=await h.post({action:'zip',zip:'10001'});assert.equal(reply.status,503);assert.equal(reply.headers.get('Retry-After'),'60');h.advance(59999);reply=await h.post({action:'zip',zip:'10002'});assert.equal(reply.status,429);assert.equal(reply.headers.get('Retry-After'),'1');assert.equal(h.requests.length,1);
 h.advance(1);h.ok({'country abbreviation':'US','post code':'10002',places:[{latitude:'40.7',longitude:'-74','place name':'New York','state abbreviation':'NY'}]});reply=await h.post({action:'zip',zip:'10002'});assert.equal(reply.status,200);assert.equal(h.requests.length,2);
});
test('An explicit retry deadline on another provider failure is also honored',async()=>{
 const h=harness();h.error(500,'900');const response=await h.post();assert.equal(response.status,503);assert.equal(response.headers.get('Retry-After'),'900');h.advance(31000);assert.equal((await h.post(query(41))).status,429);assert.equal(h.requests.length,1);
});
