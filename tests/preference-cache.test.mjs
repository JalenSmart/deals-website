import {feedTiming} from './feed-timing-harness.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const site=process.env.SITE_DIR||process.env.PERSONALIZATION_TEST_SITE||fileURLToPath(new URL('../',import.meta.url));
const shared=await import(pathToFileURL(path.join(site,'tests/v25-ux-harness.mjs')).href);
const compile=(file,deps,globals)=>shared.compile(path.relative(shared.site,path.join(site,file)),deps,globals);
const feedEngine=await import(pathToFileURL(path.join(site,'lib/feed-query.ts')).href);
const coupons=await import(pathToFileURL(path.join(site,'lib/coupons.ts')).href);
const catalogModule=await import(pathToFileURL(path.join(site,'lib/catalog.ts')).href);
const stores=await import(pathToFileURL(path.join(site,'lib/stores.ts')).href);
const codec=await import(pathToFileURL(path.join(site,'lib/feed-codec.ts')).href);
const now=Date.parse('2026-09-13T12:00:00Z'),iso=new Date(now).toISOString();
const rows=Array.from({length:60},(_,i)=>({id:'deal-'+String(i).padStart(3,'0'),source:i>=40?'nike':'amazon',retailer:i>=40?'Nike':'Amazon',retailerId:i>=40?'nike':'amazon',title:'Known public listing '+i,category:i>=40?'shoes':'electronics',price:100,originalPrice:200,currency:'USD',discount:50,image:'',url:'https://example.test/item/'+i,condition:'new',availability:'unknown',firstSeen:iso,lastChecked:iso,availableAt:null,endsAt:null,coupon:null,note:null,reference:'Advertised reference',validUntil:now+120000}));
function instance(){
 const records=new Map(),claims=new Map();let builds=0;
 class FixedDate extends Date{static now(){return now;}}
 const module=compile('lib/feed.ts',{
  './feed-timing':feedTiming,'cloudflare:workers':{waitUntil(){}},
  './scanner':{revision:async()=> 'catalog-rev',catalog:async()=>{builds++;return{deals:rows,sources:[],updatedAt:iso,scanning:false};}},
  './storage':{getRecord:async key=>records.get(key)?.value??null,putRecord:async(key,kind,value,expiresAt)=>{records.set(key,{kind,value,expiresAt});},claim:async(key,owner)=>{if(claims.has(key))return false;claims.set(key,owner);return true;},release:async(key,owner)=>{if(claims.get(key)===owner)claims.delete(key);}},
  './security':{digest:async value=>createHash('sha256').update(String(value)).digest('hex')},'./coupons':coupons,'./catalog':catalogModule,'./stores':stores,'./feed-query':feedEngine,'./feed-codec':codec,
 },{crypto,Date:FixedDate,setTimeout,clearTimeout});
 return{feed:params=>module.feed(new URLSearchParams(params)),records,get builds(){return builds;}};
}
test('actual feed shares only public prepared catalog and binds preferred choices to distinct cursors',async()=>{
 const f=instance(),nike=await f.feed({preferredStores:'nike',limit:'7'}),amazon=await f.feed({preferredStores:'amazon',limit:'7'}),plain=await f.feed({limit:'7'});
 assert.equal(nike.ok,true);assert.equal(amazon.ok,true);assert.equal(plain.ok,true);assert.equal(f.builds,1);
 assert.notEqual(nike.snapshot.id,amazon.snapshot.id);assert.notEqual(nike.snapshot.id,plain.snapshot.id);assert.equal(nike.snapshot.id.split('.')[0],amazon.snapshot.id.split('.')[0]);
 assert.equal(nike.results[0].retailerId,'nike');assert.equal(amazon.results[0].retailerId,'amazon');assert.equal(plain.personalized,false);
 const wrong=await f.feed({preferredStores:'amazon',limit:'7',cursor:nike.nextCursor});assert.equal(wrong.ok,false);assert.equal(wrong.code,'RESET_REQUIRED');
 const next=await f.feed({preferredStores:'nike',limit:'7',cursor:nike.nextCursor});assert.equal(next.ok,true);assert.equal(next.snapshot.id,nike.snapshot.id);assert.equal(new Set([...nike.results,...next.results].map(row=>row.id)).size,14);
 const canonicalA=await f.feed({preferredStores:'nike,amazon',limit:'7'}),canonicalB=await f.feed({preferredStores:'amazon,nike,nike',limit:'7'});assert.equal(canonicalA.snapshot.id,canonicalB.snapshot.id);assert.deepEqual(canonicalA.results,canonicalB.results);
 assert.equal(f.builds,1);assert.equal(f.records.size,2);
 for(const [key,record]of f.records){assert.match(key,/^feed-v7:/);assert.doesNotMatch(key,/nike|amazon|preferredStores/);if(record.kind==='feed-snapshot'){const decoded=await codec.decodeSnapshot(record.value);assert.equal(decoded.rows.length,60);assert.equal(decoded.query,undefined);assert.equal(decoded.preferredStores,undefined);assert.doesNotMatch(JSON.stringify(decoded),/"preferredStores"|"favoriteStores"|"email"|"phone"|"account"/);}}
});

test('actual feed binds all shopping groups to query cursors and reuses the prepared catalog',async()=>{
 const f=instance(),plain=await f.feed({limit:'7'});
 assert.ok(plain.nextCursor);
 for(const selection of [{productType:'shirts'},{ageRange:'2-4y'},{clothingSize:'l'},{audience:'men'}]){
  const result=await f.feed({...selection,limit:'7'});assert.equal(result.ok,true);assert.equal(result.totalMatching,0);assert.equal(result.personalized,false);
  assert.notEqual(result.snapshot.id,plain.snapshot.id);
  const wrong=await f.feed({...selection,limit:'7',cursor:plain.nextCursor});assert.equal(wrong.ok,false);assert.equal(wrong.code,'RESET_REQUIRED');
 }
 assert.equal(f.builds,1);
});
