import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {moduleLoader} from './plain-cart-harness.mjs';
import {buildPromotionCollectorBegin} from '../lib/promotion-collector-atomic.mjs';
import {buildPublicCollectorCompletion} from '../lib/public-collector-atomic.mjs';
import {executeCompletion as run} from './collector-support/sqlite-runner.mjs';
import {parseOfficeDepotPromotions} from '../lib/officedepot-promotions.ts';
import {parseKohlsPromotions} from '../lib/kohls-promotions.ts';
function harness(source='officedepot'){
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../drizzle/0000_brown_bedlam.sql',import.meta.url),'utf8'));
 let backend='D1',assigned=true;const get=async key=>{const r=db.prepare('SELECT value FROM price_records WHERE key=? AND (expires_at IS NULL OR expires_at>?)').get(key,Date.now());return r?JSON.parse(r.value):null;};
 const storage={config:()=>({PUBLIC_COLLECTOR_TOKEN:'test-token',EXTERNAL_COLLECTOR_SOURCES:assigned?source:''}),storageName:()=>backend,consumeLimit:async()=>true,getRecord:get,
  claim:async(name,owner,ttl)=>{const at=Date.now();return !!db.prepare('INSERT INTO price_locks VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET owner=excluded.owner,until=excluded.until WHERE price_locks.until<=? RETURNING name').get(name,owner,at+ttl,at);},
  release:async(name,owner)=>{db.prepare('DELETE FROM price_locks WHERE name=? AND owner=?').run(name,owner);},
  beginPublicCollector:async(active,expiresAt)=>run(db,buildPromotionCollectorBegin({active,expiresAt,nonce:crypto.randomUUID(),name:'Office Depot'})).won,
  completePublicCollector:async input=>run(db,buildPublicCollectorCompletion(input)).won,
 };
 const load=moduleLoader({'../../../lib/storage':storage,'../../../lib/providers':{getProviders:()=>[{id:source,name:source,intervalMs:900000}]},'../../../lib/security':{authorize:async request=>request.headers.get('Authorization')==='Bearer test-token',readBoundedText:async body=>new Response(body).text(),BodyError:class extends Error{}}});
 const {POST}=load('app/api/public-collector/route');
 const post=async(body,auth=true)=>{const response=await POST(new Request('https://example.test/api/public-collector',{method:'POST',headers:{Authorization:auth?'Bearer test-token':'bad'},body:JSON.stringify(body)}));return {status:response.status,body:await response.json()};};
 return {db,get,post,backend:value=>{backend=value;},assign:value=>{assigned=value;}};
}
const claim={action:'claim',source:'officedepot'};

test('Kohls date-only coupons publish atomically through the real route with bounded validity and replay',async()=>{
 const h=harness('kohls');try{
  const claim=await h.post({action:'claim',source:'kohls'});assert.equal(claim.body.claimed,true);
  const feed=parseKohlsPromotions(readFileSync(new URL('./fixtures/kohls-listing.html',import.meta.url),'utf8'),readFileSync(new URL('./fixtures/kohls-printpass.html',import.meta.url),'utf8'),'https://www.kohls.com/ecom/PrintPass/GENERIC_CUSTOMERAPPRECIATION/20260910.html',Date.now());assert.equal(feed.entries.length,3);
  const payload={action:'publish-promotions',source:'kohls',lease:claim.body.lease,mode:'promotions-v1',complete:true,feed};
  const published=await h.post(payload);assert.equal(published.status,200);assert.equal(published.body.promotionCount,3);
  assert.deepEqual(await h.get('retailer-promotions:kohls'),feed);assert.equal((await h.get('source:kohls')).state,'live');assert((await h.get('catalog:revision')).value);
  assert.equal((await h.post(payload)).body.alreadyCompleted,true);
  assert.equal((await h.post({action:'fail',source:'kohls',lease:claim.body.lease,error:{message:'late',retryAfterMs:0}})).status,409);
 }finally{h.db.close();}
});
test('real route claim/publish writes coupon feed and idempotent receipt into shared database',async()=>{
 const h=harness();try{const lease=await h.post(claim);assert.equal(lease.body.claimed,true);assert.equal(lease.body.mode,'promotions-v1');assert(lease.body.reservedUntil>Date.now());assert.equal((await h.post(claim)).body.claimed,false);
 const feed=parseOfficeDepotPromotions(readFileSync(new URL('./fixtures/officedepot-promotions.html',import.meta.url),'utf8'),Date.now());assert.equal(feed.entries.length,1);
 const payload={action:'publish-promotions',source:'officedepot',lease:lease.body.lease,mode:'promotions-v1',complete:true,feed};
 const response=await h.post(payload);assert.equal(response.status,200);assert.equal(response.body.promotionCount,1);assert.deepEqual(await h.get('retailer-promotions:officedepot'),feed);assert.equal((await h.get('source:officedepot')).state,'live');
 assert.equal((await h.post(payload)).body.alreadyCompleted,true);assert.equal((await h.post({action:'fail',source:'officedepot',lease:lease.body.lease,error:{message:'late',retryAfterMs:0}})).status,409);
 }finally{h.db.close();}
});
test('route failure preserves previous coupon feed and extends shared cooldown',async()=>{const h=harness();try{
 const old={retailerId:'officedepot',observedAt:'2026-09-01T00:00:00Z',entries:[]};h.db.prepare('INSERT INTO price_records VALUES(?,?,?,?,?)').run('retailer-promotions:officedepot','retailer-promotions',JSON.stringify(old),Date.now(),Date.now()+60000);
 const lease=await h.post(claim),payload={action:'fail',source:'officedepot',lease:lease.body.lease,error:{message:'parse failure',retryAfterMs:7200000}};
 const result=await h.post(payload);assert.equal(result.status,200);assert(result.body.nextCheck>=Date.now()+7199000);assert.deepEqual(await h.get('retailer-promotions:officedepot'),old);assert.equal((await h.post(payload)).body.alreadyCompleted,true);
 }finally{h.db.close();}});
test('unassigned, unauthorized and unsupported storage requests cannot acquire a lease',async()=>{const h=harness();try{
 assert.equal((await h.post(claim,false)).status,401);h.backend('Supabase');assert.equal((await h.post(claim)).status,409);h.backend('D1');h.assign(false);assert.equal((await h.post(claim)).status,409);assert.equal(h.db.prepare('SELECT count(*) AS n FROM price_locks').get().n,0);
 }finally{h.db.close();}});
test('wrong mode, injected fields and product recovery cursor cannot publish coupons',async()=>{const h=harness();try{const lease=await h.post(claim);assert.equal((await h.post({action:'fail',source:'officedepot',lease:lease.body.lease,error:{message:'x',retryAfterMs:0,nextCursor:'x'}})).status,400);
 const payload={action:'publish-promotions',source:'officedepot',lease:lease.body.lease,mode:'promotions-v1',complete:true,feed:{retailerId:'officedepot',retailer:'Office Depot',observedAt:new Date().toISOString(),entries:[]}};
 for(const patch of [{mode:'public-v1'},{complete:false},{deals:[]},{feed:{...payload.feed,observedAt:'2020-01-01T00:00:00Z'}}])assert.equal((await h.post({...payload,...patch})).status,400);
 assert.equal(await h.get('retailer-promotions:officedepot'),null);assert.equal((await h.post(payload)).body.promotionCount,0);
 }finally{h.db.close();}});
