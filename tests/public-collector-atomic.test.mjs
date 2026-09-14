import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {fileURLToPath} from 'node:url';
import {join,resolve,sep} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {buildPublicCollectorCompletion,publicCollectorCompletionWon,DB_NOW_SQL} from '../lib/public-collector-atomic.mjs';
import {executeCompletion} from './collector-support/sqlite-runner.mjs';

const schema=readFileSync(new URL('../drizzle/0000_brown_bedlam.sql',import.meta.url),'utf8');
const source='bestbuy';
const leaseKey=`collector:public:${source}:lease`;
const lockName=`scanner:${source}`;
const dbNow=db=>Number(db.prepare(`SELECT ${DB_NOW_SQL} AS value`).get().value);
function database(path=':memory:') { const db=new DatabaseSync(path); db.exec(schema); return db; }
function seedLease(db,lease,{until=dbNow(db)+60000,expires=until,owner=lease,recordSource=source,recordLease=lease,kind='private',extra={}}={}) {
  db.prepare('INSERT OR REPLACE INTO price_locks(name,owner,until) VALUES(?,?,?)').run(lockName,owner,until);
  db.prepare('INSERT OR REPLACE INTO price_records(key,kind,value,updated_at,expires_at) VALUES(?,?,?,?,?)').run(leaseKey,kind,JSON.stringify({lease:recordLease,source:recordSource,claimedAt:dbNow(db),cursor:null,mode:'public-v1',...extra}),dbNow(db),expires);
}
function fixture(db,overrides={}) {
  const now=dbNow(db),lease=randomUUID();seedLease(db,lease);
  return {source,lease,now,ttlMs:60000,deals:[deal(now)],withdrawIds:[],status:status(now),revision:randomUUID(),...overrides};
}
function deal(now,extra={}) {return {id:'bestbuy-123',source,retailerId:source,retailer:'Best Buy',title:'A real item',price:100,originalPrice:150,currency:'USD',url:'https://www.bestbuy.com/site/example/sku/123',image:'',category:'electronics',availability:'unknown',condition:'unknown',firstSeen:new Date(now-10000).toISOString(),lastChecked:new Date(now-1000).toISOString(),endsAt:null,...extra};}
function status(now,extra={}) {return {id:source,name:'Best Buy',state:'live',count:1,checkedAt:new Date(now).toISOString(),lastSuccess:new Date(now).toISOString(),message:'Public collector',nextCheck:now+60000,failures:0,cursor:'bounded-opaque-cursor',...extra};}
function savedDeal(db,id='bestbuy-123') {const row=db.prepare('SELECT * FROM price_deals WHERE id=?').get(id);return row?{...row,data:JSON.parse(row.data)}:null;}
function record(db,key) {const row=db.prepare('SELECT * FROM price_records WHERE key=?').get(key);return row?{...row,value:JSON.parse(row.value)}:null;}
function seedDeal(db,value,expires=dbNow(db)+60000) {db.prepare('INSERT INTO price_deals(id,data,first_seen,last_seen,expires_at) VALUES(?,?,?,?,?)').run(value.id,JSON.stringify(value),value.firstSeen,value.lastChecked,expires);}
function dump(db) {return JSON.stringify(['price_deals','price_records','price_locks'].map(table=>db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()));}
function cleanupDirectory(dir) {const root=fileURLToPath(new URL('../test-results/collector/',import.meta.url));assert.ok(resolve(dir).startsWith(resolve(root)+sep));rmSync(dir,{recursive:true,force:true});}
function diskDatabase() {const root=fileURLToPath(new URL('../test-results/collector/',import.meta.url));mkdirSync(root,{recursive:true});const dir=mkdtempSync(join(root,'db-'));const path=join(dir,'state.sqlite');return {dir,path,db:database(path)};}
async function worker(path,batch) {
  const instance=new Worker(new URL('./collector-support/concurrent-worker.mjs',import.meta.url),{workerData:{path,batch}});
  await new Promise((resolve,reject)=>{instance.once('message',resolve);instance.once('error',reject);});
  const result=new Promise((resolve,reject)=>{instance.once('message',data=>data.error?reject(Error(data.error)):resolve(data));instance.once('error',reject);});
  return {start:()=>instance.postMessage('go'),result,instance};
}

test('success atomically publishes deals/status/revision and consumes only its lease',()=>{
 const db=database();try{const input=fixture(db);db.prepare('INSERT INTO price_locks VALUES(?,?,?)').run('scanner:newegg','different-owner',input.now+60000);
 const batch=buildPublicCollectorCompletion(input),out=executeCompletion(db,batch);
 assert.equal(out.won,true);assert.equal(out.results[batch.completionIndex].changes,1);
 const saved=savedDeal(db);assert.equal(saved.first_seen,input.deals[0].firstSeen);assert.equal(saved.last_seen,new Date(input.now).toISOString());assert.equal(saved.expires_at,Date.parse(input.deals[0].lastChecked)+input.ttlMs);
 assert.deepEqual(record(db,'source:bestbuy').value,input.status);assert.deepEqual(record(db,'catalog:revision').value,{value:input.revision});
 const receipt=record(db,leaseKey);assert.equal(receipt.kind,'private');assert.equal(receipt.value.consumed,true);assert.equal(receipt.value.completionState,'live');assert.equal(receipt.value.finalizationNonce,input.revision);assert.equal(receipt.value.lease,input.lease);assert.equal(receipt.value.source,source);assert.equal(receipt.value.consumedAt,receipt.value.transactionNow);
 assert.equal(db.prepare('SELECT * FROM price_locks WHERE name=?').get(lockName),undefined);assert.ok(db.prepare('SELECT * FROM price_locks WHERE name=?').get('scanner:newegg'));
 }finally{db.close();}
});

test('upsert preserves firstSeen and unchanged priceChangedAt, records real price changes',()=>{
 const db=database();try{const input=fixture(db),oldFirst=new Date(input.now-86400000).toISOString(),oldChanged=new Date(input.now-3600000).toISOString();
 seedDeal(db,deal(input.now,{firstSeen:oldFirst,priceChangedAt:oldChanged}));
 assert.equal(executeCompletion(db,buildPublicCollectorCompletion(input)).won,true);let row=savedDeal(db);assert.equal(row.first_seen,oldFirst);assert.equal(row.data.priceChangedAt,oldChanged);
 const second=fixture(db,{now:input.now+1,deals:[deal(input.now,{price:90})]});executeCompletion(db,buildPublicCollectorCompletion(second));row=savedDeal(db);assert.equal(row.first_seen,oldFirst);assert.equal(row.data.priceChangedAt,new Date(second.now).toISOString());
 }finally{db.close();}
});

test('unchanged rows without history fall back to firstSeen and expired offers record reappearance',()=>{
 const db=database();try{const input=fixture(db),original=deal(input.now,{firstSeen:new Date(input.now-86400000).toISOString()});seedDeal(db,original);
 executeCompletion(db,buildPublicCollectorCompletion(input));assert.equal(savedDeal(db).data.priceChangedAt,original.firstSeen);
 db.prepare('UPDATE price_deals SET expires_at=?').run(dbNow(db)-1);const next=fixture(db);executeCompletion(db,buildPublicCollectorCompletion(next));assert.equal(savedDeal(db).data.priceChangedAt,new Date(next.now).toISOString());assert.equal(savedDeal(db).first_seen,original.firstSeen);
 }finally{db.close();}
});

test('observed timestamps and source expiry bound retention; old observations are not renewed',()=>{
 const db=database();try{const input=fixture(db);input.deals=[deal(input.now,{id:'bestbuy-old',lastChecked:new Date(input.now-120000).toISOString()}),deal(input.now,{id:'bestbuy-ending',endsAt:new Date(input.now+5000).toISOString()})];
 executeCompletion(db,buildPublicCollectorCompletion(input));assert.equal(savedDeal(db,'bestbuy-old').expires_at,input.now-60000);assert.equal(savedDeal(db,'bestbuy-ending').expires_at,input.now+5000);
 }finally{db.close();}
});

test('withdrawals only expire source-owned rows even when IDs share the source prefix',()=>{
 const db=database();try{const input=fixture(db);input.withdrawIds=['bestbuy-withdraw','bestbuy-foreign'];
 seedDeal(db,deal(input.now,{id:'bestbuy-withdraw'}));seedDeal(db,deal(input.now,{id:'bestbuy-foreign',source:'newegg'}));
 const foreign=savedDeal(db,'bestbuy-foreign');assert.equal(executeCompletion(db,buildPublicCollectorCompletion(input)).won,true);
 assert.equal(savedDeal(db,'bestbuy-withdraw').expires_at,record(db,leaseKey).value.transactionNow);assert.deepEqual(savedDeal(db,'bestbuy-foreign'),foreign);
 }finally{db.close();}
});

test('one foreign-source upsert collision rejects the entire batch before any mutations',()=>{
 for(const storedSource of ['newegg',null,undefined]){const db=database();try{const input=fixture(db);input.deals=[deal(input.now,{id:'bestbuy-valid'}),deal(input.now,{id:'bestbuy-collision'})];input.withdrawIds=['bestbuy-withdraw'];seedDeal(db,deal(input.now,{id:'bestbuy-collision',source:storedSource,price:77}));seedDeal(db,deal(input.now,{id:'bestbuy-withdraw'}));const before=dump(db);
 const out=executeCompletion(db,buildPublicCollectorCompletion(input));assert.equal(out.won,false);assert.ok(out.results.every(r=>r.changes===0));assert.equal(dump(db),before);
 }finally{db.close();}}
});

test('failed collection uses the same single-use completion path and preserves existing offers',()=>{
 const db=database();try{const input=fixture(db);seedDeal(db,input.deals[0]);const before=savedDeal(db);input.deals=[];input.status=status(input.now,{state:'error',failures:3,nextCheck:input.now+600000,message:'Shared source backoff',cursor:'retained-progress'});
 assert.equal(executeCompletion(db,buildPublicCollectorCompletion(input)).won,true);assert.deepEqual(savedDeal(db),before);assert.deepEqual(record(db,'source:bestbuy').value,input.status);assert.equal(record(db,leaseKey).value.completionState,'error');assert.equal(db.prepare('SELECT * FROM price_locks WHERE name=?').get(lockName),undefined);
 }finally{db.close();}
});

test('duplicate publish and later fail are complete no-ops after the winner',()=>{
 const db=database();try{const input=fixture(db),batch=buildPublicCollectorCompletion(input);executeCompletion(db,batch);const before=dump(db);
 assert.equal(executeCompletion(db,batch).won,false);assert.equal(dump(db),before);
 const fail={...input,revision:randomUUID(),deals:[],status:status(input.now,{state:'error',message:'Late failed reply'})};assert.equal(executeCompletion(db,buildPublicCollectorCompletion(fail)).won,false);assert.equal(dump(db),before);
 }finally{db.close();}
});

test('expired, replaced, missing, malformed or nonprivate lease/lock pairs cause no mutations',()=>{
 const mutations=[
 (db,x)=>db.prepare('UPDATE price_locks SET until=? WHERE name=?').run(dbNow(db)-1,lockName),
 (db,x)=>db.prepare('UPDATE price_records SET expires_at=? WHERE key=?').run(dbNow(db)-1,leaseKey),
 (db,x)=>db.prepare('UPDATE price_records SET expires_at=NULL WHERE key=?').run(leaseKey),
 (db,x)=>db.prepare('DELETE FROM price_locks WHERE name=?').run(lockName),
 (db,x)=>db.prepare('DELETE FROM price_records WHERE key=?').run(leaseKey),
 (db,x)=>db.prepare('UPDATE price_locks SET owner=? WHERE name=?').run(randomUUID(),lockName),
 (db,x)=>seedLease(db,x.lease,{recordLease:randomUUID()}),
 (db,x)=>seedLease(db,x.lease,{recordSource:'newegg'}),
 (db,x)=>seedLease(db,x.lease,{kind:'source'}),
 (db,x)=>db.prepare("UPDATE price_records SET value='broken-json' WHERE key=?").run(leaseKey),
 (db,x)=>seedLease(db,x.lease,{extra:{consumed:true,finalizationNonce:randomUUID()}}),
 (db,x)=>seedLease(db,x.lease,{extra:{finalizationNonce:randomUUID(),transactionNow:dbNow(db)}}),
 ];
 for(const mutate of mutations){const db=database();try{const x=fixture(db);mutate(db,x);const before=dump(db);const out=executeCompletion(db,buildPublicCollectorCompletion(x));assert.equal(out.won,false);assert.ok(out.results.every(result=>result.changes===0));assert.equal(dump(db),before);}finally{db.close();}}
});

test('a stale server timestamp cannot revive a lease already expired by database time',()=>{
 const db=database();try{const input=fixture(db),past=dbNow(db)-5000;seedLease(db,input.lease,{until:past+1000,expires:past+1000});input.now=past;const before=dump(db);assert.equal(executeCompletion(db,buildPublicCollectorCompletion(input)).won,false);assert.equal(dump(db),before);}finally{db.close();}
});

test('a valid transaction can cross the original expiry without committing only a prefix',()=>{
 const db=database();try{const input=fixture(db),until=dbNow(db)+30;seedLease(db,input.lease,{until,expires:until});const out=executeCompletion(db,buildPublicCollectorCompletion(input),index=>{if(index===0)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,60);});assert.ok(dbNow(db)>until);assert.equal(out.won,true);assert.equal(record(db,'catalog:revision').value.value,input.revision);assert.ok(savedDeal(db));assert.equal(record(db,leaseKey).value.consumed,true);}finally{db.close();}
});

test('SQL failure rolls back the gate, deal writes, status, revision and lease consumption together',()=>{
 const db=database();try{const input=fixture(db),batch=buildPublicCollectorCompletion(input),before=dump(db);batch.statements.splice(3,0,{sql:'INSERT INTO missing_table VALUES(1)',params:[]});assert.throws(()=>executeCompletion(db,batch),/missing_table/);assert.equal(dump(db),before);assert.equal(executeCompletion(db,buildPublicCollectorCompletion(input)).won,true);}finally{db.close();}
});

test('two real SQLite connections racing publish/fail produce one whole winner',async()=>{
 const {db,path,dir}=diskDatabase();let workers=[];try{const input=fixture(db);const fail={...input,revision:randomUUID(),deals:[],status:status(input.now,{state:'error',message:'Failed at collector'})};workers=await Promise.all([worker(path,buildPublicCollectorCompletion(input)),worker(path,buildPublicCollectorCompletion(fail))]);workers.forEach(w=>w.start());const results=await Promise.all(workers.map(w=>w.result));assert.equal(results.filter(r=>r.won).length,1);const winner=results[0].won?input:fail;assert.deepEqual(record(db,'source:bestbuy').value,winner.status);assert.equal(record(db,'catalog:revision').value.value,winner.revision);assert.equal(Boolean(savedDeal(db)),results[0].won);assert.equal(db.prepare('SELECT * FROM price_locks WHERE name=?').get(lockName),undefined);}finally{await Promise.all(workers.map(w=>w.instance.terminate()));db.close();cleanupDirectory(dir);}
});

test('completion queued behind a SQLite writer checks expiry after acquiring the write lock',async()=>{
 const {db,path,dir}=diskDatabase();let w;try{const input=fixture(db);const expires=dbNow(db)+150;seedLease(db,input.lease,{until:expires,expires});const batch=buildPublicCollectorCompletion(input);w=await worker(path,batch);db.exec('BEGIN IMMEDIATE');const before=dump(db);w.start();await delay(220);db.exec('COMMIT');const out=await w.result;assert.equal(out.won,false);assert.equal(dump(db),before);}finally{if(w)await w.instance.terminate();db.close();cleanupDirectory(dir);}
});

test('bounded bulk writes use fewer than 100 bindings per statement and remain atomic',()=>{
 const db=database();try{const input=fixture(db);input.deals=Array.from({length:1000},(_,i)=>deal(input.now,{id:`bestbuy-${i}`}));const batch=buildPublicCollectorCompletion(input);assert.ok(batch.statements.every(s=>s.params.length<100));assert.equal(executeCompletion(db,batch).won,true);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM price_deals').get().n,1000);}finally{db.close();}
});

test('builder rejects conflicting IDs, cross-source payloads, invalid timestamps and excessive batches',()=>{
 const db=database();try{const x=fixture(db);for(const patch of [
 {source:'bad/source'},{lease:'not-a-lease'},{revision:'not-a-uuid'},{ttlMs:0},{now:NaN},
 {status:{...x.status,id:'newegg'}},{deals:[{...x.deals[0],source:'newegg'}]},
 {deals:[{...x.deals[0],retailerId:'newegg'}]},{deals:[{...x.deals[0],id:'newegg-1'}]},
 {deals:[{...x.deals[0],price:Infinity}]},{deals:[{...x.deals[0],originalPrice:NaN}]},
 {deals:[{...x.deals[0],lastChecked:'bad'}]},{deals:[{...x.deals[0],endsAt:'bad'}]},
 {deals:[x.deals[0],x.deals[0]]},{deals:Array(1001).fill(x.deals[0])},
 {withdrawIds:['newegg-1']},{withdrawIds:[x.deals[0].id]},
 {deals:[{...x.deals[0],note:'x'.repeat(1_800_000)}]},
 ])assert.throws(()=>buildPublicCollectorCompletion({...x,...patch}));}finally{db.close();}
});

test('completion result reads D1 and SQLite changes without treating a missing result as success',()=>{
 assert.equal(publicCollectorCompletionWon([{meta:{changes:1}}]),true);assert.equal(publicCollectorCompletionWon([{changes:1}]),true);assert.equal(publicCollectorCompletionWon([{changes:1n}]),true);assert.equal(publicCollectorCompletionWon([{meta:{changes:0}}]),false);assert.equal(publicCollectorCompletionWon([]),false);
});
