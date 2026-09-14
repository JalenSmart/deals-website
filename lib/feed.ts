import {createFeedTiming,type FeedTiming,type FeedFailure} from "./feed-timing";
import {waitUntil,env} from "cloudflare:workers";
import {catalog,revision} from "./scanner";
import {claim,release,getRecord,putRecord,publishFeedPointer} from "./storage";
import {createFeedJob,type FeedJob,type FeedScope} from './feed-lifecycle';
import {digest} from "./security";
import {bestCouponPlan} from "./coupons";
import {categoryIds} from "./catalog";
import {retailerDirectory,nearbyBrands} from './stores';
import {createFeedEngine,cursorSnapshotId,type PreparedCatalog} from "./feed-query";
import {encodeSnapshot,decodeSnapshot,MAX_MULTIPART_ENCODED_BYTES,MAX_RAW_BYTES,type EncodedSnapshot} from "./feed-codec";
import {SNAPSHOT_PART_BYTES,writeSnapshotObject,readSnapshotObject,type ObjectSnapshotManifest} from './feed-object';

// Version both the stored representation and cursor ordering when either changes.
const FORMAT="feed-v7";
type SnapshotManifest={encoding:'gzip-base64-parts';parts:number;dataLength:number;rawBytes:number};
type SnapshotPart={snapshot:string;index:number;data:string};
const SHARED_WAIT_MS=5000;
const MAX_LOCAL_FLIGHTS=4;
const MAX_CONTENTION_AGE_MS=15000;
const engine=createFeedEngine({categoryIds,bestCouponPlan,storeIds:[...retailerDirectory,...nearbyBrands].map(store=>store.id)});
type Retained={id:string;prepared:PreparedCatalog;fallbackUntil?:number};
type Pointer={id:string;expiresAt:number};
let recent:{version:string;value:Retained}|null=null;
// Share public prepared data only; request queries and identities stay separate.
const flights=new Map<string,FeedJob<Retained|null>>();
let revisionJob:FeedJob<string>|undefined;
let releases=0;

export class FeedBusy extends Error {
  constructor(message:string,readonly reason:FeedFailure='busy'){super(message);}
}
function busy(reason:FeedFailure='busy'){return new FeedBusy("The feed is updating. Try again in a moment.",reason);}
function releaseLater(lock:string,owner:string){
  // Never accumulate unbounded cleanup I/O; skipped cleanup expires with the lease.
  if(releases>=2)return;
  releases++;
  const releasing=Promise.resolve().then(()=>release(lock,owner)).catch(()=>{try{console.error('feed_lease_release_failed');}catch{}}).finally(()=>{releases--;});
  waitUntil(releasing);
}
function ownFlight<T extends Retained|null>(key:string,duration:number,run:(scope:FeedScope)=>Promise<T>,timing:FeedTiming):FeedJob<T>{
  const job=createFeedJob(duration,()=>busy('operation_timeout'),run);
  void job.result.then(()=>timing.finish('ok'),error=>{timing.failure(error instanceof FeedBusy?error.reason:'unavailable');timing.finish('error');});
  flights.set(key,job);
  waitUntil(job.drain.finally(()=>{if(flights.get(key)===job)flights.delete(key);}));
  return job;
}
function currentRevision():Promise<string>{
  if(!revisionJob){
    const job=createFeedJob(5000,()=>busy('revision_timeout'),scope=>scope.run(()=>revision()));
    revisionJob=job;
    waitUntil(job.drain.finally(()=>{if(revisionJob===job)revisionJob=undefined;}));
  }
  return revisionJob.result;
}
function snapshotKey(id:string){return `${FORMAT}:snapshot:${id}`;}
async function storeSnapshot(id:string,encoded:EncodedSnapshot,expiresAt:number,leaseCurrent:()=>void,timing:FeedTiming){
  if(encoded.encoding!=='gzip-base64'||encoded.data.length<=SNAPSHOT_PART_BYTES){
    timing.storage('d1-inline',encoded.data?.length??0,encoded.rawBytes);
    await putRecord(snapshotKey(id),'feed-snapshot',encoded,expiresAt);return;
  }
  if(env?.BUCKET&&env.FEED_SNAPSHOT_R2==='1'){
    timing.storage('r2-object',encoded.data.length,encoded.rawBytes);
    const manifest=await writeSnapshotObject(env.BUCKET,id,encoded,expiresAt,leaseCurrent);
    leaseCurrent();
    await putRecord(snapshotKey(id),'feed-snapshot',manifest,expiresAt);
    return;
  }
  timing.storage('d1-parts',encoded.data.length,encoded.rawBytes);
  const parts=Math.ceil(encoded.data.length/SNAPSHOT_PART_BYTES);
  for(let start=0;start<parts;start+=4){
    leaseCurrent();
    const writes=await Promise.allSettled(Array.from({length:Math.min(4,parts-start)},async(_,offset)=>{
      const index=start+offset;
      const part:SnapshotPart={snapshot:id,index,data:encoded.data.slice(index*SNAPSHOT_PART_BYTES,(index+1)*SNAPSHOT_PART_BYTES)};
      await putRecord(`${snapshotKey(id)}:part:${index}`,'feed-snapshot-part',part,expiresAt);
    }));
    // Drain every started write before releasing the lease after any failure.
    for(const result of writes)if(result.status==='rejected')throw result.reason;
  }
  leaseCurrent();
  const manifest:SnapshotManifest={encoding:'gzip-base64-parts',parts,dataLength:encoded.data.length,rawBytes:encoded.rawBytes};
  // Publish the manifest only after every immutable part is durable.
  await putRecord(snapshotKey(id),'feed-snapshot',manifest,expiresAt);
}
async function readSnapshot(id:string,record:EncodedSnapshot|SnapshotManifest|ObjectSnapshotManifest,cancelled?:()=>boolean,timing?:FeedTiming,signal?:AbortSignal,scope?:FeedScope):Promise<PreparedCatalog|null>{
  scope?.check();
  if(record.encoding==='gzip-base64-r2'){
    timing?.storage('r2-object',record.dataLength,record.rawBytes);
    const read=()=>readSnapshotObject(env?.BUCKET,id,record,cancelled,signal,promise=>{if(scope)scope.own(promise);else waitUntil(promise);});
    const encoded=await (timing?timing.async('snapshot_read',read):read());
    if(!encoded||cancelled?.()||signal?.aborted)return null;
    scope?.check();
    const decode=()=>decodeSnapshot(encoded,'parts',signal);
    const prepared=await (timing?timing.async('snapshot_decode',decode):decode()) as PreparedCatalog;
    return prepared?.expiresAt===record.expiresAt?prepared:null;
  }
  if(record.encoding!=='gzip-base64-parts')return await (timing?timing.async('snapshot_decode',()=>decodeSnapshot(record,'record',signal)):decodeSnapshot(record,'record',signal)) as PreparedCatalog;
  const {parts,dataLength,rawBytes}=record;
  if(Object.keys(record).length!==4||!Number.isSafeInteger(dataLength)||dataLength<=SNAPSHOT_PART_BYTES||dataLength>MAX_MULTIPART_ENCODED_BYTES||
    !Number.isSafeInteger(parts)||parts!==Math.ceil(dataLength/SNAPSHOT_PART_BYTES)||!Number.isSafeInteger(rawBytes)||rawBytes<1||rawBytes>MAX_RAW_BYTES)throw new Error('Invalid feed snapshot manifest');
  const chunks:string[]=[];
  for(let start=0;start<parts;start+=4){
    if(cancelled?.())return null;
    scope?.check();
    const read=async()=>{
      const results=await Promise.allSettled(Array.from({length:Math.min(4,parts-start)},(_,offset)=>getRecord<SnapshotPart>(`${snapshotKey(id)}:part:${start+offset}`)));
      return results.map(result=>{if(result.status==='rejected')throw result.reason;return result.value;});
    };
    const batch=await (timing?timing.async('snapshot_read',read):read());
    scope?.check();if(cancelled?.())return null;
    for(let offset=0;offset<batch.length;offset++){
      const part=batch[offset],index=start+offset,length=Math.min(SNAPSHOT_PART_BYTES,dataLength-index*SNAPSHOT_PART_BYTES);
      if(!part)return null;
      if(Object.keys(part).length!==3||part.snapshot!==id||part.index!==index||typeof part.data!=='string'||part.data.length!==length)throw new Error('Invalid feed snapshot part');
      chunks.push(part.data);
    }
  }
  if(cancelled?.())return null;
  scope?.check();
  const decode=()=>decodeSnapshot({encoding:'gzip-base64',data:chunks.join(''),rawBytes},'parts',signal);
  return await (timing?timing.async('snapshot_decode',decode):decode()) as PreparedCatalog;
}
async function retained(id:string,cancelled?:()=>boolean,timing?:FeedTiming,signal?:AbortSignal,scope?:FeedScope):Promise<Retained|null>{
  scope?.check();
  if(cancelled?.())return null;
  if(!/^[0-9a-f-]{36}$/.test(id))throw new TypeError("Invalid feed snapshot");
  if(recent?.value.id===id&&recent.value.prepared.expiresAt>Date.now())return recent.value;
  const read=()=>getRecord<EncodedSnapshot|SnapshotManifest|ObjectSnapshotManifest>(snapshotKey(id));
  const encoded=await (timing?timing.async('snapshot_read',read):read());
  scope?.check();if(cancelled?.()||!encoded)return null;
  const prepared=await readSnapshot(id,encoded,cancelled,timing,signal,scope);
  scope?.check();if(cancelled?.()||!prepared||!Array.isArray(prepared.rows)||!Number.isSafeInteger(prepared.expiresAt)||prepared.expiresAt<=Date.now())return null;
  return {id,prepared};
}
async function readPointer(key:string,rev:string,cancelled?:()=>boolean,timing?:FeedTiming,signal?:AbortSignal,scope?:FeedScope):Promise<Retained|null>{
  scope?.check();
  if(cancelled?.())return null;
  const read=()=>getRecord<Pointer>(key);
  const pointer=await (timing?timing.async('pointer_read',read):read());
  scope?.check();if(cancelled?.()||!pointer||!Number.isSafeInteger(pointer.expiresAt)||pointer.expiresAt<=Date.now())return null;
  const value=await retained(pointer.id,cancelled,timing,signal,scope);
  return !cancelled?.()&&value?.prepared.revision===rev?value:null;
}
function fallbackCandidate(value:Retained|null|undefined,rev:string):Retained|null{
  const now=Date.now(),asOf=value?.prepared.asOf;
  if(!value||value.prepared.revision!==rev||typeof asOf!=="number"||!Number.isSafeInteger(asOf)||asOf>now||now-asOf>=MAX_CONTENTION_AGE_MS||value.prepared.expiresAt<=now)return null;
  return {...value,fallbackUntil:Math.min(asOf+MAX_CONTENTION_AGE_MS,value.prepared.expiresAt)};
}
async function contentionFallback(key:string,rev:string,cancelled:()=>boolean,timing?:FeedTiming,signal?:AbortSignal,scope?:FeedScope):Promise<Retained|null>{
  if(cancelled())return null;
  let value=fallbackCandidate(recent?.value,rev);
  if(!value){
    const split=key.lastIndexOf(":"),bucket=Number(key.slice(split+1));
    if(!Number.isSafeInteger(bucket)||bucket<1)return null;
    value=fallbackCandidate(await readPointer(key.slice(0,split+1)+(bucket-1),rev,cancelled,timing,signal,scope),rev);
  }
  if(cancelled()||!value)return null;
  // A revision can change while a cold isolate loads the previous bucket.
  scope?.check();if(await currentRevision()!==rev||cancelled())return null;scope?.check();
  return fallbackCandidate(value,rev);
}
async function waitForPointer(key:string,rev:string,timing:FeedTiming,scope:FeedScope):Promise<Retained|null>{
  const controller=new AbortController();
  let ended=false,timer:ReturnType<typeof setTimeout>|undefined,delayTimer:ReturnType<typeof setTimeout>|undefined;
  const forward=()=>{ended=true;controller.abort();settleDelay?.();};
  scope.signal.addEventListener('abort',forward,{once:true});
  let settleDelay:(()=>void)|undefined;
  const delayFor=(ms:number)=>new Promise<void>(resolve=>{
    const finish=()=>{delayTimer=undefined;settleDelay=undefined;resolve();};
    settleDelay=finish;delayTimer=setTimeout(finish,ms);
  });
  const attempts=(async()=>{
    // One immediate read closes the claim/read race. Capped delays leave time
    // to read and decode a late publication without claiming another lease.
    for(const delay of [0,100,200,400,800,1000,1000,1000]){
      if(delay)await delayFor(delay);
      if(ended)return null;
      scope.check();const value=await readPointer(key,rev,()=>ended,timing,controller.signal,scope);
      if(ended)return null;
      if(value)return value;
      if(delay===0){const fallback=await contentionFallback(key,rev,()=>ended,timing,controller.signal,scope);if(ended)return null;if(fallback)return fallback;}
    }
    return null;
  })();
  scope.own(attempts);
  try{
    return await Promise.race([attempts,new Promise<null>(resolve=>{
      timer=setTimeout(()=>{ended=true;controller.abort();resolve(null);},SHARED_WAIT_MS);
    })]);
  }finally{
    ended=true;
    controller.abort();
    if(timer!==undefined)clearTimeout(timer);
    if(delayTimer!==undefined)clearTimeout(delayTimer);
    settleDelay?.();
    scope.signal.removeEventListener('abort',forward);
  }
}
async function loadLatest(rev:string,version:string,timing:FeedTiming,scope:FeedScope):Promise<Retained>{
  const pointerKey=`${FORMAT}:latest:${version}`;
  const previous=await readPointer(pointerKey,rev,undefined,timing,scope.signal,scope);
  scope.check();
  if(previous){timing.path('shared_pointer');recent={version,value:previous};return previous;}
  const owner=crypto.randomUUID(),lock=`${FORMAT}:build:${version}`,claimedAt=Date.now();
  let acquired:boolean|undefined;
  scope.afterDrain(()=>{if(acquired!==false)releaseLater(lock,owner);});
  acquired=await timing.async('claim',()=>claim(lock,owner,20000));
  scope.check();
  if(!acquired){
    timing.path('shared_wait');
    const shared=await timing.async('shared_wait',()=>waitForPointer(pointerKey,rev,timing,scope));
    scope.check();
    if(!shared)throw busy('shared_wait_exhausted');
    if(shared.fallbackUntil!==undefined)timing.path('fallback');
    recent={version,value:shared};return shared;
  }
  timing.path('owner');
  const deadlineAt=Math.min(scope.deadlineAt,claimedAt+20000);
  const leaseCurrent=()=>{scope.check();if(Date.now()>=deadlineAt)throw busy('owner_expired');};
  leaseCurrent();
  const completed=await readPointer(pointerKey,rev,undefined,timing,scope.signal,scope);
  leaseCurrent();
  if(completed){timing.path('shared_pointer');recent={version,value:completed};return completed;}
  const data=await timing.async('catalog',()=>catalog(scope.signal)),asOf=Date.now();
  leaseCurrent();
  const storageExpiresAt=new Map(data.deals.map(d=>{
    if(!Number.isSafeInteger(d.validUntil))throw new Error("Catalog storage expiry metadata is unavailable");
    return [d.id,d.validUntil!] as const;
  }));
  let prepared:PreparedCatalog;
  try{prepared=timing.sync('prepare',()=>engine.prepareCatalog(data,{revision:rev,asOf,storageExpiresAt}));}
  catch{throw new Error("The catalog snapshot could not be prepared");}
  leaseCurrent();
  const id=crypto.randomUUID();
  const encoded=await timing.async('encode',()=>encodeSnapshot(prepared,'parts',scope.signal));
  leaseCurrent();
  await timing.async('snapshot_write',()=>storeSnapshot(id,encoded,prepared.expiresAt,leaseCurrent,timing));
  leaseCurrent();
  const published=await timing.async('pointer_write',()=>publishFeedPointer({pointerKey,owner,id,expiresAt:prepared.expiresAt,deadlineAt}));
  leaseCurrent();
  if(!published)throw busy('owner_expired');
  const value={id,prepared};recent={version,value};
  return value;
}
async function latest(timing?:FeedTiming,caller?:FeedScope):Promise<Retained|null>{
  caller?.check();
  const rev=await (timing?timing.async('revision',()=>currentRevision()):currentRevision()),version=`${rev}:${Math.floor(Date.now()/10000)}`;
  caller?.check();
  if(recent?.version===version&&recent.value.prepared.expiresAt>Date.now()&&(recent.value.fallbackUntil===undefined||recent.value.fallbackUntil>Date.now())){timing?.path('memo');return recent.value;}
  const previous=flights.get(version);if(previous){timing?.path('join');return await (timing?timing.async('load',()=>previous.result):previous.result);}
  if(flights.size>=MAX_LOCAL_FLIGHTS){timing?.path('capacity');throw busy('local_capacity');}
  timing?.path('new_flight');
  const preparation=createFeedTiming('prepare');
  const pending=ownFlight(version,20000,scope=>loadLatest(rev,version,preparation,scope),preparation);
  return await (timing?timing.async('load',()=>pending.result):pending.result);
}

async function cursorValue(id:string,timing?:FeedTiming):Promise<Retained|null>{
  if(recent?.value.id===id&&recent.value.prepared.expiresAt>Date.now())return recent.value;
  const key=`cursor:${id}`,previous=flights.get(key);
  if(previous)return previous.result;
  if(flights.size>=MAX_LOCAL_FLIGHTS){timing?.path('capacity');throw busy('local_capacity');}
  const preparation=createFeedTiming('prepare');preparation.path('cursor');
  return ownFlight(key,5000,scope=>retained(id,undefined,preparation,scope.signal,scope),preparation).result;
}

export async function feed(params:URLSearchParams,timing?:FeedTiming,caller?:FeedScope){
  caller?.check();
  const parse=()=>engine.queryFromParams(params);
  const {query,limit,cursor}=timing?timing.sync('validate',parse):parse();
  const id=cursor?cursorSnapshotId(cursor).split(".")[0]:null;
  if(id)timing?.path('cursor');
  const value=id?await (timing?timing.async('cursor_read',()=>cursorValue(id,timing)):cursorValue(id)):await latest(timing,caller);
  caller?.check();
  if(!value)return {ok:false as const,code:"RESET_REQUIRED",reason:"snapshot-expired",resetCursor:null};
  // Raw searches are neither stored nor put in shared cache keys.
  const hash=()=>digest(`${FORMAT}:${JSON.stringify(query)}`);
  const binding=(await (timing?timing.async('query_hash',hash):hash())).slice(0,32);
  caller?.check();
  const rank=()=>engine.createQuerySnapshot(value.prepared,query,{id:`${value.id}.${binding}`});
  const snapshot=timing?timing.sync('rank',rank):rank();
  caller?.check();
  const page=()=>engine.page(snapshot,{cursor,limit,now:Date.now()});
  return timing?timing.sync('page',page):page();
}
