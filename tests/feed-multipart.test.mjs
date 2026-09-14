import * as feedObject from '../lib/feed-object.ts';
import {feedTiming} from './feed-timing-harness.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash,webcrypto} from 'node:crypto';
import {compile} from './v25-ux-harness.mjs';
import * as codec from '../lib/feed-codec.ts';
import * as engine from '../lib/feed-query.ts';
import * as catalog from '../lib/catalog.ts';
import * as coupons from '../lib/coupons.ts';
const now=Date.parse('2026-09-13T20:00:00Z'),iso=new Date(now).toISOString();
const rows=Array.from({length:2400},(_,i)=>({id:'large-'+i,source:'example',retailer:'Example',retailerId:'example',title:'Product '+randomBytes(700).toString('base64'),category:'electronics',price:i+1,originalPrice:(i+1)*2,currency:'USD',discount:50,image:'https://example.test/image/'+i,url:'https://example.test/item/'+i,condition:'new',availability:'unknown',firstSeen:iso,lastChecked:iso,endsAt:null,coupon:null,note:null,validUntil:now+120000}));
function harness(){
 const records=new Map(),events=[],locks=new Map();let writes=()=>{},reads=()=>{},builds=0;
 class Clock extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
 function instance(){return compile('lib/feed.ts',{
  './feed-object':feedObject,'./feed-timing':feedTiming,'cloudflare:workers':{waitUntil(){}},'./scanner':{revision:async()=> 'same-revision',catalog:async()=>{builds++;return {deals:rows,sources:[],updatedAt:iso,scanning:false};}},
  './storage':{claim:async(key,owner)=>{if(locks.has(key))return false;locks.set(key,owner);return true;},release:async(key,owner)=>{if(locks.get(key)===owner)locks.delete(key);},
   getRecord:async key=>{events.push(['read',key]);await reads(key);return records.get(key)?.value??null;},
   putRecord:async(key,kind,value,expiresAt)=>{events.push(['write',key,kind]);await writes(key,kind,value);records.set(key,{kind,value,expiresAt});}},
  './feed-codec':codec,'./feed-query':engine,'./catalog':catalog,'./coupons':coupons,'./stores':{retailerDirectory:[],nearbyBrands:[]},'./security':{digest:async value=>createHash('sha256').update(value).digest('hex')},
 },{AbortController,Date:Clock,crypto:webcrypto,setTimeout,clearTimeout});}
 return {instance,records,events,locks,get builds(){return builds;},onWrite:fn=>{writes=fn;},onRead:fn=>{reads=fn;}};
}
const query=value=>new URLSearchParams(value);

test('a catalog over the single-record limit retains every deal and cold-isolate pagination',async()=>{
 const prepared=engine.createFeedEngine({categoryIds:catalog.categoryIds,bestCouponPlan:coupons.bestCouponPlan}).prepareCatalog({deals:rows,sources:[],updatedAt:iso,scanning:false},{revision:'same-revision',asOf:now});
 await assert.rejects(codec.encodeSnapshot(prepared),e=>e.code==='encoded_too_large');
 const h=harness(),first=await h.instance().feed(query('limit=48'));
 assert.equal(first.ok,true);assert.equal(first.totalMatching,rows.length);assert.equal(first.results.length,48);
 const snapshot=[...h.records.values()].find(r=>r.kind==='feed-snapshot');assert.equal(snapshot.value.encoding,'gzip-base64-parts');
 const parts=[...h.records.values()].filter(r=>r.kind==='feed-snapshot-part');assert(parts.length>=3);assert.equal(parts.length,snapshot.value.parts);
 for(const record of h.records.values()){assert(Buffer.byteLength(JSON.stringify(record.value))<1_000_000);assert.equal(record.expiresAt,now+120000);}
 const kinds=h.events.filter(e=>e[0]==='write').map(e=>e[2]);assert.equal(kinds.at(-1),'feed-pointer');assert.equal(kinds.at(-2),'feed-snapshot');
 const next=await h.instance().feed(query({limit:'48',cursor:first.nextCursor}));assert.equal(next.ok,true);assert.equal(next.snapshot.id,first.snapshot.id);assert.equal(new Set([...first.results,...next.results].map(d=>d.id)).size,96);assert.equal(h.builds,1);
});

test('partial writes never publish a manifest or pointer; a subsequent owner can recover',async()=>{
 const h=harness();h.onWrite((_key,kind,value)=>{if(kind==='feed-snapshot-part'&&value.index===1)throw Error('Write failed');});
 await assert.rejects(h.instance().feed(query()),/Write failed/);assert.equal(h.locks.size,0);assert([...h.records.values()].every(r=>r.kind==='feed-snapshot-part'));
 h.onWrite(()=>{});assert.equal((await h.instance().feed(query())).totalMatching,rows.length);
});

test('missing or foreign snapshot parts cannot become a truncated valid feed',async()=>{
 const h=harness(),first=await h.instance().feed(query());
 const [key,record]=[...h.records].find(([,r])=>r.kind==='feed-snapshot-part');h.records.delete(key);
 const missing=await h.instance().feed(query({cursor:first.nextCursor}));assert.equal(missing.ok,false);assert.equal(missing.code,'RESET_REQUIRED');
 h.records.set(key,{...record,value:{...record.value,snapshot:'foreign'}});
 await assert.rejects(h.instance().feed(query({cursor:first.nextCursor})),/Invalid feed snapshot part/);
});

test('malformed manifests fail before reading any part',async()=>{
 const h=harness(),first=await h.instance().feed(query());const record=[...h.records.values()].find(r=>r.kind==='feed-snapshot');record.value={...record.value,parts:99999};h.events.length=0;
 await assert.rejects(h.instance().feed(query({cursor:first.nextCursor})),/Invalid feed snapshot manifest/);
 assert.equal(h.events.filter(e=>e[0]==='read'&&e[1].includes(':part:')).length,0);
});
