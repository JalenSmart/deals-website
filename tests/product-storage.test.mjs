import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const site=process.env.PRICE_DEALS_SITE??process.cwd();
const {buildProductWrite,buildProductPage,finishProductPage,buildProductLookup,buildProductCleanup,productFtsQuery,normalizeProductQuery}=await import(pathToFileURL(site+'/lib/product-sql.ts'));
const migration=process.env.PRICE_PRODUCTS_SCHEMA??readdirSync(site+'/drizzle').filter(name=>name.endsWith('.sql')).map(name=>site+'/drizzle/'+name).find(path=>/CREATE TABLE\s+["`]?price_products["`]?\s*\(/i.test(readFileSync(path,'utf8')));
assert(migration,'Generated product migration is required (or PRICE_PRODUCTS_SCHEMA for prototype-only testing)');
const schema=readFileSync(migration,'utf8');
test('product migration uses LF for remote D1 compound-statement parsing',()=>{
 assert(!schema.includes('\r'),'CRLF trigger migrations can fail remote D1 query parsing');
 assert.match(readFileSync(site+'/.gitattributes','utf8'),/^drizzle\/\*\.sql text eol=lf$/m);
});
const now=Date.now(),iso=n=>new Date(n).toISOString();
const fixture=(i=1,overrides={})=>{
 const identity={source:'walmart',retailerId:'walmart',id:'walmart-'+i,url:'https://www.walmart.com/ip/'+i,currency:'USD',condition:'new',productIdentity:{itemId:String(i)}};
 return {version:1,listingKey:'wm1_'+String(i).padStart(64,'0'),identity,observedAt:iso(now-1000),ingestedAt:iso(now),expiresAt:now+3599000,state:'observed',product:{id:identity.id,title:'Coffee maker '+i,category:'home',price:10,currency:'USD',availability:'in-stock',lastChecked:iso(now-1000)},...overrides};
};
const fp=o=>JSON.stringify([o.identity,o.state,o.product?.price,o.product?.title,o.product?.category]);
const db=()=>{const d=new DatabaseSync(':memory:');d.exec(schema);return d;};
const run=(d,s)=>d.prepare(s.sql).run(...s.params);
const all=(d,s)=>d.prepare(s.sql).all(...s.params);
// Synthetic test fingerprints intentionally include complete material payload via SHA256.
import {createHash} from 'node:crypto';
const payload=o=>({observation:o,fingerprint:createHash('sha256').update(fp(o)).digest('hex')});
const save=(d,o,t=now)=>run(d,buildProductWrite((Array.isArray(o)?o:[o]).map(payload),t));
const stored=(d,key)=>d.prepare('SELECT * FROM price_products WHERE listing_key=?').get(key);
const page=(d,q={},cursor=null,t=now,limit=12)=>finishProductPage(all(d,buildProductPage(q,t,cursor)),q,cursor,limit);

test('first observation, cents-preserving JSON and independent deal expiry',()=>{const d=db(),o=fixture(1);o.product.price=0.01;o.product.validUntil=now+1;save(d,o);const result=page(d);assert.equal(result.observations[0].product.price,0.01);assert.equal(result.observations[0].expiresAt,o.expiresAt);assert.equal(result.observations[0].product.firstSeen,o.observedAt);d.close();});
test('newer observation preserves firstSeen and stable rowid',()=>{const d=db(),o=fixture(1);save(d,o);const old=stored(d,o.listingKey);save(d,{...o,observedAt:iso(now-500),product:{...o.product,price:9}});const next=stored(d,o.listingKey);assert.equal(next.first_seen,old.first_seen);assert.equal(next.row_id,old.row_id);assert.equal(JSON.parse(next.product_json).price,9);d.close();});
test('older observation cannot replace price, extend expiry or hide current listing',()=>{const d=db(),o=fixture(1);save(d,o);const original=stored(d,o.listingKey);save(d,{...o,observedAt:iso(now-2000),expiresAt:now+3500000,product:{...o.product,price:1}});assert.deepEqual(stored(d,o.listingKey),original);d.close();});
test('identical equal-source-time replay never extends expiry',()=>{const d=db(),o=fixture(1,{expiresAt:now+10000});save(d,o);save(d,{...o,expiresAt:now+100000,ingestedAt:iso(now+10)},now+10);assert.equal(stored(d,o.listingKey).expires_at,now+10000);assert.equal(page(d,{},null,now+10001).observations.length,0);d.close();});
test('equal-time conflict hides the exact listing until a strictly newer observation',()=>{const d=db(),o=fixture(1);save(d,o);save(d,{...o,product:{...o.product,price:1}});assert.equal(stored(d,o.listingKey).conflicted,1);assert.equal(page(d).observations.length,0);assert.equal(all(d,buildProductLookup(o.listingKey,now)).length,0);save(d,o);assert.equal(page(d).observations.length,0);save(d,{...o,observedAt:iso(now-500),product:{...o.product,price:8}});assert.equal(page(d).observations[0].product.price,8);d.close();});
test('different seller identity remains independent and OOS only tombstones its exact key',()=>{const d=db(),a=fixture(1),b=fixture(2);b.identity={...a.identity,productIdentity:{itemId:'1',sellerId:'other'}};save(d,[a,b]);save(d,{...a,state:'out-of-stock',product:null,observedAt:iso(now-500)});assert.equal(page(d).observations.length,1);assert.equal(page(d).observations[0].listingKey,b.listingKey);const tomb=all(d,buildProductLookup(a.listingKey,now))[0];assert.equal(tomb.state,'out-of-stock');assert.equal(tomb.product_json,null);assert.equal(all(d,buildProductLookup(a.listingKey,a.expiresAt)).length,0);d.close();});
test('equal-time observed/OOS contradiction is hidden regardless of arrival order',()=>{for(const reverse of [false,true]){const d=db(),a=fixture(1),oos={...a,state:'out-of-stock',product:null};for(const o of reverse?[oos,a]:[a,oos])save(d,o);assert.equal(stored(d,a.listingKey).conflicted,1);assert.equal(all(d,buildProductLookup(a.listingKey,now)).length,0);d.close();}});
test('same key and different identity is hidden even with a newer timestamp',()=>{const d=db(),a=fixture(1);save(d,a);save(d,{...a,observedAt:iso(now-500),identity:{...a.identity,productIdentity:{itemId:'99'}}});assert.equal(stored(d,a.listingKey).conflicted,1);assert.equal(page(d).observations.length,0);d.close();});
test('title index removes old terms, preserves shared terms, and hides conflict entries consistently',()=>{const d=db(),a=fixture(1);save(d,a);save(d,{...a,observedAt:iso(now-500),product:{...a.product,title:'Coffee grinder'}});assert.equal(page(d,{query:'coffee maker'}).observations.length,0);assert.equal(page(d,{query:'coff grind'}).observations.length,1);save(d,{...a,observedAt:iso(now-500),product:{...a.product,title:'Coffee second'}});assert.equal(page(d,{query:'coffee'}).observations.length,0);d.prepare("INSERT INTO price_products_fts(price_products_fts,rank) VALUES('integrity-check',1)").run();d.close();});
test('unchanged-title refresh keeps exactly one FTS result',()=>{const d=db(),a=fixture(1);save(d,a);for(let i=1;i<=15;i++)save(d,{...a,observedAt:iso(now-1000+i),product:{...a.product,price:i}});assert.equal(page(d,{query:'coffee'}).observations.length,1);d.close();});
test('ordinary keyset pagination reaches every one of 1205 products',()=>{const d=db();for(let i=1;i<=1205;i+=200)save(d,Array.from({length:Math.min(200,1206-i)},(_,j)=>fixture(i+j)));const ids=[],q={};let cursor=null;do{const p=page(d,q,cursor,now,24);ids.push(...p.observations.map(o=>o.listingKey));cursor=p.nextCursor;}while(cursor);assert.equal(ids.length,1205);assert.equal(new Set(ids).size,1205);assert.equal(all(d,buildProductPage({itemId:'1',retailer:'walmart'},now))[0].listing_key,fixture(1).listingKey);d.close();});
test('FTS keyset pagination reaches products beyond the first 1000',()=>{const d=db();for(let i=1;i<=1025;i+=200)save(d,Array.from({length:Math.min(200,1026-i)},(_,j)=>fixture(i+j)));let cursor=null,count=0;do{const p=page(d,{query:'coff'},cursor,now,24);count+=p.observations.length;cursor=p.nextCursor;}while(cursor);assert.equal(count,1025);d.close();});
test('high-water cursor excludes later inserts; updates keep original order',()=>{const d=db();save(d,Array.from({length:30},(_,i)=>fixture(i+1)));const p=page(d);assert.equal(p.nextCursor.ceiling,30);save(d,fixture(999));save(d,{...fixture(1),observedAt:iso(now-500)});let c=p.nextCursor,ids=[...p.observations.map(o=>o.listingKey)];do{const next=page(d,{},c);ids.push(...next.observations.map(o=>o.listingKey));c=next.nextCursor;}while(c);assert.equal(ids.length,30);assert(!ids.includes(fixture(999).listingKey));d.close();});
test('expired candidates can return empty bounded window with a progressing continuation',()=>{const d=db();save(d,fixture(1));for(let i=2;i<=202;i+=200)save(d,Array.from({length:Math.min(200,203-i)},(_,j)=>fixture(i+j,{expiresAt:now+60000})));const a=page(d,{query:'coffee'},null,now+60001);assert.equal(a.observations.length,0);assert.equal(a.scanned,200);assert(a.nextCursor);const b=page(d,{query:'coffee'},a.nextCursor,now+60001);assert.equal(b.observations.length,1);assert.equal(b.observations[0].listingKey,fixture(1).listingKey);d.close();});
test('retailer/category intersections never leak foreign rows from bounded FTS windows',()=>{const d=db();const a=fixture(1),b=fixture(2);b.product.category='electronics';save(d,[a,b]);assert.equal(page(d,{query:'coffee',category:'home',retailer:'walmart'}).observations[0].listingKey,a.listingKey);assert.equal(page(d,{query:'coffee',retailer:'target'}).observations.length,0);d.close();});
test('cursor is bound to exact query and enforces safe integer high-water bounds',()=>{const d=db();save(d,Array.from({length:30},(_,i)=>fixture(i+1)));const c=page(d).nextCursor;for(const patch of [{before:0},{before:NaN},{ceiling:1},{version:2}])assert.throws(()=>buildProductPage({},now,{...c,...patch}));assert.throws(()=>buildProductPage({query:'coffee'},now,c));d.close();});
test('literal token prefix query escapes FTS operator syntax and rejects empty/large input',()=>{assert.equal(productFtsQuery('coffee OR maker'),'"coffee"* AND "OR"* AND "maker"*');assert.equal(productFtsQuery('"coffee" -maker*'),'"coffee"* AND "maker"*');for(const q of ['***','a b c d e f g','x'.repeat(41)])assert.throws(()=>productFtsQuery(q));assert.throws(()=>normalizeProductQuery({query:'x'.repeat(161)}));assert.throws(()=>normalizeProductQuery({query:'\ud800'}));assert.throws(()=>normalizeProductQuery({itemId:'1'}));assert.throws(()=>normalizeProductQuery({itemId:'1',retailer:'walmart',query:'coffee'}));});

test('common plural shopping words find singular saved titles without broad stem prefixes',()=>{
 const d=db();
 const examples=[['Bananas','Fresh Banana, Each','Bananaland toy'],['Diapers','Baby Diaper Size 4','Diapering table'],['Batteries','AA Battery 8 Pack','Batteryless light'],['Cookies','Chocolate Cookie','Cookyland game'],['Tomatoes','Roma Tomato','Tomatometer toy'],['Shoes','Running Shoe','Shorts'],['Dresses','Summer Dress','Dressing table'],['Glasses','Drinking Glass','Glassy ornament'],['Knives','Kitchen Knife','Knifemaking book'],['Leaves','Bay Leaf','Leafy salad']];
 let id=1;
 for(const [query,title,unrelated] of examples){
  const a=fixture(id++),b=fixture(id++);a.product.title=title;b.product.title=unrelated;save(d,[a,b]);
  assert.deepEqual(page(d,{query,retailer:'walmart'}).observations.map(o=>o.product.title),[title],query);
 }
 const multi=fixture(id++);multi.product.title='Organic Fresh Banana Each';save(d,multi);
 assert.deepEqual(page(d,{query:'organic bananas'}).observations.map(o=>o.product.title),[multi.product.title]);
 assert.equal(page(d,{query:'organic batteries'}).observations.length,0);
 const branded=fixture(id++),foreign=fixture(id++);branded.product.title='Vans Classic Shoe';foreign.product.title='Van Heusen Oxford Shoe';save(d,[branded,foreign]);
 assert.deepEqual(page(d,{query:'Vans shoes'}).observations.map(o=>o.product.title),[branded.product.title]);
 for(const query of ['Adidas','ASUS','Citrus','Glass','1984','AX3000S','café','バナナ']){
  const a=fixture(id++);a.product.title=query;save(d,a);
  assert(page(d,{query}).observations.some(o=>o.listingKey===a.listingKey),query);
 }
 for(const query of ['Vans','Adidas','Pampers','Huggies','Always','Crocs','Skechers','ASUS','1984','AX3000S'])assert.equal(productFtsQuery(query),'"'+query+'"*');
 d.close();
});

test('plural candidate pagination has no duplicates and retains query and freshness boundaries',()=>{
 const d=db(),q={query:'bananas',retailer:'walmart'};
 const rows=Array.from({length:31},(_,i)=>{const a=fixture(i+1);a.product.title=i%2?'Fresh Banana Each':'Fresh Bananas Bunch';return a;});save(d,rows);
 let cursor=null;const ids=[];
 do{const p=page(d,q,cursor,now,6);ids.push(...p.observations.map(o=>o.listingKey));cursor=p.nextCursor;if(cursor)assert.throws(()=>buildProductPage({...q,query:'banana'},now,cursor));}while(cursor);
 assert.equal(ids.length,31);assert.equal(new Set(ids).size,31);
 assert.equal(page(d,q,null,now+3600000).observations.length,0);
 assert.equal(page(d,{...q,retailer:'target'}).observations.length,0);
 assert.throws(()=>buildProductPage(q,now,{version:1,key:JSON.stringify([1,'bananas','walmart',null,null]),before:30,ceiling:31}));
 d.close();
});
test('caps batches, payloads, timestamps and public page sizes before D1 work',()=>{assert.throws(()=>buildProductWrite([],now));assert.throws(()=>buildProductWrite(Array.from({length:201},()=>payload(fixture())),now));for(const o of [fixture(1,{expiresAt:now}),fixture(1,{expiresAt:now+3600001}),fixture(1,{observedAt:iso(now+1)}),fixture(1,{listingKey:'\ud800'})])assert.throws(()=>buildProductWrite([payload(o)],now));assert.throws(()=>finishProductPage([],{},null,25));assert.throws(()=>finishProductPage([],{},null,0));});
test('DB time rejects a delayed expired payload even if the builder validated it earlier',()=>{const d=db(),o=fixture(1,{observedAt:iso(now-7200000),ingestedAt:iso(now-7199000),expiresAt:now-3600000});const statement=buildProductWrite([payload(o)],now-7198000);run(d,statement);assert.equal(d.prepare('SELECT count(*) n FROM price_products').get().n,0);d.close();});
test('cleanup retains short-expiry watermark until all replays are too old',()=>{const d=db(),o=fixture(1,{expiresAt:now+60000});save(d,o);run(d,buildProductCleanup(now+60001));assert(stored(d,o.listingKey));save(d,{...o,expiresAt:now+100000});assert.equal(stored(d,o.listingKey).expires_at,now+60000);run(d,buildProductCleanup(now+3600001));assert.equal(stored(d,o.listingKey),undefined);d.close();});
test('cleanup is bounded to 500 and never reuses row IDs',()=>{const d=db();for(let i=1;i<=600;i+=200)save(d,Array.from({length:Math.min(200,601-i)},(_,j)=>fixture(i+j)));run(d,buildProductCleanup(now+3600001));assert.equal(d.prepare('SELECT count(*) n FROM price_products').get().n,100);save(d,fixture(999));assert.equal(stored(d,fixture(999).listingKey).row_id,601);d.close();});
test('a malformed later row aborts the entire upsert and FTS writes',()=>{const d=db(),s=buildProductWrite([payload(fixture(1)),payload(fixture(2))],now),json=JSON.parse(s.params[0]);json[1].title='x'.repeat(1001);assert.throws(()=>run(d,{sql:s.sql,params:[JSON.stringify(json)]}));assert.equal(d.prepare('SELECT count(*) n FROM price_products').get().n,0);assert.equal(page(d,{query:'coffee'}).observations.length,0);d.close();});
test('query plans use exact-item/category/rowid indexes and FTS rowid constraints',()=>{const d=db();save(d,fixture(1));const plan=q=>all(d,{...buildProductPage(q,now),sql:'EXPLAIN QUERY PLAN '+buildProductPage(q,now).sql}).map(r=>r.detail).join('\n');assert.match(plan({itemId:'1',retailer:'walmart'}),/price_products_item/);assert.match(plan({category:'home'}),/price_products_category/);assert.match(plan({}),/INTEGER PRIMARY KEY/);assert.match(plan({query:'coffee'}),/VIRTUAL TABLE INDEX/);d.close();});

test('actual local workerd D1 supports FTS triggers, source-time guards and batch rollback',{timeout:20000},async()=>{
 const {Miniflare}=createRequire(site+'/package.json')('miniflare');
 const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("local test")}}',compatibilityDate:'2026-05-22',d1Databases:['DB']});
 try {const d=await mf.getD1Database('DB');for(const sql of schema.split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean))await d.prepare(sql).run();
 const apply=o=>{const s=buildProductWrite([payload(o)],now);return d.prepare(s.sql).bind(...s.params);};
 await apply(fixture(1)).run();const q=buildProductPage({query:'coff'},now);assert.equal((await d.prepare(q.sql).bind(...q.params).all()).results[0].listing_key,fixture(1).listingKey);
 await assert.rejects(d.batch([apply(fixture(2)),d.prepare('INSERT INTO price_products(listing_key) VALUES(?)').bind(null)]));
 assert.equal((await d.prepare('SELECT count(*) n FROM price_products').first()).n,1);
 await apply({...fixture(1),product:{...fixture(1).product,price:1}}).run();assert.equal(finishProductPage((await d.prepare(q.sql).bind(...q.params).all()).results,{query:'coff'}).observations.length,0);
 const stale=fixture(3,{observedAt:iso(now-7200000),ingestedAt:iso(now-7199000),expiresAt:now-3600000});const s=buildProductWrite([payload(stale)],now-7198000);await d.prepare(s.sql).bind(...s.params).run();assert.equal((await d.prepare('SELECT count(*) n FROM price_products').first()).n,1);
 const banana=fixture(4);banana.product.title='Organic Fresh Banana Each';await apply(banana).run();
 const plural={query:'organic bananas',retailer:'walmart'},p=buildProductPage(plural,now);
 assert.equal(finishProductPage((await d.prepare(p.sql).bind(...p.params).all()).results,plural).observations[0].listingKey,banana.listingKey);
 }finally{await mf.dispose();}
});
