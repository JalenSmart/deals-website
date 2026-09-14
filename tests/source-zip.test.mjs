import {runFeedModule} from './feed-module-harness.mjs';
import {feedTiming} from './feed-timing-harness.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {createHash,webcrypto} from 'node:crypto';
import vm from 'node:vm';

const site=process.env.ZIP_TEST_SITE||fileURLToPath(new URL('../',import.meta.url));
const moduleAt=path=>import(pathToFileURL(site+'/'+path));
const feedModule=await moduleAt('lib/feed-query.ts');
const couponModule=await moduleAt('lib/coupons.ts');
const catalogModule=await moduleAt('lib/catalog.ts');
const codecModule=await moduleAt('lib/feed-codec.ts');
const filters=await moduleAt('lib/explorer-filters.ts');
const coordinator=await moduleAt('lib/feed-coordinator.ts');
const httpModule=await moduleAt('lib/http.ts');
const ts=createRequire(site+'/package.json')('typescript');
const engine=feedModule.createFeedEngine({categoryIds:catalogModule.categoryIds,bestCouponPlan:couponModule.bestCouponPlan});
const now=Date.parse('2026-09-13T15:00:00Z'),iso=n=>new Date(n).toISOString();
function deal(id,extra={}){
  return {id,source:'walmart',retailerId:'walmart',retailer:'Walmart',title:'Cotton shirt '+id,category:'clothing',price:10,originalPrice:20,currency:'USD',discount:50,image:'',url:'https://www.walmart.com/ip/12345',condition:'new',availability:'unknown',firstSeen:iso(now-2000),lastChecked:iso(now-1000),availableAt:null,endsAt:null,coupon:null,note:null,reference:'Store reference',validUntil:now+60000,...extra};
}
function prepare(deals){
  return engine.prepareCatalog({deals,sources:[],updatedAt:iso(now),scanning:false},{revision:'zip-revision',asOf:now,storageExpiresAt:new Map(deals.map(d=>[d.id,d.validUntil]))});
}
function snapshot(deals,query={}){return engine.createQuerySnapshot(prepare(deals),query,{id:'zip-snapshot'});}
function page(s,options={}){const p=engine.page(s,{now,limit:24,...options});assert.equal(p.ok,true);return p;}
const ids=rows=>rows.map(r=>r.id);
const base=[
  deal('zero-a',{sourceLocation:{postalCode:'00601',storeId:'store-a'},priceContext:'source-location'}),
  deal('zero-b',{sourceLocation:{postalCode:'00601'},category:'kids',price:12}),
  deal('new-york',{sourceLocation:{postalCode:'10001'}}),
  deal('missing',{note:'Offer near ZIP 00601',title:'Shirt 00601',sourceLocation:{city:'00601'}}),
  deal('zip-plus-four',{sourceLocation:{postalCode:'00601-1234'}}),
  deal('numeric-zip',{sourceLocation:{postalCode:601}}),
];

test('source ZIP is optional and leading zeroes remain exact strings',()=>{
  assert.equal(engine.normalizeQuery().sourceZip,null);
  assert.equal(engine.normalizeQuery({sourceZip:null}).sourceZip,null);
  assert.equal(engine.normalizeQuery({sourceZip:'00601'}).sourceZip,'00601');
  assert.equal(engine.queryFromParams(new URLSearchParams('sourceZip=00601')).query.sourceZip,'00601');
});

test('the HTTP query parser rejects invalid or repeated ZIP parameters',()=>{
  for(const text of ['sourceZip=','sourceZip=601','sourceZip=000001','sourceZip=00601-1234','sourceZip=%2000601','sourceZip=00601%20','sourceZip=0060a','sourceZip=%2B00601','sourceZip=%EF%BC%90%EF%BC%90%EF%BC%96%EF%BC%90%EF%BC%91','sourceZip=%00','sourceZip=00601&sourceZip=00601','sourceZip=00601&sourceZip=10001'])assert.throws(()=>engine.queryFromParams(new URLSearchParams(text)),text);
  for(const sourceZip of [601,10001,false,[],{},'', '00601\n'])assert.throws(()=>engine.normalizeQuery({sourceZip}),String(sourceZip));
});

test('exact supplied source ZIP matches only captured location metadata',()=>{
  assert.deepEqual(ids(page(snapshot(base,{sourceZip:'00601'})).results),['zero-a','zero-b']);
  assert.deepEqual(ids(page(snapshot(base,{sourceZip:'10001'})).results),['new-york']);
  assert.deepEqual(ids(page(snapshot(base,{sourceZip:'99999'})).results),[]);
  assert.equal(page(snapshot(base)).totalMatching,base.length);
});

test('source ZIP intersects text, category, retailer, condition, price and discount filters',()=>{
  const input=[...base,deal('other-merchant',{source:'rei',retailerId:'rei',retailer:'REI',sourceLocation:{postalCode:'00601'}}),deal('used',{condition:'used',sourceLocation:{postalCode:'00601'}}),deal('high-price',{price:18,discount:10,sourceLocation:{postalCode:'00601'}})];
  const query={sourceZip:'00601',query:'shirt',category:'clothing',retailer:'walmart',condition:'new',maxPrice:10,minDiscount:40};
  assert.deepEqual(ids(page(snapshot(input,query)).results),['zero-a']);
  assert.deepEqual(ids(page(snapshot(input,{...query,query:'not present'})).results),[]);
});

test('conditional coupon price filters still intersect the source ZIP',()=>{
  const promo={id:'one',code:null,label:'Conditional discount',type:'amount',value:3,requirements:['Eligibility required.'],stackWith:[]};
  const local=deal('local-coupon',{sourceLocation:{postalCode:'00601'},promotions:[promo]});
  const foreign=deal('foreign-coupon',{sourceLocation:{postalCode:'10001'},promotions:[promo]});
  const result=page(snapshot([local,foreign],{sourceZip:'00601',maxPrice:8}));
  assert.deepEqual(ids(result.results),['local-coupon']);assert.equal(result.results[0].price,10);assert.equal(result.results[0].filterPrice,7);assert.equal(result.results[0].coupon.requiresEligibility,true);
  assert.equal(page(snapshot([local,foreign],{sourceZip:'00601',maxPrice:8,includeCoupons:false})).totalMatching,0);
});

test('highlights and every page contain only ZIP-matching surviving offers',()=>{
  const local=Array.from({length:61},(_,i)=>deal('local-'+i,{price:i+1,originalPrice:100,sourceLocation:{postalCode:'00601'}}));
  const foreign=Array.from({length:30},(_,i)=>deal('foreign-'+i,{price:.01,originalPrice:999,sourceLocation:{postalCode:'10001'}}));
  const s=snapshot([...foreign,...local],{sourceZip:'00601',sort:'price'}),seen=[];
  let cursor=null;
  do{const p=page(s,{cursor});assert.ok(p.highlights.every(r=>r.id.startsWith('local-')));seen.push(...ids(p.results));cursor=p.nextCursor;}while(cursor);
  assert.deepEqual(seen,ids(local));assert.equal(new Set(seen).size,61);
});

test('ZIP filtering never narrows global ZIP/category/retailer counts',()=>{
  const global=page(snapshot(base)),local=page(snapshot(base,{sourceZip:'00601',category:'clothing'}));
  assert.equal(local.totalMatching,1);assert.equal(local.summary.totalCurrent,base.length);
  assert.deepEqual(local.summary.localZipCounts,[{postalCode:'00601',count:2},{postalCode:'10001',count:1}]);
  assert.deepEqual(local.summary,global.summary);
});

test('source ZIP does not revive already expired, out-of-stock or expired-storage rows',()=>{
  const input=[base[0],deal('ended',{sourceLocation:{postalCode:'00601'},endsAt:iso(now)}),deal('out',{sourceLocation:{postalCode:'00601'},availability:'out-of-stock'}),deal('ttl',{sourceLocation:{postalCode:'00601'},validUntil:now-1})];
  const p=page(snapshot(input,{sourceZip:'00601'}));assert.deepEqual(ids(p.results),['zero-a']);assert.deepEqual(p.summary.localZipCounts,[{postalCode:'00601',count:1}]);
});

test('expiry during continuation skips vanished matching rows without duplicates',()=>{
  const input=Array.from({length:70},(_,i)=>deal('row-'+i,{price:i+1,originalPrice:100,sourceLocation:{postalCode:i%2?'10001':'00601'},endsAt:i===48?iso(now+1000):null}));
  const s=snapshot(input,{sourceZip:'00601',sort:'price'}),first=page(s),next=page(s,{cursor:first.nextCursor,now:now+1000});
  assert.deepEqual(ids([...first.results,...next.results]),ids(input.filter((_,i)=>i%2===0&&i!==48)));
  assert.equal(next.totalMatching,34);assert.equal(next.summary.totalCurrent,69);assert.deepEqual(next.summary.localZipCounts,[{postalCode:'00601',count:34},{postalCode:'10001',count:35}]);
  assert.ok(next.highlights.every(r=>r.id!=='row-48'));
});

test('persisted shared preparation retains the ZIP index and supports independent queries',async()=>{
  const prepared=prepare(base),restored=await codecModule.decodeSnapshot(await codecModule.encodeSnapshot(prepared));
  for(const sourceZip of [null,'00601','10001']){
    const query={sourceZip};
    assert.deepEqual(page(engine.createQuerySnapshot(restored,query,{id:'restored'})),page(engine.createQuerySnapshot(prepared,query,{id:'restored'})));
  }
  assert.equal(Object.hasOwn(restored,'query'),false);assert.equal(restored.rows.length,base.length);
});

test('older prepared rows with missing postalCode match only the unfiltered feed',()=>{
  const prepared=JSON.parse(JSON.stringify(prepare(base)));for(const row of prepared.rows)delete row.postalCode;
  assert.equal(page(engine.createQuerySnapshot(prepared,{sourceZip:'00601'},{id:'old'})).totalMatching,0);
  assert.equal(page(engine.createQuerySnapshot(prepared,{},{id:'old'})).totalMatching,base.length);
});

test('Explorer ZIP restores and shares leading zeroes and resets independently',()=>{
  assert.equal(filters.defaultExplorerFilters.sourceZip,'');
  const f={...filters.defaultExplorerFilters,sourceZip:'00601',retailer:'walmart',query:'shirt'};
  const shared=new URL(filters.filterShareUrl('https://site.example/?deal=private&token=secret#old',f));
  assert.equal(shared.searchParams.get('sourceZip'),'00601');assert.deepEqual(filters.readExplorerFilters(shared.search),f);assert.equal(shared.searchParams.has('token'),false);assert.equal(shared.hash,'');
  const reset=filters.writeExplorerFilters(new URL('https://site.example/?sourceZip=00601&deal=selected&via=friend#results'),filters.defaultExplorerFilters);
  assert.equal(reset.searchParams.has('sourceZip'),false);assert.equal(reset.searchParams.get('deal'),'selected');assert.equal(reset.searchParams.get('via'),'friend');assert.equal(reset.hash,'#results');
});

test('invalid/repeated Explorer ZIP falls back without erasing other valid filters',()=>{
  for(const zip of ['sourceZip=601','sourceZip=00601-1234','sourceZip=%2000601','sourceZip=00601%0A','sourceZip=00601&sourceZip=00601']){
    const f=filters.readExplorerFilters(zip+'&retailer=walmart&sort=price');assert.equal(f.sourceZip,'');assert.equal(f.retailer,'walmart');assert.equal(f.sort,'price');
  }
});

test('browser wire query and request identity distinguish the source ZIP',()=>{
  const a=engine.normalizeQuery({sourceZip:'00601'}),b=engine.normalizeQuery({sourceZip:'10001'}),none=engine.normalizeQuery();
  assert.equal(coordinator.feedQueryParams(a).get('sourceZip'),'00601');assert.equal(coordinator.feedQueryParams(none).has('sourceZip'),false);
  assert.notEqual(coordinator.feedQueryKey(a),coordinator.feedQueryKey(b));assert.notEqual(coordinator.feedQueryKey(a),coordinator.feedQueryKey(none));
  assert.deepEqual(engine.queryFromParams(coordinator.feedQueryParams(a)).query,a);
});

async function mockedRoute(input=base){
  const records=new Map(),locks=new Map();let builds=0;
  const digest=async value=>createHash('sha256').update(value).digest('hex');
  class FixedDate extends Date {static now(){return now;}}
  const evaluate=async(path,imports)=>{
    const source=await readFile(site+'/'+path,'utf8');
    const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
    const exported={};
    runFeedModule(code,{exports:exported,require:key=>{if(key==='./feed-timing'||key==='../../../lib/feed-timing')return feedTiming;if(key==='cloudflare:workers')return {waitUntil:()=>{}};assert.ok(key in imports,'unexpected import '+key);return imports[key];},crypto:webcrypto,Date:FixedDate,Map,Set,URL,URLSearchParams,Request,Response,TypeError,Error,Promise,Number,Object,Array,JSON,Math,setTimeout,clearTimeout,btoa,atob});
    return exported;
  };
  const actualFeed=await evaluate('lib/feed.ts',{
    './scanner':{revision:async()=> 'zip-current',catalog:async()=>{builds++;return {deals:input,sources:[],updatedAt:iso(now),scanning:false};}},
    './storage':{claim:async(key,owner)=>{if(locks.has(key))return false;locks.set(key,owner);return true;},release:async(key,owner)=>{if(locks.get(key)===owner)locks.delete(key);},getRecord:async key=>records.get(key)||null,putRecord:async(key,_kind,value)=>{records.set(key,value);}},
    './security':{digest},'./coupons':couponModule,'./stores':{retailerDirectory:[],nearbyBrands:[]},'./catalog':catalogModule,'./feed-query':feedModule,'./feed-codec':codecModule,
  });
  const actualRoute=await evaluate('app/api/feed/route.ts',{'../../../lib/feed':actualFeed,'../../../lib/security':{digest},'../../../lib/http':httpModule});
  return {get:async params=>{const r=await actualRoute.GET(new Request('https://site.example/api/feed?'+params));return {status:r.status,body:await r.json()};},builds:()=>builds,records};
}

test('actual HTTP route rejects malformed/repeated source ZIP before reading the catalog',async()=>{
  const app=await mockedRoute();
  for(const query of ['sourceZip=601','sourceZip=','sourceZip=00601&sourceZip=10001'])assert.equal((await app.get(query)).status,400,query);
  assert.equal(app.builds(),0);
});

test('actual feed binds a continuation to its source ZIP while reusing one shared preparation',async()=>{
  const app=await mockedRoute(),first=await app.get('sourceZip=00601&limit=1');assert.equal(first.status,200);assert.ok(first.body.nextCursor);
  const cursor=encodeURIComponent(first.body.nextCursor);
  const changed=await app.get('sourceZip=10001&limit=1&cursor='+cursor);assert.equal(changed.status,409);assert.equal(changed.body.reason,'snapshot-changed');
  const removed=await app.get('limit=1&cursor='+cursor);assert.equal(removed.status,409);
  const second=await app.get('sourceZip=00601&limit=1&cursor='+cursor);assert.equal(second.status,200);assert.notEqual(second.body.results[0].id,first.body.results[0].id);
  const other=await app.get('sourceZip=10001&limit=1');assert.equal(other.status,200);assert.deepEqual(ids(other.body.results),['new-york']);assert.equal(app.builds(),1);
  assert.deepEqual(other.body.summary.localZipCounts,first.body.summary.localZipCounts);
});

test('switching browser ZIP clears former pages immediately and discards delayed responses',async()=>{
  const pending=[];const c=new coordinator.FeedCoordinator({now:()=>now,fetch:(url)=>new Promise(resolve=>pending.push({url,resolve})),timeoutMs:2000});
  const prepared=prepare(base),response=zip=>new Response(JSON.stringify(page(engine.createQuerySnapshot(prepared,{sourceZip:zip},{id:'response-'+zip}))));
  const a=c.setQuery(engine.normalizeQuery({sourceZip:'00601'})),b=c.setQuery(engine.normalizeQuery({sourceZip:'10001'}));
  assert.deepEqual(c.getState().results,[]);assert.equal(pending.length,2);assert.equal(new URL(pending[1].url,'https://site.example').searchParams.get('sourceZip'),'10001');
  pending[1].resolve(response('10001'));await b;assert.deepEqual(ids(c.getState().results),['new-york']);
  pending[0].resolve(response('00601'));await a;assert.deepEqual(ids(c.getState().results),['new-york']);c.cancel();
});

async function explorerHarness(start){
  const source=await readFile(site+'/app/use-explorer-filters.ts','utf8');
  const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const slots=[],effects=[],listeners=new Map(),writes=[],stateChanges=[];let at=0;
  const location={href:start,get search(){return new URL(this.href).search;}};
  const react={useState(initial){const slot=at++;if(!Object.hasOwn(slots,slot))slots[slot]=initial;return [slots[slot],value=>{slots[slot]=typeof value==='function'?value(slots[slot]):value;stateChanges.push(slots[slot]);}];},useEffect(effect,deps){const slot=at++,prior=slots[slot];if(!prior||deps.some((value,i)=>value!==prior.deps[i]))effects.push(()=>{prior?.cleanup?.();slots[slot]={deps:[...deps],cleanup:effect()};});}};
  const exported={};runFeedModule(code,{exports:exported,require:key=>key==='react'?react:filters,location,URL,history:{state:{framework:'retained'},replaceState(state,_title,url){writes.push({state,url:String(url)});location.href=String(url);}},window:{addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:(name,fn)=>{if(listeners.get(name)===fn)listeners.delete(name);}}});
  return {render(){at=0;const view=exported.useExplorerFilters();while(effects.length)effects.shift()();return view;},stateChanges,writes,location,navigate(url){location.href=url;listeners.get('popstate')?.();}};
}

test('browse source ZIP resets other filters in one state update and preserves separate deal selection',async()=>{
  const h=await explorerHarness('https://site.example/?sourceZip=10001&q=monitor&category=electronics&retailer=amazon&condition=used&sort=price&maxPrice=5&minDiscount=40&includeCoupons=false&deal=selected');
  h.render();const view=h.render(),before=h.stateChanges.length;view.browseSourceZip('00601');
  assert.equal(h.stateChanges.length,before+1);const updated=h.render();assert.deepEqual(JSON.parse(JSON.stringify(updated.filters)),{...filters.defaultExplorerFilters,sourceZip:'00601'});
  const url=new URL(h.location.href);assert.equal(url.searchParams.get('sourceZip'),'00601');assert.equal(url.searchParams.get('deal'),'selected');assert.equal(url.searchParams.has('retailer'),false);assert.equal(url.searchParams.has('maxPrice'),false);
  for(const value of ['601','00601-1234','00601\n'])updated.browseSourceZip(value);
  assert.equal(h.stateChanges.length,before+1);
});

test('ZIP link hydration and browser navigation preserve or remove the saved filter correctly',async()=>{
  const h=await explorerHarness('https://site.example/?sourceZip=00601&sort=price');assert.equal(h.render().ready,false);assert.equal(h.writes.length,0);
  assert.equal(h.render().filters.sourceZip,'00601');
  h.navigate('https://site.example/?sourceZip=10001');assert.equal(h.render().filters.sourceZip,'10001');
  h.navigate('https://site.example/');assert.deepEqual(h.render().filters,filters.defaultExplorerFilters);
});
