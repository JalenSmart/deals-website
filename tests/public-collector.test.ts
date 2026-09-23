import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {parseBestBuyPublic,BEST_BUY_CLEARANCE,validBestBuyPublicCursor} from "../lib/bestbuy-public";
import {publicCollectorPayload,validatePublicBatch,externallyCollected,publicFailureDelay,collectorPublicStatus,type PublicLease} from "../lib/public-collector";
import {getProviders} from "../lib/providers";
import {DB_NOW_SQL} from "../lib/public-collector-atomic.mjs";
import {publicImages} from "../lib/public-images";
const cursor=JSON.stringify({kind:"public-v1",next:BEST_BUY_CLEARANCE+"&cp=2",turn:1});
test("product photo display supports all sources, individual sources, and opt-out",()=>{const f=fixture(),d={...f.batch.deals[0],imageFallbacks:["https://example.test/image"]};const result=publicImages(d,new Set());assert.equal(result.image,"");assert.deepEqual(result.imageFallbacks,[]);assert.equal(result.title,d.title);assert.equal(result.price,d.price);assert.equal(publicImages(d,new Set(["bestbuy"])),d);assert.equal(publicImages(d,new Set(["*"])),d);assert.equal(publicImages({...d,source:"future-provider"},new Set(["*"])).image,d.image);});
function fixture(){const now=Date.now(),lease:PublicLease={source:"bestbuy",lease:randomUUID(),claimedAt:now-1000,mode:"public-v1"};const deals=parseBestBuyPublic(readFileSync(new URL("./fixtures/bestbuy-clearance.html",import.meta.url),"utf8")).deals;return{now:Date.now(),lease,batch:{deals,snapshot:false as const,cursor}};}
test("public collector accepts real priced fixture and owns derived timestamps/savings",()=>{const f=fixture();const payload=publicCollectorPayload.parse({action:"publish",source:"bestbuy",lease:f.lease.lease,batch:f.batch});assert.equal(payload.action,"publish");if(payload.action!=="publish")return;const value=validatePublicBatch(payload.batch,f.lease,f.now);assert(value.deals.length>0);assert.equal(value.deals[0].discount,Math.round((1-value.deals[0].price/value.deals[0].originalPrice!)*100));assert.equal(value.deals[0].firstSeen,value.deals[0].lastChecked);});
test("collector requires explicit assignment; keyed Best Buy stays hosted",()=>{
  assert(!externallyCollected("bestbuy",{}));
  const settings={EXTERNAL_COLLECTOR_SOURCES:" bestbuy "};assert(externallyCollected("bestbuy",settings));assert(!externallyCollected("bestbuy",{...settings,BESTBUY_API_KEY:"key"}));assert(!externallyCollected("amazon",settings));
  assert(getProviders(settings).find(p=>p.id==="bestbuy")?.external);assert(!getProviders({...settings,BESTBUY_API_KEY:"key"}).find(p=>p.id==="bestbuy")?.external);
});
test("collector rejects wrong sources, mutations, unbounded arrays, and snapshot withdrawals",()=>{const f=fixture(),payload={action:"publish",source:"bestbuy",lease:f.lease.lease,batch:f.batch};assert(publicCollectorPayload.safeParse(payload).success);for(const patch of [{source:"walmart"},{lease:"bad"},{admin:true},{batch:{...f.batch,snapshot:true}},{batch:{...f.batch,withdraw:["bestbuy-123"]}},{batch:{...f.batch,deals:Array(501).fill(f.batch.deals[0])}}])assert(!publicCollectorPayload.safeParse({...payload,...patch}).success);});
test("every observation must be fresh and internally consistent; one bad row rejects all",()=>{
  for(const change of [{lastChecked:new Date(0).toISOString()},{lastChecked:new Date(Date.now()+100000).toISOString()},{id:"bestbuy-9999999"},{originalPrice:1},{image:"https://evil.test/image.png"},{url:"https://www.bestbuy.com.evil.test/sku/1"}]){const f=fixture();assert.throws(()=>validatePublicBatch({...f.batch,deals:[...f.batch.deals,{...f.batch.deals[0],...change}]} as any,f.lease,f.now));}
  const f=fixture();assert.throws(()=>validatePublicBatch({...f.batch,deals:[f.batch.deals[0],f.batch.deals[0]]} as any,f.lease,f.now));
});
test("cursor validation forbids offsite, injected queries and non-public cursor formats",()=>{assert(validBestBuyPublicCursor(cursor));for(const value of ['{"mark":"*"}',JSON.stringify({kind:"public-v1",next:"https://evil.test/",turn:1}),JSON.stringify({kind:"public-v1",next:BEST_BUY_CLEARANCE+"&cp=2&cp=3",turn:1}),JSON.stringify({kind:"public-v1",next:null,turn:-1})])assert.equal(validBestBuyPublicCursor(value),null);});
test("retry signals retain shared cooldown and stale collectors do not claim Live",()=>{assert.equal(publicFailureDelay(1,60000,5000000,429),5000000);assert.equal(publicFailureDelay(1,60000,0,403),1800000);const now=Date.now(),status={id:"bestbuy",name:"Best Buy",state:"live" as const,count:2,checkedAt:new Date(now-600000).toISOString(),message:"ok",nextCheck:now-500000};assert.equal(collectorPublicStatus(status,true,now).state,"pending");assert.equal(collectorPublicStatus(status,false,now).state,"live");});
test("guarded D1 claim initialization cannot overwrite a replacement owner's private lease",()=>{
  const source=readFileSync(new URL("../lib/storage.ts",import.meta.url),"utf8");
  const start=source.indexOf('export async function beginPublicCollector('),end=source.indexOf('export async function completePublicCollector(',start);
  assert.ok(start>=0&&end>start,'Expected the public collector claim function');
  const match=source.slice(start,end).match(/prepare\(`(INSERT INTO price_records\(key,kind,value,updated_at,expires_at\)[^`]*?)`\)\.bind\(publicLeaseKey/);
  assert.ok(match,'Expected one guarded public lease insert');
  const sql=match[1].replaceAll("${DB_NOW_SQL}",DB_NOW_SQL);
  const db=new DatabaseSync(":memory:");try{db.exec(readFileSync(new URL("../drizzle/0000_brown_bedlam.sql",import.meta.url),"utf8"));const now=Date.now();db.prepare("INSERT INTO price_locks VALUES(?,?,?)").run("scanner:bestbuy","new",now+60000);const init=(owner:string)=>db.prepare(sql).run("collector:public:bestbuy:lease",JSON.stringify({lease:owner}),now+120000,"scanner:bestbuy",owner,now+120000);assert.equal(init("new").changes,1);assert.equal(init("old").changes,0);const record=db.prepare("SELECT value,expires_at FROM price_records").get()!;assert.equal(JSON.parse(String(record.value)).lease,"new");assert.equal(record.expires_at,now+60000);db.prepare("UPDATE price_locks SET until=?").run(now-1000);assert.equal(init("new").changes,0);}finally{db.close();}
});
