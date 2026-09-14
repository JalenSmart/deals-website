import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
const site=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(`${site}/package.json`),ts=require('typescript');
function compile(source,stubs={}){
  const exports={};vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,
    {exports,require:key=>{assert.ok(Object.hasOwn(stubs,key),key);return stubs[key];},Date,Error,TypeError,RangeError,Promise,Map,Set,URL,URLSearchParams,AbortController,Response,Request,TextDecoder,setTimeout,clearTimeout,console});return exports;
}
const shoppingFacets=await import('../lib/shopping-facets.ts'),shoppingFilters=await import('../lib/shopping-filters.ts');
const {FeedCoordinator,readFeedState}=compile(readFileSync(`${site}/lib/feed-coordinator.ts`,'utf8'),{'./feed-query':await import('../lib/feed-query.ts'),'./shopping-filters':shoppingFilters});
const {projectDealToolResults}=compile(readFileSync(new URL('../lib/deal-tool-results.ts',import.meta.url),'utf8'));
const START=Date.parse('2026-09-13T08:00:00Z');
const query={query:'TURBRO',category:'all',retailer:'all',condition:'all',maxPrice:null,minDiscount:0,sort:'best',includeCoupons:true};
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const row=(id)=>({id,title:'TURBRO '+id,source:'walmart',retailer:'Walmart',retailerId:'walmart',category:'appliances',price:89.99,currency:'USD',originalPrice:149.99,discount:40,
  condition:'unknown',availability:'unknown',image:'',firstSeen:new Date(START-10000).toISOString(),lastChecked:new Date(START).toISOString(),endsAt:null,validUntil:START+60000,
  coupon:null,couponText:null,filterPrice:89.99,filterDiscount:40,filterOriginalPrice:149.99,filterSavings:60});
function page(id='snapshot-a',ids=['one','two'],offset=0,nextCursor=null){return {ok:true,snapshot:{id,revision:id,asOf:START,expiresAt:START+120000,hasNewerRevision:false},totalMatching:ids.length,summary:{totalCurrent:200,categories:[],retailers:[],localZipCounts:[],sources:[],updatedAt:new Date(START).toISOString(),scanning:true},highlights:[],results:ids.map(row),offset,nextCursor,personalized:false};}
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const plain=value=>JSON.parse(JSON.stringify(value));
function setup(steps){const calls=[];const feed=new FeedCoordinator({now:()=>START,timeoutMs:1000,fetch:async(url,init)=>{calls.push({url,init});const next=steps.shift();assert.notEqual(next,undefined,'Unexpected request');return await next;}});return {feed,calls};}
const read=(feed,requested=query)=>projectDealToolResults(readFeedState(feed.getState(),requested),{now:START});

test('matching TURBRO rows remain present while a background refresh is pending',async()=>{
  const update=deferred(),{feed}=setup([response(page()),update.promise]);await feed.setQuery(query);const work=feed.refresh();
  const out=read(feed);assert.equal(out.pending,true);assert.equal(out.loading,false);assert.equal(out.refreshing,true);assert.equal(out.count,2);assert.deepEqual(plain(out.deals.map(d=>d.id)),['one','two']);
  update.resolve(response(page('snapshot-b',['new-one','new-two'])));await work;
  assert.equal(read(feed).pending,false);assert.deepEqual(plain(read(feed).deals.map(d=>d.id)),['new-one','new-two']);
});

test('new requested query hides old-query rows before the debounced setQuery effect runs',async()=>{
  const {feed}=setup([response(page())]);await feed.setQuery(query);
  const next={...query,query:'different-product'},out=read(feed,next);
  assert.equal(out.filters.query,'different-product');assert.equal(out.pending,true);assert.equal(out.loading,true);assert.equal(out.refreshing,false);assert.equal(out.count,null);assert.equal(out.deals.length,0);
});

test('initial matching load is distinct from zero results, then becomes readable without render-captured state',async()=>{
  const pending=deferred(),{feed}=setup([pending.promise]);const work=feed.setQuery(query);
  const before=read(feed);assert.equal(before.pending,true);assert.equal(before.loading,true);assert.equal(before.count,null);assert.equal(before.deals.length,0);
  pending.resolve(response(page()));await work;
  const after=read(feed);assert.equal(after.pending,false);assert.equal(after.loading,false);assert.equal(after.count,2);assert.equal(after.deals.length,2);
});

test('failed matching refresh retains current rows together with the actual error',async()=>{
  const {feed}=setup([response(page()),response({error:'unavailable'},503)]);await feed.setQuery(query);await feed.refresh();
  const out=read(feed);assert.equal(out.pending,false);assert.equal(out.loading,false);assert.equal(out.count,2);assert.equal(out.deals.length,2);assert.match(out.error,/503/);
});

test('initial failure is not claimed as a successfully empty search',async()=>{
  const {feed}=setup([response({error:'unavailable'},503)]);await feed.setQuery(query);
  const out=read(feed);assert.equal(out.pending,false);assert.equal(out.loading,false);assert.equal(out.count,null);assert.equal(out.deals.length,0);assert.match(out.error,/503/);
});

test('loading more preserves the matching first page and exposes its separate loading flag',async()=>{
  const pending=deferred(),{feed}=setup([response(page('a',['one','two'],0,'next')),pending.promise]);await feed.setQuery(query);const work=feed.loadMore();
  const out=read(feed);assert.equal(out.pending,true);assert.equal(out.loading,false);assert.equal(out.refreshing,false);assert.equal(out.loadingMore,true);assert.equal(out.deals.length,2);
  pending.resolve(response({...page('a',['three'],24),totalMatching:3}));await work;assert.equal(read(feed).loadingMore,false);assert.equal(read(feed).deals.length,3);
});

test('expiry is applied at tool execution time and tool output is bounded to24 rows',async()=>{
  const {feed}=setup([response(page('a',Array.from({length:24},(_,i)=>'item-'+i),0,'next')),response({...page('a',['item-24','item-25'],24),totalMatching:26})]);await feed.setQuery(query);await feed.loadMore();
  assert.equal(read(feed).deals.length,24);assert.equal(read(feed).count,26);
  const expired=projectDealToolResults(feed.getState(),{now:START+60000});assert.equal(expired.deals.length,0);
});

test('output retains complete canonical filters and copies only bounded public product fields',async()=>{
  const all={...query,condition:'used',includeCoupons:false,maxPrice:0,retailer:'amazon',sort:'ending-soon'};
  const {feed}=setup([response(page())]);await feed.setQuery(all);const out=read(feed,all);
  assert.deepEqual(plain(out.filters),all);out.filters.query='changed-output';assert.equal(feed.getState().query.query,'TURBRO');
  assert.deepEqual(Object.keys(out.deals[0]).sort(),['currency','firstSeen','id','lastChecked','price','retailer','title']);
});

test('disabled startup hides any prior data and is explicitly loading',async()=>{
  const {feed}=setup([response(page())]);await feed.setQuery(query);const out=projectDealToolResults(feed.getState(),{enabled:false,now:START});
  assert.equal(out.pending,true);assert.equal(out.loading,true);assert.equal(out.count,null);assert.equal(out.deals.length,0);
});

test('grocery tool results preserve per-pound and member-only price conditions',async()=>{
  const body=page('groceries',['pork','coffee']);
  body.results=[
    {...body.results[0],title:'Smithfield pork spareribs',retailer:'Lidl',price:1.99,priceUnit:'per lb',priceContext:'source-location'},
    {...body.results[1],title:'Coffee',retailer:'Lidl',price:4.99,priceUnit:'12 oz package',membershipRequired:true,priceContext:'source-location'},
  ];
  const {feed}=setup([response(body)]);await feed.setQuery(query);
  const [pork,coffee]=read(feed).deals;
  assert.equal(pork.price,1.99);assert.equal(pork.priceUnit,'per lb');assert.equal(pork.priceContext,'source-location');assert.equal('membershipRequired' in pork,false);
  assert.equal(coffee.priceUnit,'12 oz package');assert.equal(coffee.membershipRequired,true);assert.equal(coffee.priceContext,'source-location');
});

test('tool consumers retain game, loot and playtest distinctions with eligibility caveats',async()=>{
  const body=page('giveaways',['game','loot','playtest']);body.results=body.results.map((row,i)=>({...row,source:'gamerpower',price:0,giveawayType:['game','loot','playtest'][i]}));
  const {feed}=setup([response(body)]);await feed.setQuery(query);
  assert.deepEqual(plain(read(feed).deals.map(row=>({type:row.giveawayType,eligibility:row.requiresEligibilityCheck}))),[{type:'game',eligibility:true},{type:'loot',eligibility:true},{type:'playtest',eligibility:true}]);
});

test('registered hook tools use the latest actions ref rather than permanently capturing mount state',()=>{
  const registrations=[],refs=[],effects=[];let index=0,first=true,flushes=0;
  const hooks={useRef:initial=>{const i=index++;if(!refs[i])refs[i]={current:initial};return refs[i];},useEffect:effect=>{if(first)effects.push(effect);}};
  const source=readFileSync(`${site}/app/use-deal-tools.ts`,'utf8');
  const exports={};
  const stubs={react:hooks,'react-dom':{flushSync:callback=>{flushes++;callback();}},zod:require('zod'),'../lib/catalog':{filterCategoryIds:['all','electronics']},'../lib/shopping-facets':shoppingFacets,'../lib/shopping-filters':shoppingFilters};
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{exports,require:key=>stubs[key],AbortController,Promise,document:{modelContext:{registerTool:(tool,options)=>registrations.push({tool,options})}}});
  let current={value:'mounted'},applied;
  function render(){index=0;const captured=current;exports.useDealTools(filters=>{applied=filters;current={value:'new-query'};render();},()=>captured);if(first){first=false;effects.forEach(effect=>effect());}}
  render();const lookup=name=>registrations.find(r=>r.tool.name===name).tool;
  assert.equal(lookup('read_deal_results').execute({}).value,'mounted');current={value:'updated-after-network'};render();assert.equal(lookup('read_deal_results').execute({}).value,'updated-after-network');
  assert.equal(lookup('filter_deals').execute({query:'TURBRO'}).value,'new-query');assert.equal(applied.query,'TURBRO');assert.equal(flushes,1);assert.equal(registrations.length,2);
  assert.deepEqual(plain(lookup('filter_deals').inputSchema.properties.priceContext.enum),['all','online-advertised','warehouse-advertised','source-location','unspecified']);
  lookup('filter_deals').execute({priceContext:'warehouse-advertised'});assert.equal(applied.priceContext,'warehouse-advertised');assert.throws(()=>lookup('filter_deals').execute({priceContext:'local-stock'}));
});
