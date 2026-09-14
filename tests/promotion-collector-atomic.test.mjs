import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {buildPromotionCollectorBegin,buildHostedPromotionCompletion} from '../lib/promotion-collector-atomic.mjs';
import {buildPublicCollectorCompletion,DB_NOW_SQL} from '../lib/public-collector-atomic.mjs';
import {executeCompletion as run} from './collector-support/sqlite-runner.mjs';
const source='officedepot',sk='source:'+source,fk='retailer-promotions:'+source,lk='collector:public:'+source+':lease';
const now=db=>Number(db.prepare(`SELECT ${DB_NOW_SQL} AS at`).get().at);
const record=(db,key)=>db.prepare('SELECT * FROM price_records WHERE key=?').get(key);
const value=(db,key)=>JSON.parse(record(db,key).value);
const dump=db=>JSON.stringify(['price_locks','price_records','price_deals'].map(table=>db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()));
function fixture(){
  const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../drizzle/0000_brown_bedlam.sql',import.meta.url),'utf8'));
  const at=now(db),owner=randomUUID();db.prepare('INSERT INTO price_locks VALUES(?,?,?)').run('scanner:'+source,owner,at+90000);
  const old={id:source,name:'Office Depot',state:'error',count:0,checkedAt:null,lastSuccess:'2026-09-01T00:00:00Z',nextCheck:at-1,failures:3,message:'Previous check',scopeIds:[],cursor:'retained'};
  db.prepare('INSERT INTO price_records VALUES(?,?,?,?,?)').run(sk,'source',JSON.stringify(old),at,null);
  db.prepare('INSERT INTO price_records VALUES(?,?,?,?,?)').run(fk,'retailer-promotions',JSON.stringify({old:'unchanged'}),at,at+100000);
  return {db,at,owner,old};
}
function begin(x){return buildPromotionCollectorBegin({active:{source,lease:x.owner,claimedAt:x.at,mode:'promotions-v1'},expiresAt:x.at+90000,nonce:randomUUID(),name:'Office Depot'});}
function completion(x,kind='public',error=false){
  const status={id:source,name:'Office Depot',state:error?'error':'live',count:0,checkedAt:new Date(x.at).toISOString(),nextCheck:x.at+900000,failures:error?1:0};
  const input={source,status,revision:randomUUID(),...(error?{}:{promotionFeed:{retailerId:source,retailer:'Office Depot',observedAt:new Date(x.at).toISOString(),entries:[]}})};
  return kind==='hosted'?buildHostedPromotionCompletion({...input,owner:x.owner}):buildPublicCollectorCompletion({...input,lease:x.owner,mode:'promotions-v1',now:x.at,ttlMs:1800000});
}
test('claim reserves the shared source interval while preserving status and existing coupons',()=>{
  const x=fixture();try{const oldFeed=record(x.db,fk);assert(run(x.db,begin(x)).won);const status=value(x.db,sk),receipt=value(x.db,lk);
    assert.deepEqual({...status,nextCheck:x.old.nextCheck},x.old);assert.equal(status.nextCheck,receipt.reservationAt+1800000);assert.deepEqual(record(x.db,fk),oldFeed);
    const before=dump(x.db);assert(!run(x.db,begin(x)).won);assert.equal(dump(x.db),before);
  }finally{x.db.close();}
});
test('malformed or invisible source status cannot grant a job without a reservation',()=>{
  for(const bad of ['[]','null','"text"','{bad',JSON.stringify({id:'wrong'}),JSON.stringify({id:source,nextCheck:null}),JSON.stringify({id:source,nextCheck:'0'})]){
    const x=fixture();try{x.db.prepare('UPDATE price_records SET value=? WHERE key=?').run(bad,sk);const before=dump(x.db);assert(!run(x.db,begin(x)).won,bad);assert.equal(dump(x.db),before);}finally{x.db.close();}
  }
  for(const patch of ["kind='private'",'expires_at=1']){const x=fixture();try{x.db.exec(`UPDATE price_records SET ${patch} WHERE key='${sk}'`);const before=dump(x.db);assert(!run(x.db,begin(x)).won);assert.equal(dump(x.db),before);}finally{x.db.close();}}
});
test('claim rollback and expiry crossing preserve all-or-nothing reservation',()=>{
  const x=fixture();try{const before=dump(x.db),batch=begin(x);batch.statements.splice(1,0,{sql:'INSERT INTO missing_table VALUES(1)',params:[]});assert.throws(()=>run(x.db,batch));assert.equal(dump(x.db),before);
    x.db.prepare('UPDATE price_locks SET until=?').run(now(x.db)+100);assert(run(x.db,begin(x),i=>{if(i===0)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,130);}).won);
    assert(value(x.db,sk).nextCheck>now(x.db));
  }finally{x.db.close();}
});
for(const kind of ['hosted','public']){
  test(kind+' expired, replaced and missing ownership cannot touch coupons or cooldown',()=>{
    for(const state of ['expired','replaced','missing']){const x=fixture();try{
      if(kind==='public')assert(run(x.db,begin(x)).won);
      if(state==='expired')x.db.prepare('UPDATE price_locks SET until=?').run(now(x.db)-1);
      if(state==='replaced')x.db.prepare('UPDATE price_locks SET owner=?').run(randomUUID());
      if(state==='missing')x.db.exec('DELETE FROM price_locks');
      const before=dump(x.db);assert(!run(x.db,completion(x,kind)).won);assert.equal(dump(x.db),before);
    }finally{x.db.close();}}
  });
  test(kind+' complete empty replaces old feed; repeated and late failure cannot undo success',()=>{
    const x=fixture();try{if(kind==='public')assert(run(x.db,begin(x)).won);const batch=completion(x,kind);assert(run(x.db,batch).won);assert.deepEqual(value(x.db,fk).entries,[]);assert.equal(record(x.db,fk).expires_at,x.at+1800000);
      const before=dump(x.db);assert(!run(x.db,batch).won);assert(!run(x.db,completion(x,kind,true)).won);assert.equal(dump(x.db),before);
    }finally{x.db.close();}
  });
  test(kind+' error preserves previous coupon value and expiry',()=>{
    const x=fixture();try{if(kind==='public')assert(run(x.db,begin(x)).won);const before=record(x.db,fk);assert(run(x.db,completion(x,kind,true)).won);assert.deepEqual(record(x.db,fk),before);assert.equal(value(x.db,sk).state,'error');}finally{x.db.close();}
  });
  test(kind+' coupon write failure rolls back status and ownership; same attempt can retry',()=>{
    const x=fixture();try{if(kind==='public')assert(run(x.db,begin(x)).won);const before=dump(x.db),batch=completion(x,kind);const broken={...batch,statements:[...batch.statements]};broken.statements.splice(2,0,{sql:'INSERT INTO missing_table VALUES(1)',params:[]});assert.throws(()=>run(x.db,broken));assert.equal(dump(x.db),before);assert(run(x.db,batch).won);}finally{x.db.close();}
  });
  test(kind+' accepted completion finishes when transaction crosses original lease expiry',()=>{
    const x=fixture();try{if(kind==='public')assert(run(x.db,begin(x)).won);x.db.prepare('UPDATE price_locks SET until=?').run(now(x.db)+100);assert(run(x.db,completion(x,kind),i=>{if(i===0)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,130);}).won);assert.equal(value(x.db,sk).state,'live');assert.equal(x.db.prepare('SELECT * FROM price_locks').get(),undefined);}finally{x.db.close();}
  });
}
test('product and promotion leases cannot complete each other',()=>{const x=fixture();try{assert(run(x.db,begin(x)).won);x.db.prepare("UPDATE price_records SET value=json_set(value,'$.mode','public-v1') WHERE key=?").run(lk);const before=dump(x.db);assert(!run(x.db,completion(x)).won);assert.equal(dump(x.db),before);}finally{x.db.close();}});
