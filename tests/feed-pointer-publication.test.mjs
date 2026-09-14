import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {DB_NOW_SQL} from '../lib/public-collector-atomic.mjs';

const source=readFileSync(new URL('../lib/storage.ts',import.meta.url),'utf8');
const helper=source.match(/export async function publishFeedPointer\([\s\S]*?\n\}/)[0];
const code=ts.transpileModule(helper.replace('export ',''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const makePublish=new Function('db','supabase','DB_NOW_SQL',code+'\nreturn publishFeedPointer;');
function fixture(){
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../drizzle/0000_brown_bedlam.sql',import.meta.url),'utf8'));
  const now=()=>Number(db.prepare(`SELECT ${DB_NOW_SQL} AS n`).get().n);
  const input={pointerKey:'feed-v7:latest:revision:123',owner:randomUUID(),id:randomUUID(),expiresAt:now()+120000,deadlineAt:now()+20000};
  const lock='feed-v7:build:revision:123';
  db.prepare('INSERT INTO price_locks VALUES(?,?,?)').run(lock,input.owner,now()+20000);
  let beforeRun=async()=>{};
  const publish=makePublish(()=>({prepare:sql=>({bind:(...params)=>({run:async()=>{await beforeRun();return {meta:db.prepare(sql).run(...params)};}})})}),()=>false,DB_NOW_SQL);
  return{db,input,lock,now,publish,delay:fn=>{beforeRun=fn;}};
}
test('actual pointer helper publishes exact data and keeps the lease for owned cleanup',async()=>{
  const h=fixture();try{
    assert.equal(await h.publish(h.input),true);
    const row=h.db.prepare('SELECT * FROM price_records').get();
    assert.equal(row.kind,'feed-pointer');assert.equal(row.expires_at,h.input.expiresAt);
    assert.deepEqual(JSON.parse(row.value),{id:h.input.id,expiresAt:h.input.expiresAt});
    assert.equal(h.db.prepare('SELECT owner FROM price_locks').get().owner,h.input.owner);
  }finally{h.db.close();}
});
for(const reason of ['missing','replaced','expired lease','expired deadline','expired snapshot','wrong version'])test('actual SQL preserves newer state for '+reason,async()=>{
  const h=fixture();try{
    h.db.prepare('INSERT INTO price_records VALUES(?,?,?,?,?)').run(h.input.pointerKey,'feed-pointer','{"id":"newer"}',h.now(),h.now()+120000);
    if(reason==='missing')h.db.prepare('DELETE FROM price_locks').run();
    if(reason==='replaced')h.db.prepare('UPDATE price_locks SET owner=?').run(randomUUID());
    if(reason==='expired lease')h.db.prepare('UPDATE price_locks SET until=?').run(h.now()-1);
    if(reason==='expired deadline')h.input.deadlineAt=h.now()-1;
    if(reason==='expired snapshot')h.input.expiresAt=h.now()-1;
    if(reason==='wrong version')h.input.pointerKey='feed-v7:latest:another:123';
    const before=JSON.stringify([h.db.prepare('SELECT * FROM price_records').all(),h.db.prepare('SELECT * FROM price_locks').all()]);
    assert.equal(await h.publish(h.input),false);
    assert.equal(JSON.stringify([h.db.prepare('SELECT * FROM price_records').all(),h.db.prepare('SELECT * FROM price_locks').all()]),before);
  }finally{h.db.close();}
});
test('a queued write checks the deadline at SQL execution, after the caller submitted it',async()=>{
  const h=fixture();try{
    h.input.deadlineAt=h.now()+10;
    h.delay(()=>new Promise(resolve=>setTimeout(resolve,25)));
    assert.equal(await h.publish(h.input),false);
    assert.equal(h.db.prepare('SELECT COUNT(*) AS n FROM price_records').get().n,0);
  }finally{h.db.close();}
});
