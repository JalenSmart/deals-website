import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,webcrypto,createHash} from 'node:crypto';
import {compile,deferred} from './v25-ux-harness.mjs';
import {feedTiming} from './feed-timing-harness.mjs';
import * as objectModule from '../lib/feed-object.ts';
import * as codec from '../lib/feed-codec.ts';
import * as queryModule from '../lib/feed-query.ts';
import * as catalog from '../lib/catalog.ts';
import * as coupons from '../lib/coupons.ts';
const epoch=Date.now(),iso=new Date(epoch).toISOString();
const rows=Array.from({length:900},(_,i)=>({id:'item-'+i,source:'fixture',retailer:'Fixture',retailerId:'fixture',title:'Product '+randomBytes(1200).toString('base64'),category:'electronics',price:i+1,originalPrice:(i+1)*2,currency:'USD',discount:50,image:'',url:'https://example.test/'+i,condition:'new',availability:'unknown',firstSeen:iso,lastChecked:iso,endsAt:null,coupon:null,note:null,validUntil:epoch+120000}));
const params=value=>new URLSearchParams(value);
function harness(){
 let now=epoch,builds=0,releases=0;const records=new Map(),objects=new Map(),events=[],hooks={},owned=[],logs=[];
 class Clock extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
 const bucket={put:async(key,data,options)=>{events.push('object-start');await hooks.object?.();const o={key,size:Buffer.byteLength(data),etag:'fixture-etag',customMetadata:options.customMetadata,data};objects.set(key,o);events.push('object-finish');return o;},get:async key=>{events.push('object-get');await hooks.get?.();const o=objects.get(key);return o?{...o,body:new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(o.data));c.close();}})}:null;},delete:async()=>{throw Error('Must not eagerly delete snapshots');}};
 const env={BUCKET:bucket,FEED_SNAPSHOT_R2:'1'};
 const storage={claim:async()=>true,release:async()=>{releases++;events.push('release');await hooks.release?.();},getRecord:async key=>records.get(key)?.value??null,putRecord:async(key,kind,value,expiresAt)=>{events.push(kind+'-start');await hooks.record?.(kind);records.set(key,{kind,value,expiresAt});events.push(kind+'-finish');}};
 function instance(){return compile('lib/feed.ts',{'./feed-timing':feedTiming,'cloudflare:workers':{env,waitUntil:p=>owned.push(p)},'./feed-object':objectModule,'./feed-codec':codec,'./feed-query':queryModule,'./catalog':catalog,'./coupons':coupons,'./stores':{retailerDirectory:[],nearbyBrands:[]},'./security':{digest:async s=>createHash('sha256').update(s).digest('hex')},'./storage':storage,'./scanner':{revision:async()=> 'r2-test',catalog:async()=>{builds++;return {deals:rows,sources:[],updatedAt:iso,scanning:false};}}},{Date:Clock,AbortController,crypto:webcrypto,setTimeout,clearTimeout,console:{error:message=>logs.push(message)}});}
 return {instance,env,objects,records,events,hooks,owned,logs,advance:ms=>now+=ms,get builds(){return builds;},get releases(){return releases;}};
}
test('object and manifest durability precede pointer publication and successful memo',async()=>{
 const h=harness(),put=deferred(),manifest=deferred(),started=deferred(),manifestStarted=deferred();h.hooks.object=()=>{started.resolve();return put.promise;};h.hooks.record=kind=>{if(kind==='feed-snapshot'){manifestStarted.resolve();return manifest.promise;}};
 const instance=h.instance(),work=instance.feed(params('limit=24'));await started.promise;assert.equal(h.records.size,0);assert.equal(h.releases,0);
 put.resolve();await manifestStarted.promise;assert.equal(h.objects.size,1);assert.equal(h.records.size,0);assert.equal(h.releases,0);
 manifest.resolve();const page=await work;assert.equal(page.totalMatching,rows.length);
 assert.deepEqual(h.events,['object-start','object-finish','feed-snapshot-start','feed-snapshot-finish','feed-pointer-start','feed-pointer-finish','release']);
 assert.equal([...h.records.values()].some(r=>r.kind==='feed-snapshot-part'),false);
 assert.equal((await instance.feed(params())).totalMatching,rows.length);assert.equal(h.builds,1);
});
test('expiry during PUT retains an orphan but publishes neither manifest nor pointer',async()=>{
 const h=harness(),gate=deferred(),started=deferred();h.hooks.object=()=>{started.resolve();return gate.promise;};const work=h.instance().feed(params()),rejected=assert.rejects(work,/feed is updating/);await started.promise;h.advance(20000);gate.resolve();await rejected;
 assert.equal(h.objects.size,1);assert.equal(h.records.size,0);assert.equal(h.releases,1);
});
test('failed PUT, manifest, and pointer leave no success memo and allow fresh-owner recovery',async()=>{
 for(const stage of ['object','feed-snapshot','feed-pointer']){
  const h=harness(),instance=h.instance();if(stage==='object')h.hooks.object=async()=>{throw Error('injected');};else h.hooks.record=async kind=>{if(kind===stage)throw Error('injected');};
  await assert.rejects(instance.feed(params()),/injected/);assert.equal(h.releases,1);assert.equal(h.events.includes('feed-pointer-finish'),false);
  delete h.hooks.object;delete h.hooks.record;assert.equal((await instance.feed(params())).ok,true);assert.equal(h.builds,2);
 }
});
test('cold R2 cursors preserve every row and ordering after writes are disabled',async()=>{
 const h=harness(),first=await h.instance().feed(params('limit=48&sort=price'));h.env.FEED_SNAPSHOT_R2='0';
 const second=await h.instance().feed(params({limit:'48',sort:'price',cursor:first.nextCursor}));assert.equal(second.ok,true);assert.equal(second.snapshot.id,first.snapshot.id);assert.equal(second.totalMatching,rows.length);assert.equal(h.builds,1);
 assert.equal(new Set([...first.results,...second.results].map(d=>d.id)).size,96);assert.ok(second.results[0].price>first.results.at(-1).price);
 h.objects.clear();const missing=await h.instance().feed(params({sort:'price',cursor:second.nextCursor}));assert.equal(missing.code,'RESET_REQUIRED');assert.equal(h.builds,1);
});
test('legacy multipart cursor remains readable with R2 writing enabled',async()=>{
 const h=harness();h.env.FEED_SNAPSHOT_R2='0';const first=await h.instance().feed(params());assert.ok([...h.records.values()].some(r=>r.value.encoding==='gzip-base64-parts'));
 h.env.FEED_SNAPSHOT_R2='1';const second=await h.instance().feed(params({cursor:first.nextCursor}));assert.equal(second.ok,true);assert.equal(h.objects.size,0);assert.equal(h.builds,1);
});
test('mismatched prepared expiry cannot extend object snapshot life',async()=>{
 const h=harness(),first=await h.instance().feed(params()),record=[...h.records.values()].find(r=>r.kind==='feed-snapshot'),m=record.value,o=[...h.objects.values()][0];
 const decoded=await codec.decodeSnapshot({encoding:'gzip-base64',data:o.data,rawBytes:m.rawBytes},'parts');decoded.expiresAt+=60000;
 const changed=await codec.encodeSnapshot(decoded,'parts');o.data=changed.data;o.size=changed.data.length;m.dataLength=o.size;m.rawBytes=changed.rawBytes;o.customMetadata.dataLength=String(o.size);o.customMetadata.rawBytes=String(m.rawBytes);
 const out=await h.instance().feed(params({cursor:first.nextCursor}));assert.equal(out.code,'RESET_REQUIRED');
});
test('successful D1 and R2 feeds return before lock release and survive its later failure',{timeout:3000},async()=>{
 for(const enabled of ['0','1']){
  const h=harness(),gate=deferred();h.env.FEED_SNAPSHOT_R2=enabled;h.hooks.release=()=>gate.promise;
  const owner=h.instance(),first=await owner.feed(params());assert.equal(first.ok,true);assert.equal(h.releases,1);
  const peer=await h.instance().feed(params());assert.equal(peer.snapshot.id,first.snapshot.id);assert.equal(h.builds,1);
  gate.reject(Error('release storage failure'));await Promise.all(h.owned);assert.deepEqual(h.logs,['feed_lease_release_failed']);
  assert.equal((await owner.feed(params())).ok,true);assert.equal(h.builds,1);
 }
});
test('failed publication still owns and awaits its release before rejecting',{timeout:3000},async()=>{
 const h=harness(),gate=deferred(),started=deferred();h.hooks.object=async()=>{throw Error('write failure');};h.hooks.release=()=>{started.resolve();return gate.promise;};
 let settled=false;const work=h.instance().feed(params());work.then(()=>settled=true,()=>settled=true);await started.promise;await Promise.resolve();assert.equal(settled,false);
 gate.resolve();await assert.rejects(work,/write failure/);assert.equal(h.records.size,0);
});
