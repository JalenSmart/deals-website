import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import worker, { createRunner, BOUNDS, SCAN_URL, retryAfterMs } from '../worker/scheduled-scanner.mjs';
const START=1_789_257_600_000;
const env={ SCANNER_TOKEN: 'scanner-test-token-not-real', SITES_API_TOKEN: 'sites-test-token-not-real' };
function harness(responder) {
 let time=START;const calls=[],waits=[],timers=[],cleared=[];
 const run=createRunner({ now:()=>time, sleep:async delay=>{waits.push(delay);time+=delay;},setTimer:(callback,delay)=>{timers.push({callback,delay});return timers.length-1;},clearTimer:id=>cleared.push(id),fetchImpl:async(url,init)=>{calls.push({url,init,at:time});return responder({call:calls.length,now:()=>time,advance:ms=>{time+=ms;},init,timers});} });
 return {run,calls,waits,timers,cleared,time:()=>time};
}
const success=nextCheck=>Response.json({sources:[{id:'rei',state:'live'}],nextCheck});
test('posts only to fixed origin with both private headers and redirect rejection',async()=>{
 const h=harness(({now})=>success(now()+30_000));const result=await h.run(env);
 assert.equal(result.calls,2);assert.equal(result.scans,2);assert.equal(result.ok,true);assert.deepEqual(h.waits,[30_000]);
 for(const c of h.calls){assert.equal(c.url,SCAN_URL);assert.equal(c.init.method,'POST');assert.equal(c.init.redirect,'manual');assert.equal(c.init.headers.Authorization,`Bearer ${env.SCANNER_TOKEN}`);assert.equal(c.init.headers['OAI-Sites-Authorization'],`Bearer ${env.SITES_API_TOKEN}`);}
 assert.equal(h.cleared.length,h.calls.length);
});
test('immediately due scans have minimum delay and bounded call count',async()=>{const h=harness(({now})=>success(now()));const r=await h.run(env);assert.equal(r.calls,BOUNDS.maxCalls);assert.equal(r.reason,'call-limit');assert(h.waits.every(ms=>ms===1000));});
test('65-second first scan finishes with no second call',async()=>{const h=harness(({advance,now})=>{advance(65_000);return success(now());});const r=await h.run(env);assert.equal(r.calls,1);assert.equal(r.durationMs,65_000);assert.equal(h.timers[0].delay,70_000);});
test('later requests receive only remaining hard-deadline budget',async()=>{const h=harness(({call,advance,now})=>{if(call===2)advance(35_000);return success(now()+30_000);});const r=await h.run(env);assert.equal(r.calls,2);assert.deepEqual(h.timers.map(t=>t.delay),[70_000,40_000]);});
test('missing or malformed secrets produce no request',async()=>{for(const bad of [{},{...env,SCANNER_TOKEN:'short'},{...env,SITES_API_TOKEN:'bad-token\r\nInjected: test'}]){const h=harness(()=>{throw Error('unexpected');});assert.equal((await h.run(bad)).reason,'missing-or-invalid-secret');assert.equal(h.calls.length,0);}});
test('auth failure stops immediately and omits response body',async()=>{const h=harness(()=>new Response(env.SCANNER_TOKEN,{status:403}));const r=await h.run(env);assert.equal(r.reason,'authorization-failed');assert.equal(h.calls.length,1);assert(!JSON.stringify(r).includes(env.SCANNER_TOKEN));});
test('redirect response never follows its location',async()=>{const h=harness(()=>new Response('',{status:302,headers:{Location:'https://other.example/'}}));assert.equal((await h.run(env)).reason,'redirect-rejected');assert.equal(h.calls.length,1);});
test('network exceptions are sanitized',async()=>{const h=harness(()=>{throw new Error(env.SITES_API_TOKEN);});const r=await h.run(env);assert.equal(r.reason,'network-or-redirect-error');assert(!JSON.stringify(r).includes(env.SITES_API_TOKEN));});
test('aborted request returns timeout and clears timer',async()=>{const h=harness(({timers})=>{timers.at(-1).callback();throw new DOMException('Aborted','AbortError');});assert.equal((await h.run(env)).reason,'request-timeout');assert.equal(h.cleared.length,1);});
test('429 respects short Retry-After then resumes',async()=>{const h=harness(({call,now})=>call===1?new Response('',{status:429,headers:{'Retry-After':'10'}}):success(now()+90_000));const r=await h.run(env);assert.equal(r.ok,true);assert.deepEqual(h.waits,[10_000]);assert.equal(r.calls,2);});
test('long Retry-After stops this run and is reported as failure',async()=>{const h=harness(({now})=>new Response('',{status:503,headers:{'Retry-After':new Date(now()+120_000).toUTCString()}}));const r=await h.run(env);assert.equal(r.reason,'backoff-outside-window');assert.equal(r.ok,false);assert.equal(r.calls,1);assert.deepEqual(h.waits,[]);});
test('success followed by long transport backoff remains observable as failure',async()=>{const h=harness(({call,now})=>call===1?success(now()):new Response('',{status:503,headers:{'Retry-After':'120'}}));const r=await h.run(env);assert.equal(r.scans,1);assert.equal(r.ok,false);});
test('repeated server failure backs off and stops at three attempts',async()=>{const h=harness(()=>new Response('',{status:503}));const r=await h.run(env);assert.equal(r.reason,'upstream-unavailable');assert.equal(r.calls,3);assert.deepEqual(h.waits,[15_000,30_000]);});
test('400 is not retried',async()=>{const h=harness(()=>new Response('',{status:400}));assert.equal((await h.run(env)).reason,'request-rejected');assert.equal(h.calls.length,1);});
test('HTML login page cannot count as a successful scan',async()=>{const h=harness(()=>new Response('<html>login</html>',{headers:{'Content-Type':'text/html'}}));assert.equal((await h.run(env)).reason,'invalid-response');});
test('declared oversized response is rejected before reading',async()=>{const h=harness(()=>new Response('{}',{headers:{'Content-Type':'application/json','Content-Length':String(BOUNDS.maxBodyBytes+1)}}));assert.equal((await h.run(env)).reason,'response-too-large');});
test('streamed oversized response is bounded without trusting content length',async()=>{const h=harness(()=>new Response('x'.repeat(BOUNDS.maxBodyBytes+1),{headers:{'Content-Type':'application/json'}}));assert.equal((await h.run(env)).reason,'response-too-large');});
test('invalid scan payloads cannot create a tight loop',async()=>{for(const body of [{},{sources:[],nextCheck:'soon'},{sources:[],nextCheck:null},{sources:{},nextCheck:START},{sources:Array(101).fill({}),nextCheck:START}]){const h=harness(()=>Response.json(body));assert.equal((await h.run(env)).reason,'invalid-response');assert.equal(h.calls.length,1);}});
test('source errors are summarized without leaking provider messages',async()=>{const h=harness(({now})=>Response.json({sources:[{state:'error',message:env.SCANNER_TOKEN}],nextCheck:now()+90_000}));const r=await h.run(env);assert.equal(r.ok,true);assert.equal(r.sourceErrors,1);assert(!JSON.stringify(r).includes(env.SCANNER_TOKEN));});
test('public fetch handler always returns a plain 404',async()=>{for(const path of ['/','/api/scan','/health','/?url=https://other.example']){const response=worker.fetch(new Request('https://example.test'+path),env);assert.equal(response.status,404);assert.equal(await response.text(),'Not found');}});
test('Retry-After parser accepts seconds and dates without negative waits',()=>{assert.equal(retryAfterMs('3',START),3000);assert.equal(retryAfterMs('0',START),0);assert.equal(retryAfterMs(new Date(START-1000).toUTCString(),START),0);assert.equal(retryAfterMs('not-a-date',START),null);});
test('config has one minute cron, no HTTP routes and no plaintext secrets',async()=>{const raw=await readFile(new URL('../worker/scheduled-scanner.json',import.meta.url),'utf8');const config=JSON.parse(raw);assert.deepEqual(config.triggers.crons,['* * * * *']);assert.equal(config.workers_dev,false);assert.equal(config.preview_urls,false);assert.equal(config.routes,undefined);assert(!raw.includes(env.SCANNER_TOKEN));assert.deepEqual(config.secrets.required,['SCANNER_TOKEN','SITES_API_TOKEN']);assert.equal(config.vars,undefined);});
