import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {pathToFileURL,fileURLToPath} from 'node:url';
const site=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(site+'/package.json');
const {Miniflare}=require('miniflare');
const {buildPublicCollectorCompletion,publicCollectorCompletionWon}=await import(pathToFileURL(site+'/lib/public-collector-atomic.mjs'));
const history=readFileSync(site+'/drizzle/0001_rich_wild_pack.sql','utf8');
const base=readFileSync(site+'/drizzle/0000_brown_bedlam.sql','utf8');
const storage=readFileSync(site+'/lib/storage.ts','utf8');
const regular=storage.match(/prepare\("(INSERT INTO price_deals[^"\n]+)"\)/)[1];
const iso=ms=>new Date(ms).toISOString();
const row=(time,extra={})=>({id:'bestbuy-123',source:'bestbuy',retailerId:'bestbuy',retailer:'Best Buy',url:'https://www.bestbuy.com/site/item/sku/123',currency:'USD',condition:'unknown',price:100,originalPrice:150,title:'Synthetic',firstSeen:iso(time-100000),lastChecked:iso(time),endsAt:null,...extra});
function statements(sql){const clean=sql.replace(/--[^\n]*/g,'');const triggers=[...clean.matchAll(/CREATE TRIGGER[\s\S]*?END;/g)].map(m=>m[0]);return [...clean.replace(/CREATE TRIGGER[\s\S]*?END;/g,'').split(';').map(x=>x.trim()).filter(Boolean),...triggers];}
test('actual local workerd D1 migration, unchanged scanner SQL, atomic collector, races and rollback',async()=>{
 const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("local test only")}}',compatibilityDate:'2026-05-22',d1Databases:['DB']});
 try {
  const d=await mf.getD1Database('DB');
  for(const s of statements(base+history))await d.prepare(s).run();
  const t=Date.now()-60000;
  const write=(value,received=t)=>d.prepare(regular).bind(value.id,JSON.stringify(value),value.firstSeen,iso(received),Date.now()+3600000).run();
  await write(row(t));await write(row(t+1000,{price:90}));
  assert.equal((await d.prepare('SELECT count(*) n FROM price_history_points').first()).n,2);
  const stale=await write(row(t-1000,{price:1}),t+1000);
  assert.equal(stale.meta.changes,0);assert.equal(JSON.parse((await d.prepare('SELECT data FROM price_deals').first()).data).price,90);
  const now=Date.now(),lease=randomUUID();
  await d.batch([d.prepare('INSERT INTO price_locks VALUES(?,?,?)').bind('scanner:bestbuy',lease,now+60000),d.prepare('INSERT INTO price_records VALUES(?,?,?,?,?)').bind('collector:public:bestbuy:lease','private',JSON.stringify({lease,source:'bestbuy',claimedAt:now,mode:'public-v1'}),now,now+60000)]);
  const build=buildPublicCollectorCompletion({source:'bestbuy',lease,now,ttlMs:3600000,deals:[row(t,{price:1}),row(t+2000,{id:'bestbuy-fresh',price:80})],status:{id:'bestbuy',state:'live',nextCheck:now+60000},revision:randomUUID()});
  const results=await d.batch(build.statements.map(s=>d.prepare(s.sql).bind(...s.params)));
  assert.equal(publicCollectorCompletionWon(results,build.completionIndex),true);
  assert.equal((await d.prepare('SELECT count(*) n FROM price_history_points').first()).n,3);
  assert.equal(JSON.parse((await d.prepare('SELECT data FROM price_deals WHERE id=?').bind('bestbuy-123').first()).data).price,90);
  await assert.rejects(d.batch([d.prepare(regular).bind('bestbuy-rollback',JSON.stringify(row(t,{id:'bestbuy-rollback'})),iso(t),iso(t),now+60000),d.prepare('INSERT INTO price_locks VALUES(?,?,?)').bind(null,'owner',now)]));
  assert.equal((await d.prepare('SELECT count(*) n FROM price_history_points WHERE deal_id=?').bind('bestbuy-rollback').first()).n,0);
  // Match the scanner's 80-row batch size and report local metadata, never call this production latency.
  const start=performance.now();const batch=Array.from({length:80},(_,i)=>row(t,{id:'bestbuy-load-'+i}));
  const measurements=await d.batch(batch.map(value=>d.prepare(regular).bind(value.id,JSON.stringify(value),value.firstSeen,iso(now),now+3600000)));
  const reportOf=(name,ms,measurements)=>({name,rows:80,wallMs:Math.round(ms),rowsRead:measurements.reduce((n,r)=>n+r.meta.rows_read,0),rowsWritten:measurements.reduce((n,r)=>n+r.meta.rows_written,0),reportedDurationMs:measurements.reduce((n,r)=>n+r.meta.duration,0)});
  const reports=[reportOf('new observations',performance.now()-start,measurements)];
  const refreshStart=performance.now();
  const refreshed=await d.batch(batch.map(value=>d.prepare(regular).bind(value.id,JSON.stringify({...value,lastChecked:iso(t+1000)}),value.firstSeen,iso(now),now+3600000)));
  reports.push(reportOf('unchanged-price newer observations',performance.now()-refreshStart,refreshed));
  const metaStart=performance.now();
  const metadata=await d.batch(batch.map(value=>d.prepare(regular).bind(value.id,JSON.stringify({...value,lastChecked:iso(t+1000),title:'Updated synthetic title'}),value.firstSeen,iso(now),now+3600000)));
  reports.push(reportOf('equal observation metadata update',performance.now()-metaStart,metadata));
  assert.equal((await d.prepare('SELECT count(*) n FROM price_deals WHERE id LIKE ?').bind('bestbuy-load-%').first()).n,80);
 } finally {await mf.dispose();}
});
