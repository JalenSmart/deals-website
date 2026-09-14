import {createFeedTiming,type FeedTiming,type FeedFailure} from "./feed-timing";
import {waitUntil,env} from "cloudflare:workers";
import {catalog,revision} from "./scanner";
import {claim,release,getRecord,putRecord} from "./storage";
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
const flights=new Map<string,Promise<Retained>>();

export class FeedBusy extends Error {
  constructor(message:string,readonly reason:FeedFailure='busy'){super(message);}
}
function busy(reason:FeedFailure='busy'){return new FeedBusy("The feed is updating. Try again in a moment.",reason);}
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
async function readSnapshot(id:string,record:EncodedSnapshot|SnapshotManifest|ObjectSnapshotManifest,cancelled?:()=>boolean,timing?:FeedTiming,signal?:AbortSignal):Promise<PreparedCatalog|null>{
  if(record.encoding==='gzip-base64-r2'){
    timing?.storage('r2-object',record.dataLength,record.rawBytes);
    const read=()=>readSnapshotObject(env?.BUCKET,id,record,cancelled,signal,waitUntil);
    const encoded=await (timing?timing.async('snapshot_read',read):read());
    if(!encoded||cancelled?.()||signal?.aborted)return null;
    const decode=()=>decodeSnapshot(encoded,'parts');
    const prepared=await (timing?timing.async('snapshot_decode',decode):decode()) as PreparedCatalog;
    return prepared?.expiresAt===record.expiresAt?prepared:null;
  }
  if(record.encoding!=='gzip-base64-parts')return await (timing?timing.async('snapshot_decode',()=>decodeSnapshot(record)):decodeSnapshot(record)) as PreparedCatalog;
  const {parts,dataLength,rawBytes}=record;
  if(Object.keys(record).length!==4||!Number.isSafeInteger(dataLength)||dataLength<=SNAPSHOT_PART_BYTES||dataLength>MAX_MULTIPART_ENCODED_BYTES||
    !Number.isSafeInteger(parts)||parts!==Math.ceil(dataLength/SNAPSHOT_PART_BYTES)||!Number.isSafeInteger(rawBytes)||rawBytes<1||rawBytes>MAX_RAW_BYTES)throw new Error('Invalid feed snapshot manifest');
  const chunks:string[]=[];
  for(let start=0;start<parts;start+=4){
    if(cancelled?.())return null;
    const read=()=>Promise.all(Array.from({length:Math.min(4,parts-start)},(_,offset)=>getRecord<SnapshotPart>(`${snapshotKey(id)}:part:${start+offset}`)));
    const batch=await (timing?timing.async('snapshot_read',read):read());
    if(cancelled?.())return null;
    for(let offset=0;offset<batch.length;offset++){
      const part=batch[offset],index=start+offset,length=Math.min(SNAPSHOT_PART_BYTES,dataLength-index*SNAPSHOT_PART_BYTES);
      if(!part)return null;
      if(Object.keys(part).length!==3||part.snapshot!==id||part.index!==index||typeof part.data!=='string'||part.data.length!==length)throw new Error('Invalid feed snapshot part');
      chunks.push(part.data);
    }
  }
  if(cancelled?.())return null;
  const decode=()=>decodeSnapshot({encoding:'gzip-base64',data:chunks.join(''),rawBytes},'parts');
  return await (timing?timing.async('snapshot_decode',decode):decode()) as PreparedCatalog;
}
async function retained(id:string,cancelled?:()=>boolean,timing?:FeedTiming,signal?:AbortSignal):Promise<Retained|null>{
  if(cancelled?.())return null;
  if(!/^[0-9a-f-]{36}$/.test(id))throw new TypeError("Invalid feed snapshot");
  if(recent?.value.id===id&&recent.value.prepared.expiresAt>Date.now())return recent.value;
  const read=()=>getRecord<EncodedSnapshot|SnapshotManifest|ObjectSnapshotManifest>(snapshotKey(id));
  const encoded=await (timing?timing.async('snapshot_read',read):read());
  if(cancelled?.()||!encoded)return null;
  const prepared=await readSnapshot(id,encoded,cancelled,timing,signal);
  if(cancelled?.()||!prepared||!Array.isArray(prepared.rows)||!Number.isSafeInteger(prepared.expiresAt)||prepared.expiresAt<=Date.now())return null;
  return {id,prepared};
}
async function readPointer(key:string,rev:string,cancelled?:()=>boolean,timing?:FeedTiming,signal?:AbortSignal):Promise<Retained|null>{
  if(cancelled?.())return null;
  const read=()=>getRecord<Pointer>(key);
  const pointer=await (timing?timing.async('pointer_read',read):read());
  if(cancelled?.()||!pointer||!Number.isSafeInteger(pointer.expiresAt)||pointer.expiresAt<=Date.now())return null;
  const value=await retained(pointer.id,cancelled,timing,signal);
  return !cancelled?.()&&value?.prepared.revision===rev?value:null;
}
function fallbackCandidate(value:Retained|null|undefined,rev:string):Retained|null{
  const now=Date.now(),asOf=value?.prepared.asOf;
  if(!value||value.prepared.revision!==rev||typeof asOf!=="number"||!Number.isSafeInteger(asOf)||asOf>now||now-asOf>=MAX_CONTENTION_AGE_MS||value.prepared.expiresAt<=now)return null;
  return {...value,fallbackUntil:Math.min(asOf+MAX_CONTENTION_AGE_MS,value.prepared.expiresAt)};
}
async function contentionFallback(key:string,rev:string,cancelled:()=>boolean,timing?:FeedTiming,signal?:AbortSignal):Promise<Retained|null>{
  if(cancelled())return null;
  let value=fallbackCandidate(recent?.value,rev);
  if(!value){
    const split=key.lastIndexOf(":"),bucket=Number(key.slice(split+1));
    if(!Number.isSafeInteger(bucket)||bucket<1)return null;
    value=fallbackCandidate(await readPointer(key.slice(0,split+1)+(bucket-1),rev,cancelled,timing,signal),rev);
  }
  if(cancelled()||!value)return null;
  // A revision can change while a cold isolate loads the previous bucket.
  if(await revision()!==rev||cancelled())return null;
  return fallbackCandidate(value,rev);
}
async function waitForPointer(key:string,rev:string,timing:FeedTiming):Promise<Retained|null>{
  const controller=new AbortController();
  let ended=false,timer:ReturnType<typeof setTimeout>|undefined,delayTimer:ReturnType<typeof setTimeout>|undefined;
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
      const value=await readPointer(key,rev,()=>ended,timing,controller.signal);
      if(ended)return null;
      if(value)return value;
      if(delay===0){const fallback=await contentionFallback(key,rev,()=>ended,timing,controller.signal);if(ended)return null;if(fallback)return fallback;}
    }
    return null;
  })();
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
  }
}
async function loadLatest(rev:string,version:string,timing:FeedTiming):Promise<Retained>{
  const pointerKey=`${FORMAT}:latest:${version}`;
  const previous=await readPointer(pointerKey,rev,undefined,timing);
  if(previous){timing.path('shared_pointer');recent={version,value:previous};return previous;}
  const owner=crypto.randomUUID(),lock=`${FORMAT}:build:${version}`,claimedAt=Date.now();
  if(!await timing.async('claim',()=>claim(lock,owner,20000))){
    timing.path('shared_wait');
    const shared=await timing.async('shared_wait',()=>waitForPointer(pointerKey,rev,timing));
    if(!shared)throw busy('shared_wait_exhausted');
    if(shared.fallbackUntil!==undefined)timing.path('fallback');
    recent={version,value:shared};return shared;
  }
  timing.path('owner');
  const leaseCurrent=()=>{if(Date.now()>=claimedAt+20000)throw busy('owner_expired');};
  let usable=false;
  try{
    leaseCurrent();
    const completed=await readPointer(pointerKey,rev,undefined,timing);
    leaseCurrent();
    if(completed){timing.path('shared_pointer');recent={version,value:completed};usable=true;return completed;}
    const data=await timing.async('catalog',()=>catalog()),asOf=Date.now();
    leaseCurrent();
    const storageExpiresAt=new Map(data.deals.map(d=>{
      if(!Number.isSafeInteger(d.validUntil))throw new Error("Catalog storage expiry metadata is unavailable");
      return [d.id,d.validUntil!] as const;
    }));
    let prepared:PreparedCatalog;
    try{prepared=timing.sync('prepare',()=>engine.prepareCatalog(data,{revision:rev,asOf,storageExpiresAt}));}
    catch{throw new Error("The catalog snapshot could not be prepared");}
    const id=crypto.randomUUID();
    const encoded=await timing.async('encode',()=>encodeSnapshot(prepared,'parts'));
    leaseCurrent();
    await timing.async('snapshot_write',()=>storeSnapshot(id,encoded,prepared.expiresAt,leaseCurrent,timing));
    leaseCurrent();
    await timing.async('pointer_write',()=>putRecord(pointerKey,"feed-pointer",{id,expiresAt:prepared.expiresAt},prepared.expiresAt));
    leaseCurrent();
    const value={id,prepared};recent={version,value};
    usable=true;
    return value;
  }finally{
    const releasing=timing.async('release',()=>release(lock,owner));
    // A complete durable pointer is usable before its expiring build lock is removed.
    if(usable)waitUntil(releasing.catch(()=>{try{console.error('feed_lease_release_failed');}catch{}}));
    else await releasing;
  }
}
async function latest(timing?:FeedTiming):Promise<Retained>{
  const rev=await (timing?timing.async('revision',()=>revision()):revision()),version=`${rev}:${Math.floor(Date.now()/10000)}`;
  if(recent?.version===version&&recent.value.prepared.expiresAt>Date.now()&&(recent.value.fallbackUntil===undefined||recent.value.fallbackUntil>Date.now())){timing?.path('memo');return recent.value;}
  const previous=flights.get(version);if(previous){timing?.path('join');return await (timing?timing.async('load',()=>previous):previous);}
  if(flights.size>=MAX_LOCAL_FLIGHTS){timing?.path('capacity');throw busy('local_capacity');}
  timing?.path('new_flight');
  const preparation=createFeedTiming('prepare');
  const pending=loadLatest(rev,version,preparation).then(value=>{preparation.finish('ok');return value;},error=>{
    preparation.failure(error instanceof FeedBusy?error.reason:'unavailable');preparation.finish('error');throw error;
  }).finally(()=>{if(flights.get(version)===pending)flights.delete(version);});
  flights.set(version,pending);
  // Another request may depend on this build after its initiator disconnects.
  waitUntil(pending.then(()=>undefined,()=>undefined));
  return await (timing?timing.async('load',()=>pending):pending);
}

export async function feed(params:URLSearchParams,timing?:FeedTiming){
  const parse=()=>engine.queryFromParams(params);
  const {query,limit,cursor}=timing?timing.sync('validate',parse):parse();
  const id=cursor?cursorSnapshotId(cursor).split(".")[0]:null;
  if(id)timing?.path('cursor');
  const value=id?await (timing?timing.async('cursor_read',()=>retained(id,undefined,timing)):retained(id)):await latest(timing);
  if(!value)return {ok:false as const,code:"RESET_REQUIRED",reason:"snapshot-expired",resetCursor:null};
  // Raw searches are neither stored nor put in shared cache keys.
  const hash=()=>digest(`${FORMAT}:${JSON.stringify(query)}`);
  const binding=(await (timing?timing.async('query_hash',hash):hash())).slice(0,32);
  const rank=()=>engine.createQuerySnapshot(value.prepared,query,{id:`${value.id}.${binding}`});
  const snapshot=timing?timing.sync('rank',rank):rank();
  const page=()=>engine.page(snapshot,{cursor,limit,now:Date.now()});
  return timing?timing.sync('page',page):page();
}
