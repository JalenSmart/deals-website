import test from 'node:test';
import assert from 'node:assert/strict';
import {FeedCoordinator,feedQueryKey,readFeedState,feedRetryAt,type FeedPage} from '../lib/feed-coordinator';
import type {FeedQuery,ListingRow} from '../lib/feed-query';

const query:FeedQuery={query:'',category:'all',retailer:'all',condition:'all',maxPrice:null,minDiscount:0,sort:'best',includeCoupons:true,sourceZip:null};
function page(id:string,ids:string[],offset=0,nextCursor:string|null=null,extra:Partial<FeedPage>={}):FeedPage {
  return {ok:true,snapshot:{id,revision:`revision-${id}`,asOf:1000,expiresAt:100000,hasNewerRevision:false},totalMatching:8,
    summary:{totalCurrent:50,categories:[{id:'all',count:50}],retailers:[{id:'amazon',name:'Amazon',count:50}],localZipCounts:[{postalCode:'10001',count:4}],sources:[],updatedAt:'2026-09-13T00:00:00Z',scanning:true},
    highlights:[],results:ids.map(id=>({id,title:id,price:10,validUntil:100000} as ListingRow)),offset,nextCursor,personalized:false,...extra};
}
const response=(body:unknown,etag?:string,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json',...(etag?{etag}:{})}});
const reset=()=>response({ok:false,code:'RESET_REQUIRED',reason:'snapshot-expired',resetCursor:null},undefined,409);
function deferred<T>(){let resolve!:(value:T)=>void;let reject!:(error:unknown)=>void;const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
function setup(steps:Array<Response|Promise<Response>|(()=>Response|Promise<Response>)>,options:ConstructorParameters<typeof FeedCoordinator>[0]={}){
  const calls:Array<{url:string;init:RequestInit}>=[];
  const feed=new FeedCoordinator({now:()=>2000,timeoutMs:1000,...options,fetch:async(url,init)=>{calls.push({url,init});const step=steps.shift();if(!step)throw new Error('Unexpected request');return typeof step==='function'?step():step;}});
  return {feed,calls};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('bootstrap uses complete canonical filters and preserves zero ceiling',async()=>{
  const {feed,calls}=setup([response(page('a',['a']))]);
  await feed.setQuery({...query,query:'Sony & OLED',maxPrice:0,includeCoupons:false,condition:'used'});
  const url=new URL(calls[0].url,'https://example.test');
  assert.equal(url.pathname,'/api/feed');assert.equal(url.searchParams.get('q'),'Sony & OLED');assert.equal(url.searchParams.get('maxPrice'),'0');assert.equal(url.searchParams.get('includeCoupons'),'false');assert.equal(url.searchParams.get('limit'),'24');
  assert.equal(feed.getState().loadedPages,1);assert.equal(feed.getState().pending,false);assert.equal(feed.getState().data?.summary.totalCurrent,50);
});

test('filter changes abort old work; ignored-abort late success cannot overwrite newer data',async()=>{
  const old=deferred<Response>(),{feed,calls}=setup([old.promise,response(page('b',['b']))]);
  const first=feed.setQuery(query);await feed.setQuery({...query,query:'b'});
  assert.equal(calls[0].init.signal?.aborted,true);old.resolve(response(page('a',['a'])));await first;
  assert.deepEqual(feed.getState().results.map(d=>d.id),['b']);assert.equal(feed.getState().query?.query,'b');
});

test('changing only price context cancels old pages and cannot show a late previous-context response',async()=>{
  const old=deferred<Response>(),next=deferred<Response>(),{feed,calls}=setup([old.promise,next.promise]);
  const first=feed.setQuery({...query,priceContext:'source-location'}),second=feed.setQuery({...query,priceContext:'online-advertised'});
  assert.equal(calls[0].init.signal?.aborted,true);assert.equal(feed.getState().results.length,0);
  assert.equal(new URL(calls[1].url,'https://example.test').searchParams.get('priceContext'),'online-advertised');
  old.resolve(response(page('local',['local-item'],0,'old-cursor')));await first;assert.equal(feed.getState().results.length,0);
  next.resolve(response(page('online',['online-item'])));await second;assert.deepEqual(feed.getState().results.map(d=>d.id),['online-item']);assert.equal(feed.getState().loadedPages,1);
});

test('old finally cannot clear the newer query pending state',async()=>{
  const old=deferred<Response>(),next=deferred<Response>(),{feed}=setup([old.promise,next.promise]);
  const a=feed.setQuery(query),b=feed.setQuery({...query,retailer:'nike'});
  old.resolve(response(page('a',['a'])));await a;assert.equal(feed.getState().pending,true);
  next.resolve(response(page('b',['b'])));await b;assert.equal(feed.getState().pending,false);
});

test('synchronous tool projection hides old rows before the filter effect runs',async()=>{
  const {feed}=setup([response(page('a',['a']))]);await feed.setQuery(query);
  const view=readFeedState(feed.getState(),{...query,includeCoupons:false});
  assert.equal(view.pending,true);assert.equal(view.data,null);assert.deepEqual(view.results,[]);assert.equal(view.query?.includeCoupons,false);
});

test('304 preserves the exact data object and sends an ETag only for matching query',async()=>{
  const {feed,calls}=setup([response(page('a',['a']), '"a"'),new Response(null,{status:304}),response(page('b',['b']))]);
  await feed.setQuery(query);const data=feed.getState().data;await feed.refresh();
  assert.equal(feed.getState().data,data);assert.equal((calls[1].init.headers as Record<string,string>)['If-None-Match'],'"a"');
  await feed.setQuery({...query,category:'gaming'});assert.equal((calls[2].init.headers as Record<string,string>)['If-None-Match'],undefined);
});

test('load-more keeps filter params and follows server cursor/offset despite expired positions',async()=>{
  const {feed,calls}=setup([response(page('a',['a'],0,'cursor-a')),response(page('a',['b'],27,null))]);
  await feed.setQuery({...query,minDiscount:50});await feed.loadMore();
  assert.deepEqual(feed.getState().results.map(d=>d.id),['a','b']);assert.equal(feed.getState().loadedPages,2);
  const params=new URL(calls[1].url,'https://example.test').searchParams;assert.equal(params.get('cursor'),'cursor-a');assert.equal(params.get('minDiscount'),'50');
});

test('poll and repeated load-more coalesce while one load operation owns the chain',async()=>{
  const next=deferred<Response>(),{feed,calls}=setup([response(page('a',['a'],0,'next')),next.promise]);
  await feed.setQuery(query);const more=feed.loadMore();assert.equal(feed.refresh(),more);assert.equal(feed.loadMore(),more);assert.equal(calls.length,2);
  next.resolve(response(page('a',['b'],24,null)));await more;assert.equal(feed.getState().loadedPages,2);
});

test('a load-more click during refresh is queued once and consumes the new snapshot cursor',async()=>{
  const update=deferred<Response>(),{feed,calls}=setup([response(page('a',['a'],0,'old-next')),update.promise,response(page('b',['b2'],24,null))]);
  await feed.setQuery(query);const poll=feed.refresh(),more=feed.loadMore();
  assert.notEqual(more,poll);assert.equal(feed.loadMore(),more);assert.equal(feed.getState().loadingMore,true);
  update.resolve(response(page('b',['b1'],0,'new-next')));await more;
  assert.equal(calls.length,3);assert.equal(new URL(calls[2].url,'https://example.test').searchParams.get('cursor'),'new-next');
  assert.deepEqual(feed.getState().results.map(d=>d.id),['b1','b2']);assert.equal(feed.getState().loadedPages,2);
});

test('changing filters cancels a queued load-more intent belonging to the old query',async()=>{
  const update=deferred<Response>(),{feed,calls}=setup([response(page('a',['a'],0,'old-next')),update.promise,response(page('c',['c'],0,'c-next'))]);
  await feed.setQuery(query);void feed.refresh();const more=feed.loadMore();
  await feed.setQuery({...query,query:'new'});update.resolve(response(page('b',['b'],0,'b-next')));await more;
  assert.equal(calls.length,3);assert.deepEqual(feed.getState().results.map(d=>d.id),['c']);assert.equal(feed.getState().loadedPages,1);
});

test('refresh rebuilds all previously loaded pages in a buffer and swaps atomically',async()=>{
  const last=deferred<Response>(),{feed}=setup([response(page('a',['a1'],0,'a2')),response(page('a',['a2'],24)),response(page('b',['b1'],0,'b2')),last.promise]);
  await feed.setQuery(query);await feed.loadMore();const prior=feed.getState().data;
  const refresh=feed.refresh();await tick();assert.equal(feed.getState().data,prior);assert.deepEqual(feed.getState().results.map(d=>d.id),['a1','a2']);
  last.resolve(response(page('b',['b2'],24)));await refresh;assert.deepEqual(feed.getState().results.map(d=>d.id),['b1','b2']);assert.equal(feed.getState().loadedPages,2);
});

test('failed later rebuild page retains prior complete snapshot and provides retry',async()=>{
  let now=2000;const {feed}=setup([response(page('a',['a1'],0,'a2')),response(page('a',['a2'],24)),response(page('b',['b1'],0,'b2')),response({error:'down'},undefined,503),response(page('c',['c1'],0,'c2')),response(page('c',['c2'],24))],{now:()=>now});
  await feed.setQuery(query);await feed.loadMore();const prior=feed.getState().data;await feed.refresh();
  assert.equal(feed.getState().data,prior);assert.match(feed.getState().error!,/503/);now+=3000;await feed.refresh();assert.deepEqual(feed.getState().results.map(d=>d.id),['c1','c2']);assert.equal(feed.getState().error,null);
});

test('RESET_REQUIRED during load-more rebuilds the desired page count from a new snapshot',async()=>{
  const {feed,calls}=setup([response(page('a',['a1'],0,'a2')),response(page('a',['a2'],24,'a3')),reset(),response(page('b',['b1'],0,'b2')),response(page('b',['b2'],24,'b3')),response(page('b',['b3'],48))]);
  await feed.setQuery(query);await feed.loadMore();await feed.loadMore();assert.deepEqual(feed.getState().results.map(d=>d.id),['b1','b2','b3']);assert.equal(feed.getState().loadedPages,3);
  assert.equal(new URL(calls[3].url,'https://example.test').searchParams.has('cursor'),false);assert.equal(calls.length,6);
});

test('second reset is bounded and does not erase matching data',async()=>{
  const {feed,calls}=setup([response(page('a',['a'],0,'a2')),reset(),response(page('b',['b'],0,'b2')),reset()]);
  await feed.setQuery(query);await feed.loadMore();assert.equal(calls.length,4);assert.deepEqual(feed.getState().results.map(d=>d.id),['a']);assert.match(feed.getState().error!,/changed again/);
});

test('wrong-snapshot continuation is discarded and restarted instead of mixed',async()=>{
  const {feed}=setup([response(page('a',['a'],0,'next')),response(page('wrong',['wrong'],24)),response(page('b',['b1'],0,'b2')),response(page('b',['b2'],24))]);
  await feed.setQuery(query);await feed.loadMore();assert.deepEqual(feed.getState().results.map(d=>d.id),['b1','b2']);
});

test('duplicate IDs across pages are deduplicated without inflating displayed totals',async()=>{
  const {feed}=setup([response(page('a',['one','two'],0,'next')),response(page('a',['two','three'],24))]);
  await feed.setQuery(query);await feed.loadMore();assert.deepEqual(feed.getState().results.map(d=>d.id),['one','two','three']);assert.equal(feed.getState().data?.totalMatching,8);
});

test('refresh stops at end of shorter new snapshot without unnecessary extra requests',async()=>{
  const {feed,calls}=setup([response(page('a',['a'],0,'next')),response(page('a',['b'],24)),response(page('new',['only']))]);
  await feed.setQuery(query);await feed.loadMore();await feed.refresh();assert.equal(calls.length,3);assert.equal(feed.getState().loadedPages,1);assert.equal(feed.getState().desiredPages,1);
});

test('initial failures can be retried by the poll refresh path',async()=>{
  let now=2000;const {feed}=setup([response({error:'down'},undefined,503),response(page('a',['a']))],{now:()=>now});
  await feed.setQuery(query);assert.equal(feed.getState().data,null);assert.equal(feed.getState().loading,false);now+=3000;await feed.refresh();assert.equal(feed.getState().results[0].id,'a');assert.equal(feed.getState().error,null);
});

test('Retry-After seconds and HTTP dates are honored; malformed busy responses retain a fallback delay',()=>{
  const now=Date.parse('2026-09-14T10:00:00Z'),at=(status:number,value?:string)=>feedRetryAt({status,headers:new Headers(value===undefined?{}:{'Retry-After':value})},now);
  assert.equal(at(503,'30'),now+30000);assert.equal(at(429,'Mon, 14 Sep 2026 10:02:00 GMT'),now+120000);
  assert.equal(at(503,'0'),now+200);assert.equal(at(503,'9999999999999999999999'),Number.MAX_SAFE_INTEGER);
  for(const value of [undefined,'','-1','1.5','tomorrow'])assert.equal(at(503,value),now+3000);
  assert.equal(at(200,'30'),null);assert.equal(at(400,'30'),null);
});

test('polls, manual retry, load-more and filter changes respect the same received endpoint cooldown',async()=>{
  let now=2000;
  const busy=new Response('busy',{status:503,headers:{'Retry-After':'10'}});
  const {feed,calls}=setup([response(page('a',['a'],0,'next')),busy,response(page('b',['b']))],{now:()=>now});
  await feed.setQuery(query);const previous=feed.getState().data;await feed.refresh();
  for(let i=0;i<3;i++){await feed.refresh();await feed.loadMore();}assert.equal(calls.length,2);assert.equal(feed.getState().data,previous);
  await feed.setQuery({...query,query:'b'});assert.equal(calls.length,2);assert.equal(feed.getState().pending,false);assert.equal(feed.getState().data,null);assert.match(feed.getState().error!,/503/);
  now=11999;await feed.refresh();assert.equal(calls.length,2);
  now=12000;await feed.refresh();assert.equal(calls.length,3);assert.equal(new URL(calls[2].url,'https://example.test').searchParams.get('q'),'b');assert.deepEqual(feed.getState().results.map(row=>row.id),['b']);
});

test('late canceled-query cooldown cannot overwrite new results or be bypassed by cancel/restart',async()=>{
  let now=2000;const late=deferred<Response>(),{feed,calls}=setup([late.promise,response(page('b',['b'])),response(page('c',['c']))],{now:()=>now});
  const old=feed.setQuery(query);await feed.setQuery({...query,query:'b'});
  late.resolve(new Response(null,{status:429,headers:{'Retry-After':'60'}}));await old;
  assert.deepEqual(feed.getState().results.map(row=>row.id),['b']);assert.equal(feed.getState().error,null);
  feed.cancel();await feed.refresh();assert.equal(calls.length,2);assert.match(feed.getState().error!,/429/);
  now=62000;await feed.refresh();assert.equal(calls.length,3);
});

test('a shorter late cooldown never shortens a longer received wait',async()=>{
  let now=2000;const late=deferred<Response>(),{feed,calls}=setup([late.promise,new Response(null,{status:503,headers:{'Retry-After':'60'}}),response(page('b',['b']))],{now:()=>now});
  const old=feed.setQuery(query);await feed.setQuery({...query,query:'b'});now=3000;
  late.resolve(new Response(null,{status:503,headers:{'Retry-After':'1'}}));await old;
  now=61999;await feed.refresh();assert.equal(calls.length,2);now=62000;await feed.refresh();assert.equal(calls.length,3);
});

test('busy response body cleanup cannot stall the feed or replace its known HTTP status',async()=>{
  for(const cancel of [()=>Promise.reject(new Error('cleanup failed')),()=>new Promise<void>(()=>{})]){
    const body=new ReadableStream({cancel}),{feed,calls}=setup([new Response(body,{status:503,headers:{'Retry-After':'30'}})],{timeoutMs:10});
    await feed.setQuery(query);assert.equal(feed.getState().pending,false);assert.match(feed.getState().error!,/HTTP 503/);assert.doesNotMatch(feed.getState().error!,/cleanup|timed out/);
    await feed.refresh();assert.equal(calls.length,1);
  }
});

test('late cooldown stops a continuation without publishing a partial replacement snapshot',async()=>{
  let now=2000;const late=deferred<Response>(),firstPage=deferred<Response>();
  const {feed,calls}=setup([late.promise,firstPage.promise,response(page('b',['b']))],{now:()=>now});
  const old=feed.setQuery(query);const next=feed.setQuery({...query,query:'b'});
  late.resolve(new Response(null,{status:503,headers:{'Retry-After':'10'}}));await old;
  firstPage.resolve(response(page('b',['b'],0,'next')));await next;
  await feed.loadMore();assert.equal(calls.length,2);assert.deepEqual(feed.getState().results.map(row=>row.id),['b']);
  assert.equal(feed.getState().pending,false);feed.cancel();assert.equal(feed.getState().loadingMore,false);
});

test('timeout settles busy state even when injected transport ignores abort',async()=>{
  const {feed}=setup([response(page('a',['a'])),new Promise<Response>(()=>{})],{timeoutMs:15});
  await feed.setQuery(query);const prior=feed.getState().data;await feed.refresh();assert.equal(feed.getState().data,prior);assert.equal(feed.getState().pending,false);assert.match(feed.getState().error!,/timed out/);
});

test('oversized response body is bounded',async()=>{
  const {feed}=setup([response(page('a',['a']))],{maxResponseBytes:20});await feed.setQuery(query);assert.match(feed.getState().error!,/too large/);assert.equal(feed.getState().data,null);
});

test('generic 409 is not treated as a reset loop',async()=>{
  const {feed,calls}=setup([response({error:'conflict'},undefined,409)]);await feed.setQuery(query);assert.equal(calls.length,1);assert.match(feed.getState().error!,/409/);
});

test('unexpected 304 without matching cached body retries unconditionally once',async()=>{
  const {feed,calls}=setup([new Response(null,{status:304}),response(page('a',['a']))]);await feed.setQuery(query);assert.equal(calls.length,2);assert.equal(feed.getState().results[0].id,'a');
});

test('expired cached snapshot never sends its stale ETag',async()=>{
  let now=2000;const {feed,calls}=setup([response(page('a',['a']),'"old"'),response(page('b',['b']))],{now:()=>now});await feed.setQuery(query);now=100001;await feed.refresh();assert.equal((calls[1].init.headers as Record<string,string>)['If-None-Match'],undefined);
});

test('cancel followed by same query restarts an aborted initial request',async()=>{
  const pending=deferred<Response>(),{feed}=setup([pending.promise,response(page('a',['fresh']))]);const first=feed.setQuery(query);feed.cancel();await feed.setQuery(query);pending.resolve(response(page('a',['obsolete'])));await first;assert.equal(feed.getState().results[0].id,'fresh');
});

test('all query inputs affect ownership key; includeCoupons cannot reuse a cursor',()=>{
  for(const patch of [{query:'x'},{category:'gaming'},{retailer:'nike'},{condition:'used'},{maxPrice:0},{minDiscount:50},{sort:'price'},{includeCoupons:false}])assert.notEqual(feedQueryKey({...query,...patch} as FeedQuery),feedQueryKey(query));
});

test('no next cursor means no load-more request',async()=>{
  const {feed,calls}=setup([response(page('a',['a']))]);await feed.setQuery(query);await feed.loadMore();assert.equal(calls.length,1);
});

test('non-advancing cursor is an error and preserves the previous page',async()=>{
  const {feed}=setup([response(page('a',['a'],0,'next')),response(page('a',['b'],24,'next'))]);await feed.setQuery(query);await feed.loadMore();assert.match(feed.getState().error!,/did not advance/);assert.deepEqual(feed.getState().results.map(d=>d.id),['a']);
});
