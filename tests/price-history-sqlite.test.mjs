import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {pathToFileURL,fileURLToPath} from 'node:url';
const site=fileURLToPath(new URL('../',import.meta.url));
const {historySeriesKey}=await import(pathToFileURL(site+'/lib/price-history-key.mjs'));
const {buildPublicCollectorCompletion,publicCollectorCompletionWon,DB_NOW_SQL}=await import(pathToFileURL(site+'/lib/public-collector-atomic.mjs'));
const schema=readFileSync(site+'/drizzle/0000_brown_bedlam.sql','utf8');
const history=readFileSync(site+'/drizzle/0001_rich_wild_pack.sql','utf8');
const storage=readFileSync(site+'/lib/storage.ts','utf8');
const regular=storage.match(/prepare\("(INSERT INTO price_deals[^"\n]+)"\)/)[1];
const iso=ms=>new Date(ms).toISOString();
const clock=db=>Number(db.prepare(`SELECT ${DB_NOW_SQL} now`).get().now);
const db=()=>{const d=new DatabaseSync(':memory:');d.exec(schema);d.exec(history);return d;};
const deal=(at,extra={})=>({id:'bestbuy-123',source:'bestbuy',retailerId:'bestbuy',retailer:'Best Buy',url:'https://www.bestbuy.com/site/item/sku/123',currency:'USD',condition:'unknown',price:100,originalPrice:150,title:'SYNTHETIC item',category:'electronics',availability:'unknown',image:'',firstSeen:iso(at-100000),lastChecked:iso(at),endsAt:null,...extra});
const write=(d,value,received,sql=regular,expires=clock(d)+3600000)=>d.prepare(sql).run(value.id,JSON.stringify(value),value.firstSeen,iso(received),expires);
const points=d=>d.prepare('SELECT * FROM price_history_points ORDER BY observed_at,id').all();
const series=d=>d.prepare('SELECT * FROM price_history_series ORDER BY last_observed_at,series_key').all();
function atomic(d,values,{expired=false,failAfter=false,withdraw=[]}={}){
  const now=clock(d),lease=randomUUID(),source='bestbuy';
  d.prepare('INSERT OR REPLACE INTO price_locks VALUES(?,?,?)').run('scanner:bestbuy',lease,now+(expired?-1:60000));
  d.prepare('INSERT OR REPLACE INTO price_records VALUES(?,?,?,?,?)').run('collector:public:bestbuy:lease','private',JSON.stringify({lease,source,claimedAt:now,mode:'public-v1'}),now,now+60000);
  const built=buildPublicCollectorCompletion({source,lease,now,ttlMs:3600000,deals:values,withdrawIds:withdraw,status:{id:source,state:'live',nextCheck:now+60000},revision:randomUUID()});
  const results=[];d.exec('BEGIN IMMEDIATE');try{for(const {sql,params} of built.statements)results.push(d.prepare(sql).run(...params));if(failAfter)d.exec('INSERT INTO nonexistent VALUES(1)');d.exec('COMMIT');return publicCollectorCompletionWon(results,built.completionIndex);}catch(error){d.exec('ROLLBACK');throw error;}
}

test('migration does not backfill existing data, firstSeen or originalPrice',()=>{
  const d=new DatabaseSync(':memory:');try{d.exec(schema);const t=clock(d)-60000;write(d,deal(t),t);d.exec(history);assert.equal(points(d).length,0);assert.equal(series(d).length,0);}finally{d.close();}
});
test('regular scanner insert stores real cents and source time, not reference or receipt time',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t,{price:26.98}),t+10000);const [p]=points(d),[s]=series(d);assert.equal(p.price_cents,2698);assert.equal(p.observed_at,t);assert.ok(p.recorded_at>=t+60000);assert.equal(s.first_observed_at,t);assert.notEqual(s.first_observed_at,t-100000);}finally{d.close();}
});
test('unchanged refresh advances watermark but writes no duplicate history point',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t),t);write(d,deal(t+1000),t+1000);assert.equal(points(d).length,1);assert.equal(series(d)[0].last_observed_at,t+1000);assert.equal(series(d)[0].first_observed_at,t);}finally{d.close();}
});
test('actual price change writes another source observation and preserves first observation',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t),t);write(d,deal(t+1000,{price:90}),t+1000);assert.deepEqual(points(d).map(p=>p.price_cents),[10000,9000]);assert.equal(series(d)[0].first_observed_at,t);}finally{d.close();}
});
test('reference/category/title changes do not fabricate price history',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t),t);write(d,deal(t+1000,{originalPrice:999,category:'toys',title:'Updated title'}),t+1000);assert.equal(points(d).length,1);assert.equal(series(d).length,1);}finally{d.close();}
});
test('metadata-only update and explicit expiry withdrawal write no price point',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t),t);d.prepare("UPDATE price_deals SET data=json_set(data,'$.price',2)").run();d.prepare('UPDATE price_deals SET expires_at=?').run(clock(d));assert.equal(points(d).length,1);assert.equal(series(d)[0].last_price_cents,10000);}finally{d.close();}
});
test('BEFORE trigger preserves newer live row using unchanged legacy upsert',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t+2000),t+2000);assert.equal(write(d,deal(t,{price:1}),t+3000).changes,0);assert.equal(points(d).length,1);assert.equal(series(d)[0].last_price_cents,10000);assert.equal(JSON.parse(d.prepare('SELECT data FROM price_deals').get().data).price,100);}finally{d.close();}
});
test('BEFORE trigger preserves every current row column on stale upsert',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t+2000),t+2000);const before=d.prepare('SELECT * FROM price_deals').get();assert.equal(write(d,deal(t,{price:1}),t+3000).changes,0);assert.deepEqual(d.prepare('SELECT * FROM price_deals').get(),before);assert.equal(points(d).length,1);}finally{d.close();}
});
test('same timestamp cannot order conflicting prices or seller identity',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t),t);assert.equal(write(d,deal(t,{price:1}),t+1).changes,0);assert.equal(write(d,deal(t,{productIdentity:{itemId:'123',sellerId:'another'}}),t+2).changes,0);assert.equal(points(d).length,1);}finally{d.close();}
});
test('equal timestamp unchanged quote can update metadata without extending history watermark',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t),t);assert.equal(write(d,deal(t,{title:'Metadata update'}),t+1).changes,1);assert.equal(points(d).length,1);assert.equal(series(d)[0].last_observed_at,t);}finally{d.close();}
});
test('durable watermark rejects older reinsert after unchanged refresh and deal deletion',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t),t);write(d,deal(t+2000),t+2000);d.exec('DELETE FROM price_deals');write(d,deal(t+1000,{price:1}),t+3000);assert.equal(points(d).length,1);assert.equal(series(d)[0].last_observed_at,t+2000);}finally{d.close();}
});
test('condition, seller, variant, offer, source, retailer, URL, membership and location segment identity',()=>{
  const changes=[{condition:'open-box'},{productIdentity:{itemId:'123',sellerId:'S1'}},{productIdentity:{itemId:'123',sellerId:'S1',variantId:'V1'}},{productIdentity:{itemId:'123',sellerId:'S1',variantId:'V1',offerId:'O1'}},{source:'other'},{retailerId:'other'},{url:'https://www.bestbuy.com/site/item/sku/123?ref=other'},{membershipRequired:false},{membershipRequired:true},{priceContext:'source-location'},{sourceLocation:{storeId:'one'}},{sourceLocation:{postalCode:'10001'}},{sourceLocation:{city:'City'}},{sourceLocation:{state:'NY'}}];
  for(const patch of changes){const d=db();try{const t=clock(d)-60000;write(d,deal(t),t);write(d,deal(t+1000,patch),t+1000);assert.equal(series(d).length,2,JSON.stringify(patch));assert.equal(points(d).length,2);}finally{d.close();}}
});
test('identity tuple matches shared contract including boolean values and Unicode trim',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t,{membershipRequired:true,productIdentity:{itemId:' 123 ',sellerId:'\u00a0S1\u00a0',variantId:' ',offerId:'O1'},sourceLocation:{storeId:'S',postalCode:'10001',city:' City ',state:'NY'}}),t);assert.deepEqual(JSON.parse(series(d)[0].series_key),[1,'bestbuy','bestbuy','bestbuy-123','https://www.bestbuy.com/site/item/sku/123','USD','unknown',true,null,'123','S1',null,'O1','S','10001','City','NY']);}finally{d.close();}
});
test('only exact USD cent amounts qualify; invalid fields are skipped without aborting ingestion',()=>{
  const invalid=[{price:1.005},{price:'100'},{price:-1},{price:1000001},{currency:'JPY'},{lastChecked:'not-a-date'},{lastChecked:'2026-02-30T00:00:00Z'},{membershipRequired:1},{productIdentity:{itemId:123}}];
  for(const patch of invalid){const d=db();try{const t=clock(d)-60000;assert.doesNotThrow(()=>write(d,deal(t,patch),t));assert.equal(points(d).length,0,JSON.stringify(patch));}finally{d.close();}}
  const d=db();try{const t=clock(d)-60000;write(d,deal(t,{price:0}),t);assert.equal(points(d)[0].price_cents,0);}finally{d.close();}
});
test('malformed JSON does not abort a source transaction',()=>{
  const d=db();try{assert.doesNotThrow(()=>d.prepare('INSERT INTO price_deals VALUES(?,?,?,?,?)').run('bad','not-json','date','date',clock(d)+60000));assert.equal(points(d).length,0);}finally{d.close();}
});
test('expired and implausibly future observations do not enter history',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t),t,regular,clock(d)-1);write(d,deal(clock(d)+600000,{id:'bestbuy-future'}),t);assert.equal(points(d).length,0);}finally{d.close();}
});
test('history survives deal cleanup and retains first observation when listing returns',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t),t);d.exec('DELETE FROM price_deals');write(d,deal(t+2000,{price:80}),t+2000);assert.equal(points(d).length,2);assert.equal(series(d)[0].first_observed_at,t);}finally{d.close();}
});
test('immutable points are capped to 120 per listing while first metadata remains stable',()=>{
  const d=db();try{const t=clock(d)-600000;for(let i=0;i<140;i++)write(d,deal(t+i*1000,{price:100+i}),t+i*1000);assert.equal(points(d).length,120);assert.equal(series(d)[0].first_observed_at,t);assert.equal(points(d)[0].observed_at,t+20000);}finally{d.close();}
});
test('at most eight identity segments and their points survive per listing',()=>{
  const d=db();try{const t=clock(d)-60000;for(let i=0;i<12;i++)write(d,deal(t+i*1000,{productIdentity:{itemId:'123',sellerId:'S'+i}}),t+i*1000);assert.equal(series(d).length,8);assert.equal(points(d).length,8);}finally{d.close();}
});
test('active-listing write prunes points outside 30 days; state first metadata is not invented',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t),t);const s=series(d)[0];d.prepare('INSERT INTO price_history_points(series_key,deal_id,observed_at,recorded_at,price_cents) VALUES(?,?,?,?,?)').run(s.series_key,s.deal_id,clock(d)-31*86400000,clock(d)-31*86400000,999);write(d,deal(t+1000),t+1000);assert.equal(points(d).length,1);assert.equal(series(d)[0].first_observed_at,t);}finally{d.close();}
});
test('external collector success writes history within actual atomic helper transaction',()=>{
  const d=db();try{const t=clock(d)-1000;assert.equal(atomic(d,[deal(t)]),true);assert.equal(points(d).length,1);assert.equal(points(d)[0].observed_at,t);}finally{d.close();}
});
test('terminal stale collector lease produces no deals, state or history writes',()=>{
  const d=db();try{assert.equal(atomic(d,[deal(clock(d)-1000)],{expired:true}),false);assert.equal(points(d).length,0);assert.equal(series(d).length,0);assert.equal(d.prepare('SELECT count(*) c FROM price_deals').get().c,0);}finally{d.close();}
});
test('subsequent transaction failure rolls history and deal changes back together',()=>{
  const d=db();try{assert.throws(()=>atomic(d,[deal(clock(d)-1000)],{failAfter:true}));assert.equal(points(d).length,0);assert.equal(series(d).length,0);assert.equal(d.prepare('SELECT count(*) c FROM price_deals').get().c,0);}finally{d.close();}
});
test('external collector BEFORE trigger preserves current deal, consumes completion normally',()=>{
  const d=db();try{const t=clock(d)-1000;write(d,deal(t),t);assert.equal(atomic(d,[deal(t-1000,{price:1})]),true);assert.equal(JSON.parse(d.prepare('SELECT data FROM price_deals').get().data).price,100);assert.equal(points(d).length,1);}finally{d.close();}
});
test('external collector withdrawal retains history and cannot invent a zero-price event',()=>{
  const d=db();try{const t=clock(d)-1000;write(d,deal(t),t);assert.equal(atomic(d,[],{withdraw:['bestbuy-123']}),true);assert.equal(points(d).length,1);assert.equal(points(d)[0].price_cents,10000);}finally{d.close();}
});
test('history reads use bounded indexed series and listing lookup',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t),t);const key=series(d)[0].series_key;const plan=d.prepare('EXPLAIN QUERY PLAN SELECT observed_at,recorded_at,price_cents FROM price_history_points WHERE series_key=? AND observed_at>=? ORDER BY observed_at DESC LIMIT 120').all(key,t);assert.match(JSON.stringify(plan),/INDEX/);const current=d.prepare('SELECT s.* FROM price_history_input_v1 v JOIN price_history_series s ON s.series_key=v.series_key WHERE v.deal_id=?').get('bestbuy-123');assert.equal(current.last_price_cents,10000);}finally{d.close();}
});

test('newer source observation with unchanged ingestion millisecond is recorded',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t),t);write(d,deal(t+1000,{price:90}),t);assert.equal(points(d).length,2);assert.equal(series(d)[0].last_observed_at,t+1000);}finally{d.close();}
});
test('stateOrProvinceCode supplies missing or blank state; explicit state wins',()=>{
  for(const [location,state] of [[{stateOrProvinceCode:' NY '},'NY'],[{state:' ',stateOrProvinceCode:' NJ '},'NJ'],[{state:' CA ',stateOrProvinceCode:'NY'},'CA']]){const d=db();try{const t=clock(d)-60000;write(d,deal(t,{sourceLocation:location}),t);assert.equal(JSON.parse(series(d)[0].series_key).at(-1),state);}finally{d.close();}}
});
test('BEFORE INSERT rejects stale replay after deletion from current feed as well as history',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t),t);write(d,deal(t+2000),t+2000);d.exec('DELETE FROM price_deals');assert.equal(write(d,deal(t+1000,{price:1}),t+3000).changes,0);assert.equal(d.prepare('SELECT count(*) n FROM price_deals').get().n,0);assert.equal(points(d).length,1);}finally{d.close();}
});
test('actual atomic mixed batch skips stale row and retains later fresh rows without SQL changes',()=>{
  const d=db();try{const t=clock(d)-1000;write(d,deal(t),t);assert.equal(atomic(d,[deal(t-1000,{price:1}),deal(t,{id:'bestbuy-fresh',price:20})]),true);assert.equal(points(d).length,2);assert.equal(JSON.parse(d.prepare('SELECT data FROM price_deals WHERE id=?').get('bestbuy-123').data).price,100);assert.equal(JSON.parse(d.prepare('SELECT data FROM price_deals WHERE id=?').get('bestbuy-fresh').data).price,20);}finally{d.close();}
});
const readQueries=[...storage.matchAll(/prepare\("(SELECT[^"\n]*price_history[^"\n]+)"\)/g)].map(m=>m[1]);
test('captured key/time/cents mismatch returns no series after a newer price write',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t),t);const key=series(d)[0].series_key;assert.ok(d.prepare(readQueries[0]).get('bestbuy-123',key,t,10000));write(d,deal(t+1000,{price:90}),t+1000);assert.equal(d.prepare(readQueries[0]).get('bestbuy-123',key,t,10000),undefined);}finally{d.close();}
});
test('captured key mismatch returns no series after identity changes',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t),t);const key=series(d)[0].series_key;write(d,deal(t+1000,{condition:'used'}),t+1000);assert.equal(d.prepare(readQueries[0]).get('bestbuy-123',key,t+1000,10000),undefined);}finally{d.close();}
});
test('point query upper bound excludes writes after the series query snapshot',()=>{
  const d=db();try{const t=clock(d)-60000;write(d,deal(t),t);const key=series(d)[0].series_key;assert.ok(d.prepare(readQueries[0]).get('bestbuy-123',key,t,10000));write(d,deal(t+1000,{price:90}),t+1000);const result=d.prepare(readQueries[1]).all(key,t-1,t);assert.equal(result.length,1);assert.equal(result[0].price_cents,10000);}finally{d.close();}
});
test('JavaScript captured tuple key matches SQL exact encoding and fallback',()=>{
 const cases=[{}, {membershipRequired:false}, {membershipRequired:true}, {productIdentity:{itemId:' \u00a0I\u00a0 ',sellerId:'S"\\\n',variantId:'V',offerId:'O'}}, {sourceLocation:{stateOrProvinceCode:' NJ ',city:'Montréal\u2028'}}, {sourceLocation:{state:' ',stateOrProvinceCode:'NY'}}, {sourceLocation:{state:'CA',stateOrProvinceCode:'NY'}}];
 for(const patch of cases){const d=db();try{const t=clock(d)-60000,value=deal(t,patch);write(d,value,t);assert.equal(historySeriesKey(value),series(d)[0].series_key);}finally{d.close();}}
});
