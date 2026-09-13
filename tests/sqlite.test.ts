import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
const source=readFileSync(new URL("../lib/storage.ts",import.meta.url),"utf8");
function insertFor(table:string){const sql=source.match(new RegExp('prepare\\("(INSERT INTO '+table+'[^"]+)"'))?.[1];assert.ok(sql);return sql;}
function database(){const db=new DatabaseSync(":memory:");db.exec(readFileSync(new URL("../drizzle/0000_brown_bedlam.sql",import.meta.url),"utf8"));return db;}
test("catalog expansion keeps older active stores beyond 2500 newer deals",()=>{
  const db=database();try{const insert=db.prepare(insertFor("price_deals"));const now=Date.now();
    for(let i=0;i<2501;i++)insert.run("new-"+i,JSON.stringify({id:"new-"+i,source:"woot"}),"2026-09-13","2026-09-13",now+60000);
    insert.run("older-amazon",JSON.stringify({id:"older-amazon",source:"amazon"}),"2026-09-01","2026-09-13",now+60000);
    const sql=source.match(/prepare\("(SELECT data,first_seen,expires_at FROM price_deals WHERE expires_at > \?[^"\n]+)"\)/)?.[1];assert.ok(sql);
    const rows=db.prepare(sql).all(now);assert.equal(rows.length,2502);assert.ok(rows.some(row=>JSON.parse(String(row.data)).id==="older-amazon"));
  }finally{db.close();}
});
test("D1 upserts preserve discovery and distinguish actual price changes",()=>{
  const db=database();try{
    const sql=db.prepare(insertFor("price_deals"));const now=Date.now();const first=new Date(now-60000).toISOString();const next=new Date(now).toISOString();
    sql.run("one",JSON.stringify({price:100}),first,first,now+60000);
    sql.run("one",JSON.stringify({price:100}),next,next,now+60000);
    let row=db.prepare("SELECT * FROM price_deals").get()!;assert.equal(row.first_seen,first);assert.equal(JSON.parse(String(row.data)).priceChangedAt,first);
    sql.run("one",JSON.stringify({price:90}),next,next,now+60000);
    row=db.prepare("SELECT * FROM price_deals").get()!;assert.equal(row.first_seen,first);assert.equal(JSON.parse(String(row.data)).priceChangedAt,next);
  }finally{db.close();}
});
test("D1 record upserts migrate scope kinds so overlap checks can find them",()=>{
  const db=database();try{const sql=db.prepare(insertFor("price_records"));sql.run("scope:a","private","[]",1,null);sql.run("scope:a","collector-scope",'{"ids":["one"]}',2,null);assert.equal(db.prepare("SELECT kind FROM price_records").get()!.kind,"collector-scope");}finally{db.close();}
});
test("D1 leases and abuse counters enforce concurrent limits and expiry",()=>{
  const db=database();try{
    const lock=db.prepare(insertFor("price_locks"));assert.ok(lock.get("scan","a",100,0));assert.equal(lock.get("scan","b",100,0),undefined);assert.ok(lock.get("scan","b",300,101));
    const limit=db.prepare(insertFor("price_limits"));for(let i=0;i<3;i++)assert.ok(limit.get("ip",100,0,0,0,3));assert.equal(limit.get("ip",100,0,0,0,3),undefined);assert.ok(limit.get("ip",300,101,101,101,3));
  }finally{db.close();}
});
