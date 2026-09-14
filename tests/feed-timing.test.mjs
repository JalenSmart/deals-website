import test from 'node:test';
import assert from 'node:assert/strict';
import {createFeedTiming} from '../lib/feed-timing.ts';

function harness(scope='request',draw=0){
  const entries=[];let clock=100;
  const t=createFeedTiming(scope,{now:()=>clock,sample:()=>draw,write:(event,fields)=>entries.push({event,fields})});
  return {t,entries,advance:ms=>clock+=ms};
}
test('Normal successes sample at 1%, and finishes at >=2s sample at 10%',()=>{
  for(const [draw,elapsed,count] of [[0.009,100,1],[0.01,100,0],[0.099,2000,1],[0.10,2000,0],[0.099,1999,0]]){
    const h=harness('request',draw);h.advance(elapsed);h.t.finish(200);assert.equal(h.entries.length,count);
  }
});
test('Every 503 augments one existing event and preserves busy code with a specific reason',()=>{
  const h=harness('request',0.999);h.t.path('capacity');h.t.failure('local_capacity');h.t.finish(503);h.t.finish(503);
  assert.equal(h.entries.length,1);assert.equal(h.entries[0].event,'feed_request_failed');
  assert.equal(h.entries[0].fields.code,'busy');assert.equal(h.entries[0].fields.busyReason,'local_capacity');
});
test('Preparation failure logs once independently of request sampling',()=>{
  const h=harness('prepare',0.999);h.t.failure('owner_expired');h.t.finish('error');
  assert.equal(h.entries.length,1);assert.equal(h.entries[0].event,'feed_prepare_timing');assert.equal(h.entries[0].fields.scope,'prepare');
});
test('Sync and async stages preserve exact values, accumulate calls and return real errors unchanged',async()=>{
  const h=harness(),value={q:'private@example.test'};
  assert.equal(h.t.sync('page',()=>{h.advance(12);return value;}),value);
  assert.equal(await h.t.async('snapshot_read',async()=>{h.advance(21);return value;}),value);
  const error=new Error('email=private@example.test&item=secret-item');
  await assert.rejects(h.t.async('snapshot_read',async()=>{h.advance(9);throw error;}),e=>e===error);
  h.t.finish(503);const f=h.entries[0].fields;
  assert.equal(f.stageMs.page,12);assert.equal(f.stageMs.snapshot_read,30);assert.equal(f.stageCalls.snapshot_read,2);assert.equal(f.failedStage,'snapshot_read');
  assert.equal(JSON.stringify(h.entries).includes('private@example.test'),false);assert.equal(JSON.stringify(h.entries).includes('secret-item'),false);
});
test('Unknown dynamic stage, path and failure values never become log fields',()=>{
  const h=harness();h.t.path('q=private@example.test');h.t.failure('cookie=secret');h.t.sync('snapshot:secret-id',()=>{h.advance(20);return 'secret-product';});h.t.finish(200);
  const f=h.entries[0].fields;assert.deepEqual(f.stageMs,{});assert.deepEqual(f.stageCalls,{});assert.equal(f.path,undefined);assert.equal(f.code,undefined);
  assert.equal(JSON.stringify(f).includes('secret'),false);
});
test('An observation that settles after finalization cannot change the emitted event',async()=>{
  const h=harness();let resolve;const pending=h.t.async('snapshot_read',()=>new Promise(done=>resolve=done));
  h.advance(5000);h.t.failure('shared_wait_exhausted');h.t.finish(503);const emitted=JSON.stringify(h.entries);
  h.advance(5000);resolve({id:'late'});await pending;h.t.path('owner');h.t.finish(200);
  assert.equal(JSON.stringify(h.entries),emitted);
});
test('Logging exceptions cannot override successful return or the original operation error',async()=>{
  const t=createFeedTiming('request',{now:()=>10,sample:()=>0,write(){throw new Error('sink unavailable');}});
  assert.equal(await t.async('etag',async()=>42),42);assert.doesNotThrow(()=>t.finish(200));
  const h=createFeedTiming('request',{now:()=>10,sample:()=>0,write(){throw new Error('sink unavailable');}}),error=new Error('original');
  await assert.rejects((async()=>{try{return await h.async('load',async()=>{throw error;});}finally{h.finish(503);}})(),e=>e===error);
});
test('Only the first failed stage is retained through nested wrappers',async()=>{
  const h=harness(),e=new Error('original');
  await assert.rejects(h.t.async('shared_wait',()=>h.t.async('snapshot_decode',async()=>{h.advance(17);throw e;})),x=>x===e);
  h.t.finish(503);assert.equal(h.entries[0].fields.failedStage,'snapshot_decode');assert.equal(h.entries[0].fields.stageMs.shared_wait,17);
});
test('snapshot storage diagnostics accept only fixed modes and bounded byte counts',()=>{
 const h=harness();h.t.storage('r2-object',2000000,5000000);h.t.storage('private-query',2,3);h.t.storage('d1-parts',Infinity,1);h.t.finish(200);
 const f=h.entries[0].fields;assert.equal(f.storage,'r2-object');assert.equal(f.encodedBytes,2000000);assert.equal(f.rawBytes,5000000);assert.equal(JSON.stringify(f).includes('private-query'),false);
});
