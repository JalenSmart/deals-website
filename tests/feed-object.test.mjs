import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {encodeSnapshot,decodeSnapshot} from '../lib/feed-codec.ts';
import {writeSnapshotObject,readSnapshotObject,snapshotObjectExpiry,SNAPSHOT_OBJECT_PREFIX} from '../lib/feed-object.ts';
import {compile,deferred} from './v25-ux-harness.mjs';
import * as codec from '../lib/feed-codec.ts';
import {feedTiming} from './feed-timing-harness.mjs';

const payload={value:randomBytes(950_000).toString('base64')};
const encoded=await encodeSnapshot(payload,'parts');
function harness(){
 const id=randomUUID(),expiresAt=Date.now()+120000,objects=new Map(),calls=[];let change=o=>o;
 const bucket={put:async(key,data,options)=>{calls.push('put');const o={key,size:Buffer.byteLength(data),etag:'etag-'+id,customMetadata:options.customMetadata,data};objects.set(key,o);return o;},get:async key=>{calls.push('get');const o=objects.get(key);if(!o)return null;return change({...o,body:new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(o.data));c.close();}})});}};
 return {id,expiresAt,objects,calls,bucket,change:fn=>change=fn,write:()=>writeSnapshotObject(bucket,id,encoded,expiresAt,()=>{}),read:m=>readSnapshotObject(bucket,id,m)};
}
test('large object round-trips through the real bounded codec and exact namespace',async()=>{
 const h=harness(),m=await h.write();assert.equal(m.encoding,'gzip-base64-r2');assert.equal(h.objects.size,1);
 const key=[...h.objects.keys()][0];assert.equal(key,`${SNAPSHOT_OBJECT_PREFIX}${h.expiresAt}/${h.id}.b64`);assert.equal(snapshotObjectExpiry(key),h.expiresAt);
 assert.deepEqual(await decodeSnapshot(await h.read(m),'parts'),payload);assert.deepEqual(h.calls,['put','get']);
 for(const bad of ['other/'+key,key.replace('/v1/','/v2/'),key.replace(h.id,'not-an-id'),key.replace(String(h.expiresAt),'NaN')])assert.equal(snapshotObjectExpiry(bad),null);
});
test('manifest bounds and fields fail before GET; missing binding/object returns null',async()=>{
 const h=harness(),m=await h.write();
 for(const patch of [{dataLength:1},{dataLength:32_100_001},{rawBytes:24_000_001},{rawBytes:-1},{expiresAt:1},{etag:''},{extra:'unexpected'},{encoding:'foreign'}])await assert.rejects(h.read({...m,...patch}),/Invalid feed snapshot object/);
 assert.deepEqual(h.calls,['put']);assert.equal(await readSnapshotObject(undefined,h.id,m),null);h.objects.clear();assert.equal(await h.read(m),null);
 assert.equal(await h.read({...m,expiresAt:Date.now()-1}),null);
});
test('object identity, lengths, and metadata are verified before reading and cancel the body',async()=>{
 for(const patch of [{key:'foreign'},{size:42},{etag:'foreign'},{customMetadata:{}},{customMetadata:{extra:'bad'}}]){
  const h=harness(),m=await h.write();let cancelled=0;
  h.change(o=>({...o,...patch,body:new ReadableStream({cancel(){cancelled++;}})}));
  await assert.rejects(h.read(m),/Invalid feed snapshot object/);assert.equal(cancelled,1);
 }
});
test('truncated, oversized, and invalid UTF-8 bodies fail and release stream locks',async()=>{
 for(const mode of ['short','long','utf8']){
  const h=harness(),m=await h.write();let stream,cancelled=0;
  h.change(o=>{const data=new TextEncoder().encode(o.data);const bytes=mode==='short'?data.subarray(0,data.length-1):mode==='long'?new Uint8Array(data.length+1):data;if(mode==='utf8')bytes[0]=255;
   stream=new ReadableStream({start(c){c.enqueue(bytes);if(mode==='short')c.close();},cancel(){cancelled++;}});return {...o,body:stream};});
  await assert.rejects(h.read(m),e=>e instanceof Error&&!(e instanceof TypeError));assert.equal(stream.locked,false);if(mode!=='short')assert.equal(cancelled,1);
 }
});
test('canonical base64 and late gzip checksum validation remain enforced after R2 read',async()=>{
 for(const mode of ['base64','crc']){
  const h=harness(),m=await h.write(),o=[...h.objects.values()][0];
  if(mode==='base64')o.data='!'+o.data.slice(1);else{const bytes=Buffer.from(o.data,'base64');bytes[bytes.length-8]^=1;o.data=bytes.toString('base64');}
  await assert.rejects(decodeSnapshot(await h.read(m),'parts'));
 }
});
test('abort cancels a stalled locked reader promptly; late GET is discarded',async()=>{
 const h=harness(),m=await h.write(),controller=new AbortController(),started=deferred();let cancelled=0,body;
 h.change(o=>({...o,body:body=new ReadableStream({pull(){started.resolve();},cancel(){cancelled++;}})}));
 const reading=readSnapshotObject(h.bucket,h.id,m,undefined,controller.signal);await started.promise;controller.abort();assert.equal(await reading,null);assert.equal(cancelled,1);assert.equal(body.locked,false);
 const gate=deferred(),c=new AbortController(),owned=[];h.bucket.get=()=>gate.promise;const late=readSnapshotObject(h.bucket,h.id,m,undefined,c.signal,p=>owned.push(p));c.abort();
 assert.equal(await late,null);assert.equal(owned.length,1);
 gate.resolve({body:new ReadableStream({cancel(){cancelled++;}})});await Promise.all(owned);assert.equal(cancelled,2);
});
test('cancellation at EOF prevents a decoded result',async()=>{
 const h=harness(),m=await h.write(),controller=new AbortController();let pulls=0;
 h.change(o=>({...o,body:new ReadableStream({pull(c){if(pulls++===0)c.enqueue(new TextEncoder().encode(o.data));else{controller.abort();c.close();}}})}));
 assert.equal(await readSnapshotObject(h.bucket,h.id,m,undefined,controller.signal),null);
});
test('conditional PUT failure and malformed write metadata cannot publish a manifest',async()=>{
 const h=harness();for(const value of [null,{key:'wrong',etag:'x',size:encoded.data.length}]){h.bucket.put=async()=>value;await assert.rejects(h.write(),/Invalid feed snapshot object/);}
 let checks=0;h.bucket.put=async()=>{throw Error('storage unavailable');};await assert.rejects(writeSnapshotObject(h.bucket,h.id,encoded,h.expiresAt,()=>checks++),/storage unavailable/);assert.equal(checks,1);
});
test('the internal deadline resolves a stalled GET and owns cancellation of its late body',async()=>{
 const h=harness(),m=await h.write(),get=deferred(),owned=[];let fire,cleared=0,cancelled=0;
 const mod=compile('lib/feed-object.ts',{'./feed-codec':codec},{AbortController,TextDecoder,setTimeout:(fn,ms)=>{assert.equal(ms,5000);fire=fn;return 1;},clearTimeout:()=>cleared++});
 const work=mod.readSnapshotObject({get:()=>get.promise},h.id,m,undefined,undefined,p=>owned.push(p));fire();assert.equal(await work,null);assert.equal(cleared,1);
 get.resolve({body:new ReadableStream({cancel(){cancelled++;}})});await Promise.all(owned);assert.equal(cancelled,1);
});
test('corrupt stored UTF-8 is a server 503 for an otherwise valid feed request',async()=>{
 const h=harness(),m=await h.write();h.change(o=>({...o,body:new ReadableStream({start(c){c.enqueue(new Uint8Array([255]));c.close();}})}));
 const route=compile('app/api/feed/route.ts',{'../../../lib/feed':{feed:()=>h.read(m),FeedBusy:class extends Error{}},'../../../lib/feed-timing':feedTiming,'../../../lib/security':{},'../../../lib/http':{}},{Response,Request,TypeError});
 const response=await route.GET(new Request('https://example.test/api/feed'));assert.equal(response.status,503);assert.equal(response.headers.get('Retry-After'),'3');
});
