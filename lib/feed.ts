import {catalog,revision} from "./scanner";
import {claim,release,getRecord,putRecord} from "./storage";
import {digest} from "./security";
import {bestCouponPlan} from "./coupons";
import {categoryIds} from "./catalog";
import {createFeedEngine,cursorSnapshotId,type PreparedCatalog} from "./feed-query";
import {encodeSnapshot,decodeSnapshot,type EncodedSnapshot} from "./feed-codec";

// Version both the stored representation and cursor ordering when either changes.
const FORMAT="feed-v1";
const SHARED_WAIT_MS=1200;
const MAX_LOCAL_FLIGHTS=4;
const engine=createFeedEngine({categoryIds,bestCouponPlan});
type Retained={id:string;prepared:PreparedCatalog};
type Pointer={id:string;expiresAt:number};
let recent:{version:string;value:Retained}|null=null;
// Share public prepared data only; request queries and identities stay separate.
const flights=new Map<string,Promise<Retained>>();

export class FeedBusy extends Error {}
function busy(){return new FeedBusy("The feed is updating. Try again in a moment.");}
function snapshotKey(id:string){return `${FORMAT}:snapshot:${id}`;}
async function retained(id:string,cancelled?:()=>boolean):Promise<Retained|null>{
  if(cancelled?.())return null;
  if(!/^[0-9a-f-]{36}$/.test(id))throw new TypeError("Invalid feed snapshot");
  if(recent?.value.id===id&&recent.value.prepared.expiresAt>Date.now())return recent.value;
  const encoded=await getRecord<EncodedSnapshot>(snapshotKey(id));
  if(cancelled?.()||!encoded)return null;
  const prepared=await decodeSnapshot(encoded) as PreparedCatalog;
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
async function waitForPointer(key:string,rev:string):Promise<Retained|null>{
  let ended=false,timer:ReturnType<typeof setTimeout>|undefined,delayTimer:ReturnType<typeof setTimeout>|undefined;
  let settleDelay:(()=>void)|undefined;
  const delayFor=(ms:number)=>new Promise<void>(resolve=>{
    const finish=()=>{delayTimer=undefined;settleDelay=undefined;resolve();};
    settleDelay=finish;delayTimer=setTimeout(finish,ms);
  });
  const attempts=(async()=>{
    // One immediate read closes the claim/read race; four spaced reads share
    // the remaining budget without repeatedly attempting another build lease.
    for(const delay of [0,80,160,320,640]){
      if(delay)await delayFor(delay);
      if(ended)return null;
      const value=await readPointer(key,rev,()=>ended);
      if(ended)return null;
      if(value)return value;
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
  const owner=crypto.randomUUID(),lock=`${FORMAT}:build:${version}`;
  if(!await claim(lock,owner,20000)){
    const shared=await waitForPointer(pointerKey,rev);
    if(!shared)throw busy();
    recent={version,value:shared};return shared;
  }
  try{
    const completed=await readPointer(pointerKey,rev);
    if(completed){recent={version,value:completed};return completed;}
    const data=await catalog(),asOf=Date.now();
    const storageExpiresAt=new Map(data.deals.map(d=>{
      if(!Number.isSafeInteger(d.validUntil))throw new Error("Catalog storage expiry metadata is unavailable");
      return [d.id,d.validUntil!] as const;
    }));
    let prepared:PreparedCatalog;
    try{prepared=engine.prepareCatalog(data,{revision:rev,asOf,storageExpiresAt});}
    catch{throw new Error("The catalog snapshot could not be prepared");}
    const id=crypto.randomUUID();
    const encoded=await encodeSnapshot(prepared);
    await putRecord(snapshotKey(id),"feed-snapshot",encoded,prepared.expiresAt);
    await putRecord(pointerKey,"feed-pointer",{id,expiresAt:prepared.expiresAt},prepared.expiresAt);
    const value={id,prepared};recent={version,value};
    return value;
  }finally{await release(lock,owner);}
}
async function latest():Promise<Retained>{
  const rev=await revision(),version=`${rev}:${Math.floor(Date.now()/10000)}`;
  if(recent?.version===version&&recent.value.prepared.expiresAt>Date.now())return recent.value;
  const previous=flights.get(version);if(previous)return previous;
  if(flights.size>=MAX_LOCAL_FLIGHTS)throw busy();
  const pending=loadLatest(rev,version);flights.set(version,pending);
  try{return await pending;}
  finally{if(flights.get(version)===pending)flights.delete(version);}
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
