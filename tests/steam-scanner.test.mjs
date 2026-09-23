import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {webcrypto} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.SITE_DIR||fileURLToPath(new URL('../',import.meta.url));
const shared=await import(pathToFileURL(path.join(site,'tests/v25-ux-harness.mjs')).href);
const compile=(file,deps={},globals={})=>shared.compile(path.relative(shared.site,path.join(site,file)),deps,globals);
const steam=await import(pathToFileURL(path.join(site,'lib/steam-featured.ts')).href);
const core=await import(pathToFileURL(path.join(site,'lib/retailer-core.ts')).href);
const lanes=await import(pathToFileURL(path.join(site,'lib/scan-lanes.ts')).href);
const images=await import(pathToFileURL(path.join(site,'lib/public-images.ts')).href);
const directModules={};
for(const name of ['grocery-sources','skechers-promotions','walgreens-promotions','jcpenney-promotions','staples-promotions','officedepot-promotions','kohls-promotions','harborfreight-coupons','cvs-photo-promotions'])directModules['./'+name]=await import(pathToFileURL(path.join(site,'lib',name+'.ts')).href);
const NOW=Date.parse('2026-09-13T12:00:00Z');
const item=(patch={})=>({id:123,type:0,name:'Example game',discounted:true,currency:'USD',original_price:1999,final_price:999,discount_percent:50,...patch});
const envelope=(rows=[],extra={})=>({status:1,specials:{items:rows},top_sellers:{items:[]},new_releases:{items:[]},...extra});
const plain=value=>JSON.parse(JSON.stringify(value));
function harness(initial){
 let input=initial,now=NOW;const calls=[],writes=[],withdrawals=[],records=new Map(),locks=new Map();
 class FixedDate extends Date{static now(){return now;}}
 const unused=()=>{throw new Error('Unrelated provider was unexpectedly invoked');};
 const providers=compile('lib/providers.ts',{
  ...directModules,
  'cheerio':{load:unused},'./retailer-core':{...core,request:async url=>{calls.push(url);return Response.json(input);}},
  './coupons':{discoverPromotions:unused},'./retailers':{additionalProviders:()=>[]},'./retail-source-integrity.js':{collectNeweggPages:unused},
  './amazon-public':{amazonPublic:unused,parseAmazon:unused},'./cheapshark-progressive':{CHEAPSHARK:{intervalMs:300000},createCheapSharkCollector:()=>unused},
  './bestbuy-public':{bestbuyPublic:unused},'./public-collector':{externallyCollected:()=>false},'./gamerpower':{gamerpower:unused},'./steam-featured':steam,
  './ulta-progressive':{ULTA:{intervalMs:180000,ttlMs:1800000},createUltaCollector:()=>unused},
  './dealnews':{dealNewsProviders:()=>[]},
 });
 const steamProvider=providers.getProviders({}).find(provider=>provider.id==='steam');assert.equal(steamProvider.run,providers.steam);assert.equal(steamProvider.intervalMs,300000);assert.equal(steamProvider.configured,true);
 const storage={config:()=>({}),getRecord:async key=>records.get(key),putRecord:async(key,_type,value)=>records.set(key,plain(value)),claim:async(key,owner)=>{if(locks.has(key))return false;locks.set(key,owner);return true;},release:async(key,owner)=>{if(locks.get(key)===owner)locks.delete(key);},writeDeals:async(rows,ttl)=>writes.push({rows:plain(rows),ttl}),withdrawDeals:async ids=>withdrawals.push(Array.from(ids)),consumeLimit:unused,readWatchedDeals:unused,listRecords:async()=>[],readDeals:async()=>[],storageName:()=> 'audit',cleanup:unused};
 storage.readSourceSummaries=async()=>Array.from(records,([key,value])=>key.startsWith('source:')?{...value,id:value.id??key.slice(7)}:null).filter(Boolean).map(({scopeIds,cursor,...status})=>status);
 const scanner=compile('lib/scanner.ts',{'./harborfreight-coupons':directModules['./harborfreight-coupons'],'./scan-lanes':lanes,'./providers':{...providers,getProviders:config=>providers.getProviders(config).filter(provider=>provider.id==='steam')},'./storage':storage,'./public-collector':{collectorPublicStatus:value=>value},'./public-images':images},{Date:FixedDate,crypto:webcrypto});
 return{calls,writes,withdrawals,records,locks,provider:steamProvider,scan:()=>scanner.scan('fast'),setInput:value=>{input=value;},advance:ms=>{now+=ms;},old(){records.set('source:steam',{id:'steam',name:'Steam',state:'live',count:2,checkedAt:new Date(NOW-300000).toISOString(),lastSuccess:new Date(NOW-300000).toISOString(),nextCheck:0,failures:0,scopeIds:['steam-0-123','steam-0-999']});}};
}
test('actual provider registration and scanner accept expanded snapshot without changing cadence or cart scope',async()=>{
 const h=harness(envelope([],{new_releases:{items:[item(),item({id:456})]},top_sellers:{items:[item()]}}));h.old();const result=await h.scan();assert.equal(h.calls.length,1);assert.equal(result.sources[0].state,'live');assert.equal(h.writes.length,1);assert.equal(h.writes[0].ttl,900000);assert.deepEqual(h.writes[0].rows.map(row=>row.id),['steam-0-123','steam-0-456']);assert.deepEqual(h.withdrawals,[['steam-0-999']]);const status=h.records.get('source:steam');assert.equal(status.count,2);assert.deepEqual(status.scopeIds,['steam-0-123','steam-0-456']);assert.equal(status.nextCheck,NOW+300000);assert.equal(status.cursor,undefined);assert.match(status.message,/featured selection only/);assert.ok(h.writes[0].rows.every(row=>row.source==='steam'));assert.equal(h.locks.size,0);
 await h.scan();assert.equal(h.calls.length,1,'A page revisit or early scheduler run must not issue another source request');h.advance(300000);await h.scan();assert.equal(h.calls.length,2);
});
test('complete empty featured snapshot withdraws only prior known Steam scope',async()=>{
 const h=harness(envelope());h.old();h.records.set('source:walmart',{scopeIds:['walmart:keep']});await h.scan();assert.equal(h.records.get('source:steam').count,0);assert.deepEqual(h.withdrawals,[['steam-0-123','steam-0-999']]);assert.deepEqual(h.records.get('source:walmart').scopeIds,['walmart:keep']);assert.equal(h.writes[0].rows.length,0);
});
test('malformed or contradictory snapshots preserve saved scope and back off instead of withdrawing',async()=>{
 for(const input of [envelope([],{new_releases:null}),envelope([item()],{top_sellers:{items:[item({discounted:false,final_price:1999,discount_percent:0})]}})]){
  const h=harness(input);h.old();await h.scan();const status=h.records.get('source:steam');assert.equal(status.state,'error');assert.equal(status.count,2);assert.deepEqual(status.scopeIds,['steam-0-123','steam-0-999']);assert.equal(status.lastSuccess,new Date(NOW-300000).toISOString());assert.equal(status.nextCheck,NOW+600000);assert.equal(h.writes.length,0);assert.equal(h.withdrawals.length,0);assert.equal(h.locks.size,0);
 }
});
