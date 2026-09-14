import {waitUntil} from "cloudflare:workers";
import {catalog,revision} from "./scanner";
import {claim,release,getRecord,putRecord} from "./storage";
import {digest} from "./security";
import {bestCouponPlan} from "./coupons";
import {categoryIds} from "./catalog";
import {retailerDirectory,nearbyBrands} from './stores';
import {createFeedEngine,cursorSnapshotId,type PreparedCatalog} from "./feed-query";
import {encodeSnapshot,decodeSnapshot,MAX_MULTIPART_ENCODED_BYTES,MAX_RAW_BYTES,type EncodedSnapshot} from "./feed-codec";

// Version both the stored representation and cursor ordering when either changes.
const FORMAT="feed-v7";
const SNAPSHOT_PART_BYTES=900_000;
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

export class FeedBusy extends Error {}
function busy(){return new FeedBusy("The feed is updating. Try again in a moment.");}
function snapshotKey(id:string){return `${FORMAT}:snapshot:${id}`;}
async function storeSnapshot(id:string,encoded:EncodedSnapshot,expiresAt:number,leaseCurrent:()=>void){
  if(encoded.encoding!=='gzip-base64'||encoded.data.length<=SNAPSHOT_PART_BYTES){
    await putRecord(snapshotKey(id),'feed-snapshot',encoded,expiresAt);return;
  }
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
async function readSnapshot(id:string,record:EncodedSnapshot|SnapshotManifest,cancelled?:()=>boolean):Promise<PreparedCatalog|null>{
  if(record.encoding!=='gzip-base64-parts')return await decodeSnapshot(record) as PreparedCatalog;
  const {parts,dataLength,rawBytes}=record;
  if(Object.keys(record).length!==4||!Number.isSafeInteger(dataLength)||dataLength<=SNAPSHOT_PART_BYTES||dataLength>MAX_MULTIPART_ENCODED_BYTES||
    !Number.isSafeInteger(parts)||parts!==Math.ceil(dataLength/SNAPSHOT_PART_BYTES)||!Number.isSafeInteger(rawBytes)||rawBytes<1||rawBytes>MAX_RAW_BYTES)throw new Error('Invalid feed snapshot manifest');
  const chunks:string[]=[];
  for(let start=0;start<parts;start+=4){
    if(cancelled?.())return null;
    const batch=await Promise.all(Array.from({length:Math.min(4,parts-start)},(_,offset)=>getRecord<SnapshotPart>(`${snapshotKey(id)}:part:${start+offset}`)));
    if(cancelled?.())return null;
    for(let offset=0;offset<batch.length;offset++){
      const part=batch[offset],index=start+offset,length=Math.min(SNAPSHOT_PART_BYTES,dataLength-index*SNAPSHOT_PART_BYTES);
      if(!part)return null;
      if(Object.keys(part).length!==3||part.snapshot!==id||part.index!==index||typeof part.data!=='string'||part.data.length!==length)throw new Error('Invalid feed snapshot part');
      chunks.push(part.data);
    }
  }
  if(cancelled?.())return null;
  return await decodeSnapshot({encoding:'gzip-base64',data:chunks.join(''),rawBytes},'parts') as PreparedCatalog;
}
async function retained(id:string,cancelled?:()=>boolean):Promise<Retained|null>{
  if(cancelled?.())return null;
  if(!/^[0-9a-f-]{36}$/.test(id))throw new TypeError("Invalid feed snapshot");
  if(recent?.value.id===id&&recent.value.prepared.expiresAt>Date.now())return recent.value;
  const encoded=await getRecord<EncodedSnapshot|SnapshotManifest>(snapshotKey(id));
  if(cancelled?.()||!encoded)return null;
  const prepared=await readSnapshot(id,encoded,cancelled);
  if(cancelled?.()||!prepared||!Array.isArray(prepared.rows)||!Number.isSafeInteger(prepared.expiresAt)||prepared.expiresAt<=Date.now())return null;
  return {id,prepared};
}
async function readPointer(key:string,rev:string,cancelled?:()=>boolean):Promise<Retained|null>{
  if(cancelled?.())return null;
  const pointer=await getRecord<Pointer>(key);
  if(cancelled?.()||!pointer||!Number.isSafeInteger(pointer.expiresAt)||pointer.expiresAt<=Date.now())return null;
  const value=await retained(pointer.id,cancelled);
  return !cancelled?.()&&value?.prepared.revision===rev?value:null;
}
function fallbackCandidate(value:Retained|null|undefined,rev:string):Retained|null{
  const now=Date.now(),asOf=value?.prepared.asOf;
  if(!value||value.prepared.revision!==rev||typeof asOf!=="number"||!Number.isSafeInteger(asOf)||asOf>now||now-asOf>=MAX_CONTENTION_AGE_MS||value.prepared.expiresAt<=now)return null;
  return {...value,fallbackUntil:Math.min(asOf+MAX_CONTENTION_AGE_MS,value.prepared.expiresAt)};
}
async function contentionFallback(key:string,rev:string,cancelled:()=>boolean):Promise<Retained|null>{
  if(cancelled())return null;
  let value=fallbackCandidate(recent?.value,rev);
  if(!value){
    const split=key.lastIndexOf(":"),bucket=Number(key.slice(split+1));
    if(!Number.isSafeInteger(bucket)||bucket<1)return null;
    value=fallbackCandidate(await readPointer(key.slice(0,split+1)+(bucket-1),rev,cancelled),rev);
  }
  if(cancelled()||!value)return null;
  // A revision can change while a cold isolate loads the previous bucket.
  if(await revision()!==rev||cancelled())return null;
  return fallbackCandidate(value,rev);
}
async function waitForPointer(key:string,rev:string):Promise<Retained|null>{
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
      const value=await readPointer(key,rev,()=>ended);
      if(ended)return null;
      if(value)return value;
      if(delay===0){const fallback=await contentionFallback(key,rev,()=>ended);if(ended)return null;if(fallback)return fallback;}
    }
    return null;
  })();
  try{
    return await Promise.race([attempts,new Promise<null>(resolve=>{
      timer=setTimeout(()=>{ended=true;resolve(null);},SHARED_WAIT_MS);
    })]);
  }finally{
    ended=true;
    if(timer!==undefined)clearTimeout(timer);
    if(delayTimer!==undefined)clearTimeout(delayTimer);
    settleDelay?.();
  }
}
async function loadLatest(rev:string,version:string):Promise<Retained>{
  const pointerKey=`${FORMAT}:latest:${version}`;
  const previous=await readPointer(pointerKey,rev);
  if(previous){recent={version,value:previous};return previous;}
  const owner=crypto.randomUUID(),lock=`${FORMAT}:build:${version}`,claimedAt=Date.now();
  if(!await claim(lock,owner,20000)){
    const shared=await waitForPointer(pointerKey,rev);
    if(!shared)throw busy();
    recent={version,value:shared};return shared;
  }
  const leaseCurrent=()=>{if(Date.now()>=claimedAt+20000)throw busy();};
  try{
    leaseCurrent();
    const completed=await readPointer(pointerKey,rev);
    leaseCurrent();
    if(completed){recent={version,value:completed};return completed;}
    const data=await catalog(),asOf=Date.now();
    leaseCurrent();
    const storageExpiresAt=new Map(data.deals.map(d=>{
      if(!Number.isSafeInteger(d.validUntil))throw new Error("Catalog storage expiry metadata is unavailable");
      return [d.id,d.validUntil!] as const;
    }));
    let prepared:PreparedCatalog;
    try{prepared=engine.prepareCatalog(data,{revision:rev,asOf,storageExpiresAt});}
    catch{throw new Error("The catalog snapshot could not be prepared");}
    const id=crypto.randomUUID();
    const encoded=await encodeSnapshot(prepared,'parts');
    leaseCurrent();
    await storeSnapshot(id,encoded,prepared.expiresAt,leaseCurrent);
    leaseCurrent();
    await putRecord(pointerKey,"feed-pointer",{id,expiresAt:prepared.expiresAt},prepared.expiresAt);
    leaseCurrent();
    const value={id,prepared};recent={version,value};
    return value;
  }finally{await release(lock,owner);}
}
async function latest():Promise<Retained>{
  const rev=await revision(),version=`${rev}:${Math.floor(Date.now()/10000)}`;
  if(recent?.version===version&&recent.value.prepared.expiresAt>Date.now()&&(recent.value.fallbackUntil===undefined||recent.value.fallbackUntil>Date.now()))return recent.value;
  const previous=flights.get(version);if(previous)return previous;
  if(flights.size>=MAX_LOCAL_FLIGHTS)throw busy();
  const pending=loadLatest(rev,version).finally(()=>{if(flights.get(version)===pending)flights.delete(version);});
  flights.set(version,pending);
  // Another request may depend on this build after its initiator disconnects.
  waitUntil(pending.then(()=>undefined,()=>undefined));
  return pending;
}

export async function feed(params:URLSearchParams){
  const {query,limit,cursor}=engine.queryFromParams(params);
  const id=cursor?cursorSnapshotId(cursor).split(".")[0]:null;
  const value=id?await retained(id):await latest();
  if(!value)return {ok:false as const,code:"RESET_REQUIRED",reason:"snapshot-expired",resetCursor:null};
  // Raw searches are neither stored nor put in shared cache keys.
  const binding=(await digest(`${FORMAT}:${JSON.stringify(query)}`)).slice(0,32);
  const snapshot=engine.createQuerySnapshot(value.prepared,query,{id:`${value.id}.${binding}`});
  return engine.page(snapshot,{cursor,limit,now:Date.now()});
}
