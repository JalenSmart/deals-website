import {catalog,revision,scan} from "./scanner";
import {claim,release,getRecord,putRecord} from "./storage";
import {digest} from "./security";
import {bestCouponPlan} from "./coupons";
import {categoryIds} from "./catalog";
import {createFeedEngine,cursorSnapshotId,type PreparedCatalog} from "./feed-query";
import {encodeSnapshot,decodeSnapshot,type EncodedSnapshot} from "./feed-codec";
import {after} from "next/server";

// Version both the stored representation and cursor ordering when either changes.
const FORMAT="feed-v1";
const engine=createFeedEngine({categoryIds,bestCouponPlan});
type Retained={id:string;prepared:PreparedCatalog};
type Pointer={id:string;expiresAt:number};
let recent:{version:string;value:Retained}|null=null;

export class FeedBusy extends Error {}
function snapshotKey(id:string){return `${FORMAT}:snapshot:${id}`;}
async function retained(id:string):Promise<Retained|null>{
  if(!/^[0-9a-f-]{36}$/.test(id))throw new TypeError("Invalid feed snapshot");
  if(recent?.value.id===id&&recent.value.prepared.expiresAt>Date.now())return recent.value;
  const encoded=await getRecord<EncodedSnapshot>(snapshotKey(id));
  if(!encoded)return null;
  const prepared=await decodeSnapshot(encoded) as PreparedCatalog;
  if(!prepared||!Array.isArray(prepared.rows)||!Number.isSafeInteger(prepared.expiresAt)||prepared.expiresAt<=Date.now())return null;
  return {id,prepared};
}
async function latest():Promise<Retained>{
  const rev=await revision();
  const version=`${rev}:${Math.floor(Date.now()/10000)}`;
  if(recent?.version===version&&recent.value.prepared.expiresAt>Date.now())return recent.value;
  const pointerKey=`${FORMAT}:latest:${version}`;
  const pointer=await getRecord<Pointer>(pointerKey);
  if(pointer){const value=await retained(pointer.id);if(value){recent={version,value};return value;}}
  const owner=crypto.randomUUID(),lock=`${FORMAT}:build:${version}`;
  if(!await claim(lock,owner,20000))throw new FeedBusy("The feed is updating. Try again in a moment.");
  try{
    // Another isolate may have finished between our first read and this lease.
    const completed=await getRecord<Pointer>(pointerKey);
    if(completed){const value=await retained(completed.id);if(value){recent={version,value};return value;}}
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
    if(!data.scanning)after(()=>scan().then(()=>{}).catch(()=>{}));
    return value;
  }finally{await release(lock,owner);}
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
