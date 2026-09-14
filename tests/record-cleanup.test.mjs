import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {moduleLoader} from './plain-cart-harness.mjs';
const at=Date.parse('2026-09-14T08:00:00Z');
function setup(hook=()=>{}){
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec(readFileSync(new URL('../drizzle/0000_brown_bedlam.sql',import.meta.url),'utf8'));
 sqlite.exec(readFileSync(new URL('../drizzle/0004_whole_dragon_man.sql',import.meta.url),'utf8'));
 let now=at;const calls=[],logs=[];
 class Clock extends Date{static now(){return now;}}
 const DB={prepare(sql){return{bind(...params){return{async run(){calls.push({sql,params});await hook({calls,sqlite,advance:ms=>{now+=ms;}});const result=sqlite.prepare(sql).run(...params);return {meta:{changes:Number(result.changes)}};}};}};}};
 const storage=moduleLoader({'cloudflare:workers':{env:{DB}},'./retailer-core':{},'./public-collector-atomic.mjs':{},'./promotion-collector-atomic.mjs':{},'./public-collector':{},'./price-history-key.mjs':{},'./price-history':{}},{Date:Clock,process:{env:{}},console:{info:(name,data)=>logs.push({name,...data})}})('lib/storage');
 const insert=sqlite.prepare('INSERT INTO price_records VALUES(?,?,?,?,?)');
 for(let i=0;i<100;i++)insert.run('expired-'+String(i).padStart(3,'0'),'feed-snapshot-part','x'.repeat(1024),at,at-100+i);
 for(const [key,expiry] of [['permanent',null],['exact',at],['future',at+60000]])insert.run(key,'system','{}',at,expiry);
 return{sqlite,calls,logs,storage};
}
test('actual housekeeping removes at most32 oldest expired records in separate indexed transactions',async()=>{
 const h=setup();try{
  await h.storage.cleanupRecords();assert.equal(h.calls.length,4);
  assert.equal(h.sqlite.prepare('SELECT count(*) n FROM price_records').get().n,71);
  assert.equal(h.sqlite.prepare('SELECT min(key) k FROM price_records WHERE key LIKE ?').get('expired-%').k,'expired-032');
  assert.equal(h.logs[0].rows,32);assert.equal(h.logs[0].passes,4);assert.equal(h.logs[0].budgetExhausted,false);
  for(const call of h.calls){const plan=h.sqlite.prepare('EXPLAIN QUERY PLAN '+call.sql).all(...call.params);assert(plan.some(row=>row.detail.includes('COVERING INDEX price_records_expiry_key')));assert(!plan.some(row=>/SCAN price_records|USE TEMP B-TREE/.test(row.detail)));}
  await h.storage.cleanupRecords();await h.storage.cleanupRecords();await h.storage.cleanupRecords();
  assert.deepEqual(h.sqlite.prepare('SELECT key FROM price_records ORDER BY key').all().map(row=>row.key),['exact','future','permanent']);
  assert.equal(h.logs.at(-1).rows,4);assert.equal(h.logs.at(-1).passes,1);
 }finally{h.sqlite.close();}
});
test('a refreshed record survives the actual deletion statement',async()=>{
 const h=setup(({calls,sqlite})=>{if(calls.length===1)sqlite.prepare('UPDATE price_records SET expires_at=? WHERE key=?').run(at+60000,'expired-000');});
 try{await h.storage.cleanupRecords();assert.equal(h.sqlite.prepare('SELECT expires_at FROM price_records WHERE key=?').get('expired-000').expires_at,at+60000);}finally{h.sqlite.close();}
});
test('slow housekeeping yields after a started transaction and reports capacity pressure',async()=>{
 const h=setup(({advance})=>advance(1100));try{await h.storage.cleanupRecords();assert.equal(h.calls.length,1);assert.equal(h.logs[0].rows,8);assert.equal(h.logs[0].budgetExhausted,true);}finally{h.sqlite.close();}
});
test('a failed transaction stops the pass without starting more database work',async()=>{
 const h=setup(({calls})=>{if(calls.length===2)throw Error('Database stalled');});try{await assert.rejects(h.storage.cleanupRecords(),/Database stalled/);assert.equal(h.calls.length,2);assert.equal(h.sqlite.prepare('SELECT count(*) n FROM price_records').get().n,95);}finally{h.sqlite.close();}
});
