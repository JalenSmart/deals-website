import {env} from 'cloudflare:workers';
import {claim,getRecord,putRecord} from './storage';
import {SNAPSHOT_OBJECT_PREFIX,snapshotObjectExpiry} from './feed-object';

const GATE='feed-object-cleanup:v1',CHECKPOINT='feed-object-cleanup:cursor:v1';
const GRACE_MS=10*60_000;
export async function cleanupFeedObjects(){
  const bucket=env.BUCKET;
  if(!bucket)return;
  const began=Date.now(),owner=crypto.randomUUID();
  let listed=0,deleted=0,pages=0,status:'ok'|'bounded'|'error'='ok';
  const current=()=>{if(Date.now()>=began+50_000)throw new Error('Cleanup lease expired');};
  try{
    // Leave this gate to expire: releasing it would allow another pass immediately.
    if(!await claim(GATE,owner,60_000))return;
    current();
    const saved=await getRecord<{cursor:string|null}>(CHECKPOINT);
    current();
    let cursor=typeof saved?.cursor==='string'&&saved.cursor.length<=4096?saved.cursor:undefined;
    for(;pages<4;){
      current();
      let batch:R2Objects;
      try{batch=await bucket.list({prefix:SNAPSHOT_OBJECT_PREFIX,limit:100,...(cursor?{cursor}:{})});}
      catch(error){current();if(cursor)await putRecord(CHECKPOINT,'system',{cursor:null});throw error;}
      current();pages++;
      if(batch.objects.length>100||batch.truncated&&(!batch.cursor||batch.cursor===cursor||batch.cursor.length>4096)){
        await putRecord(CHECKPOINT,'system',{cursor:null});throw new Error('Invalid cleanup page');
      }
      listed+=batch.objects.length;
      const keys=batch.objects.filter(object=>{const until=snapshotObjectExpiry(object.key);return until!==null&&until<=began-GRACE_MS;}).map(object=>object.key);
      if(keys.length){await bucket.delete(keys);current();deleted+=keys.length;}
      const next=batch.truncated?batch.cursor:null;
      // A late checkpoint can cause bounded rescans, never broader deletion.
      await putRecord(CHECKPOINT,'system',{cursor:next});current();
      if(!next)break;
      cursor=next;
      if(pages===4)status='bounded';
    }
  }catch{status='error';}
  finally{if(pages||status==='error')try{console.info('feed_object_cleanup',{status,pages,listed,deleted});}catch{}}
}
