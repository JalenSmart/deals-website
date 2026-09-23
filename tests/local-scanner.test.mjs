import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalScanner,runLocalLanes,LOCAL_LANES} from '../scripts/scanner.mjs';
const token='local-test-scanner-token-not-real';
const good=nextCheck=>Response.json({sources:[],nextCheck});

test('local continuous lanes publish penny checks without waiting for heavy work',async()=>{
 let release,started,finished;
 const heavyGate=new Promise(resolve=>release=resolve),heavyStarted=new Promise(resolve=>started=resolve),pennyDone=new Promise(resolve=>finished=resolve);
 const seen=[];
 const run=createLocalScanner({log:()=>{},fetchImpl:async(url,init)=>{const lane=new URL(url).searchParams.get('lane');seen.push(lane);assert.equal(init.redirect,'manual');if(lane==='heavy'){started();await heavyGate;}return good(Date.now()+120000);}});
 const work=runLocalLanes({token,once:true},async options=>{const result=await run(options);if(options.lane==='penny')finished();return result;});
 await heavyStarted;await pennyDone;assert.deepEqual(seen,LOCAL_LANES);
 release();assert.deepEqual(await work,[true,true,true]);
});

test('local Retry-After is fully observed rather than clamped to a rapid retry',async()=>{
 let now=1000000,calls=0;const waits=[],controller=new AbortController();
 const run=createLocalScanner({now:()=>now,log:()=>{},sleep:async ms=>{waits.push(ms);now+=ms;},fetchImpl:async()=>{calls++;if(calls===1)return new Response('',{status:429,headers:{'Retry-After':'120'}});controller.abort();return good(now+60000);}});
 await run({token,lane:'penny',signal:controller.signal});
 assert.equal(calls,2);assert.deepEqual(waits,[120000]);
});

test('local scanner respects short source due times and never busy-spins',async()=>{
 for(const due of [0,1000,5000]){
  let now=1000000,calls=0;const waits=[],controller=new AbortController();
  const run=createLocalScanner({now:()=>now,log:()=>{},sleep:async ms=>{waits.push(ms);now+=ms;},fetchImpl:async()=>{if(++calls===2)controller.abort();return good(now+due);}});
  await run({token,lane:'penny',signal:controller.signal});assert.deepEqual(waits,[Math.max(1000,due)]);
 }
});

test('local authorization failure is terminal and request errors cannot leak secrets',async()=>{
 const logs=[];let calls=0;
 const run=createLocalScanner({log:value=>logs.push(value),fetchImpl:async()=>{calls++;return new Response(token,{status:403});}});
 assert.equal(await run({token,lane:'penny'}),false);assert.equal(calls,1);assert(!JSON.stringify(logs).includes(token));
 const failed=createLocalScanner({log:value=>logs.push(value),fetchImpl:async()=>{throw Error(token);}});
 assert.equal(await failed({token,lane:'penny',once:true}),false);assert(!JSON.stringify(logs).includes(token));
});

test('local scanner reports failure for malformed successful responses',async()=>{
 for(const response of [new Response('<html>Login</html>',{headers:{'Content-Type':'text/html'}}),Response.json({sources:[],nextCheck:'soon'})]){
  const run=createLocalScanner({log:()=>{},fetchImpl:async()=>response});
  assert.equal(await run({token,lane:'penny',once:true}),false);
 }
});
