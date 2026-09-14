import {MAX_MULTIPART_ENCODED_BYTES,MAX_RAW_BYTES,type EncodedSnapshot} from './feed-codec';

export const SNAPSHOT_PART_BYTES=900_000;
export const SNAPSHOT_OBJECT_PREFIX='feed-snapshots/v1/';
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const ID=new RegExp(`^${UUID}$`);
const KEY=new RegExp(`^${SNAPSHOT_OBJECT_PREFIX}([0-9]{13})/${UUID}\\.b64$`);
export type ObjectSnapshotManifest={encoding:'gzip-base64-r2';dataLength:number;rawBytes:number;expiresAt:number;etag:string};
function invalid():never{throw new Error('Invalid feed snapshot object');}
function expiry(value:number){return Number.isSafeInteger(value)&&/^\d{13}$/.test(String(value));}
export function snapshotObjectExpiry(key:string):number|null{
  const match=KEY.exec(key);return match&&expiry(Number(match[1]))?Number(match[1]):null;
}
function objectKey(id:string,expiresAt:number){if(!ID.test(id)||!expiry(expiresAt))invalid();return `${SNAPSHOT_OBJECT_PREFIX}${expiresAt}/${id}.b64`;}
function validSize(dataLength:number,rawBytes:number){return Number.isSafeInteger(dataLength)&&dataLength>SNAPSHOT_PART_BYTES&&dataLength<=MAX_MULTIPART_ENCODED_BYTES&&Number.isSafeInteger(rawBytes)&&rawBytes>0&&rawBytes<=MAX_RAW_BYTES;}
function validEtag(etag:string){return typeof etag==='string'&&/^[\x21-\x7e]{1,128}$/.test(etag);}
function metadata(id:string,m:{rawBytes:number;dataLength:number;expiresAt:number}){return {snapshot:id,rawBytes:String(m.rawBytes),dataLength:String(m.dataLength),expiresAt:String(m.expiresAt)};}
function matches(object:R2Object,key:string,id:string,m:ObjectSnapshotManifest){
  const expected=metadata(id,m),actual=object.customMetadata;
  return object.key===key&&object.size===m.dataLength&&object.etag===m.etag&&actual&&Object.keys(actual).length===4&&Object.entries(expected).every(([k,v])=>actual[k]===v);
}
export async function writeSnapshotObject(bucket:R2Bucket,id:string,encoded:EncodedSnapshot,expiresAt:number,leaseCurrent:()=>void):Promise<ObjectSnapshotManifest>{
  if(encoded.encoding!=='gzip-base64'||typeof encoded.data!=='string'||!validSize(encoded.data.length,encoded.rawBytes)||expiresAt<=Date.now())invalid();
  const key=objectKey(id,expiresAt),base={dataLength:encoded.data.length,rawBytes:encoded.rawBytes,expiresAt};
  leaseCurrent();
  const object=await bucket.put(key,encoded.data,{onlyIf:{etagDoesNotMatch:'*'},storageClass:'Standard',
    httpMetadata:{contentType:'application/octet-stream',cacheControl:'private, no-store'},customMetadata:metadata(id,base)});
  leaseCurrent();
  if(!object||!validEtag(object.etag))invalid();
  const manifest:ObjectSnapshotManifest={encoding:'gzip-base64-r2',...base,etag:object.etag};
  if(!matches(object,key,id,manifest))invalid();
  return manifest;
}
export async function readSnapshotObject(bucket:R2Bucket|undefined,id:string,manifest:ObjectSnapshotManifest,cancelled?:()=>boolean,signal?:AbortSignal,own?:(promise:Promise<void>)=>void):Promise<EncodedSnapshot|null>{
  if(!manifest||Object.keys(manifest).length!==5||manifest.encoding!=='gzip-base64-r2'||!validSize(manifest.dataLength,manifest.rawBytes)||!validEtag(manifest.etag))invalid();
  const key=objectKey(id,manifest.expiresAt);
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
  const forward=()=>controller.abort();signal?.addEventListener('abort',forward,{once:true});
  const ended=()=>controller.signal.aborted||signal?.aborted||cancelled?.()||manifest.expiresAt<=Date.now();
  let endGet:(()=>void)|undefined;
  try{
    if(!bucket||ended())return null;
    // GET cannot be aborted. Bound the wait and own disposal of any late body.
    const fetched=bucket.get(key);
    const disposal=fetched.then(async object=>{if(object&&ended())await object.body.cancel().catch(()=>{});}).catch(()=>{});
    own?.(disposal);
    const stopped=new Promise<null>(resolve=>{endGet=()=>resolve(null);controller.signal.addEventListener('abort',endGet,{once:true});if(ended())resolve(null);});
    const object=await Promise.race([fetched,stopped]);
    controller.signal.removeEventListener('abort',endGet!);endGet=undefined;
    if(!object)return null;
    if(ended()||!matches(object,key,id,manifest)){
      await object.body.cancel().catch(()=>{});
      if(ended())return null;
      invalid();
    }
    const reader=object.body.getReader(),chunks:string[]=[],decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
    let seen=0,cancelPromise:Promise<void>|undefined;
    const cancel=()=>{cancelPromise??=reader.cancel().catch(()=>{});};
    controller.signal.addEventListener('abort',cancel,{once:true});
    try{
      for(;;){
        if(ended()){cancel();return null;}
        const {value,done}=await reader.read();
        if(ended()){cancel();return null;}
        if(done)break;
        seen+=value.byteLength;
        if(seen>manifest.dataLength||seen>MAX_MULTIPART_ENCODED_BYTES)invalid();
        try{chunks.push(decoder.decode(value,{stream:true}));}catch{invalid();}
      }
      if(seen!==manifest.dataLength)invalid();
      try{chunks.push(decoder.decode());}catch{invalid();}
      return {encoding:'gzip-base64',data:chunks.join(''),rawBytes:manifest.rawBytes};
    }catch(error){cancel();throw error;}
    finally{controller.signal.removeEventListener('abort',cancel);if(cancelPromise)await cancelPromise;reader.releaseLock();}
  }finally{if(endGet)controller.signal.removeEventListener('abort',endGet);clearTimeout(timer);signal?.removeEventListener('abort',forward);}
}
