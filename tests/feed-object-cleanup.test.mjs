import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,webcrypto} from 'node:crypto';
import {compile,deferred} from './v25-ux-harness.mjs';
import * as objectModule from '../lib/feed-object.ts';
import {parseScanLane} from '../lib/scan-lanes.ts';
const epoch=Date.now(),key=(expiresAt=epoch-700000)=>`${objectModule.SNAPSHOT_OBJECT_PREFIX}${expiresAt}/${randomUUID()}.b64`;
function harness(){
 let now=epoch,checkpoint=null,gateUntil=0;const objects=new Map(),events=[],logs=[];let listHook,deleteHook,writeHook;
 class Clock extends Date{static now(){return now;}}
 const env={BUCKET:{list:async options=>{events.push(['list',options]);if(listHook)return listHook(options);const all=[...objects.keys()].filter(k=>k.startsWith(options.prefix)&&(!options.cursor||k>options.cursor)).sort();const selected=all.slice(0,options.limit);return {objects:selected.map(k=>({key:k})),truncated:all.length>selected.length,...(all.length>selected.length?{cursor:selected.at(-1)}:{})};},delete:async keys=>{events.push(['delete',keys]);await deleteHook?.();for(const k of keys)objects.delete(k);}}};
 const storage={claim:async(_key,_owner,ttl)=>{events.push(['claim']);if(gateUntil>now)return false;gateUntil=now+ttl;return true;},getRecord:async()=>({cursor:checkpoint}),putRecord:async(_key,_kind,value)=>{events.push(['checkpoint',value.cursor]);await writeHook?.();checkpoint=value.cursor;}};
 const mod=compile('lib/feed-object-cleanup.ts',{'cloudflare:workers':{env},'./storage':storage,'./feed-object':objectModule},{Date:Clock,crypto:webcrypto,console:{info:(...args)=>logs.push(args)}});
 return {run:mod.cleanupFeedObjects,env,objects,events,logs,advance:ms=>now+=ms,get checkpoint(){return checkpoint;},setCheckpoint:v=>checkpoint=v,onList:f=>listHook=f,onDelete:f=>deleteHook=f,onWrite:f=>writeHook=f};
}
test('only expired exact-namespace snapshots are removed; missing bucket skips storage',async()=>{
 const h=harness(),expired=key(),active=key(epoch+60000),foreign='uploads/'+randomUUID(),malformed=objectModule.SNAPSHOT_OBJECT_PREFIX+'1/bad.b64';
 for(const k of [expired,active,foreign,malformed])h.objects.set(k,{});await h.run();assert.equal(h.objects.has(expired),false);assert.deepEqual([...h.objects.keys()],[active,foreign,malformed]);assert.equal(h.checkpoint,null);
 h.events.length=0;delete h.env.BUCKET;await h.run();assert.equal(h.events.length,0);
});
test('minute gate caps concurrent passes and a 450-object backlog advances across bounded passes',async()=>{
 const h=harness();for(let i=0;i<450;i++)h.objects.set(key(),{});await Promise.all([h.run(),h.run()]);
 assert.equal(h.events.filter(e=>e[0]==='list').length,4);assert.equal(h.events.filter(e=>e[0]==='delete').length,4);assert.equal(h.objects.size,50);assert.ok(h.checkpoint);
 h.advance(60000);await h.run();assert.equal(h.objects.size,0);assert.equal(h.checkpoint,null);
 h.objects.set(key(),{});h.advance(60000);await h.run();assert.equal(h.objects.size,0);
});
test('failed deletion keeps its checkpoint; unavailable or nonadvancing cursors reset',async()=>{
 const h=harness();h.setCheckpoint('saved');h.onList(async()=>({objects:[{key:key()}],truncated:true,cursor:'next'}));h.onDelete(async()=>{throw Error('delete failed');});await h.run();assert.equal(h.checkpoint,'saved');
 h.advance(60000);h.onList(async()=>{throw Error('bad cursor');});await h.run();assert.equal(h.checkpoint,null);
 h.advance(60000);h.setCheckpoint('repeated');h.onList(async()=>({objects:[],truncated:true,cursor:'repeated'}));await h.run();assert.equal(h.checkpoint,null);
});
test('late list/delete settlement cannot start subsequent cleanup operations',async()=>{
 for(const operation of ['list','delete']){
  const h=harness(),gate=deferred(),started=deferred();h.objects.set(key(),{});
  if(operation==='list')h.onList(async()=>{started.resolve();await gate.promise;return {objects:[{key:key()}],truncated:false};});else h.onDelete(async()=>{started.resolve();await gate.promise;});
  const work=h.run();await started.promise;h.advance(50000);gate.resolve();await work;
  assert.equal(h.events.filter(e=>e[0]==='checkpoint').length,0);if(operation==='list')assert.equal(h.events.filter(e=>e[0]==='delete').length,0);
 }
});
test('scanner owns cleanup only after authorization and lane validation, independent of scan success',async()=>{
 for(const [authorized,lane,status,jobsExpected,scanFails] of [[false,'heavy',401,0,false],[true,'bad',400,0,false],[true,'fast',200,0,false],[true,'heavy',200,1,false],[true,'all',503,1,true]]){
  const jobs=[],gate=deferred();const route=compile('app/api/scan/route.ts',{'cloudflare:workers':{waitUntil:p=>jobs.push(p)},'../../../lib/feed-object-cleanup':{cleanupFeedObjects:()=>gate.promise},'../../../lib/scan-lanes':{parseScanLane},'../../../lib/storage':{config:()=>({SCANNER_TOKEN:'test'})},'../../../lib/security':{authorize:async()=>authorized},'../../../lib/scanner':{scan:async()=>{if(scanFails)throw Error('scan failed');return {sources:[]};}}},{Response,Request});
  const response=await route.POST(new Request('https://example.test/api/scan?lane='+lane,{method:'POST'}));assert.equal(response.status,status);assert.equal(jobs.length,jobsExpected);if(jobs.length){gate.reject(Error('cleanup failed'));await Promise.all(jobs);}
 }
});
