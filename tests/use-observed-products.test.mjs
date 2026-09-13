import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {reactHarness,fakeClock,deferred} from './observed-products-harness.mjs';
const site=process.env.PRICE_DEALS_SITE||process.cwd(),require=createRequire(site+'/package.json'),ts=require('typescript');
const selection=await import(pathToFileURL(site+'/lib/product-selection.ts').href);
const file=process.env.OBSERVED_PRODUCTS_HOOK||new URL('../app/use-observed-products.ts',import.meta.url);
const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const epoch=Date.parse('2026-09-13T14:00:00.000Z');
const row=(n=1,patch={})=>({id:'wm1_'+n.toString(16).padStart(64,'0'),retailerId:'walmart',itemId:String(n),sellerId:'seller-A',sellerName:null,variantId:null,listingOfferId:'offer-A',title:'Fixture product '+n,productUrl:'https://www.walmart.com/ip/'+n,priceCents:1000,originalPriceCents:null,currency:'USD',condition:'unknown',availability:'unknown',checkedAt:new Date(epoch).toISOString(),validUntil:epoch+3600000,...patch});
const page=(rows=[row()],nextCursor=null)=>({ok:true,rows,nextCursor,asOf:epoch,source:{state:'live'}});
function harness(initial='fixture'){
  let query=initial,enabled=true;const h=reactHarness(),clock=fakeClock(),requests=[],events=new Map(),document={hidden:false,addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:(name,fn)=>{if(events.get(name)===fn)events.delete(name);}};
  class Clock extends Date{static now(){return epoch+clock.now;}}
  const exports={};vm.runInNewContext(code,{exports,require:key=>key==='react'?h.react:key==='../lib/product-selection'?selection:(()=>{throw Error(key);})(),Date:Clock,DOMException,Error,URLSearchParams,AbortController,console,...clock.globals,document,fetch:(url,options)=>{const request={url,options,...deferred()};requests.push(request);return request.promise;}});
  const render=()=>h.render(()=>exports.useObservedProducts(query,enabled));render();
  return{h,clock,document,requests,events,render,get view(){return h.view;},settle:()=>h.settle(),tick:ms=>clock.advance(ms,()=>h.settle()),setQuery(value){query=value;return render();},setEnabled(value){enabled=value;return render();},async reply(index,value=page(),status=200,headers={}){requests[index].resolve({status,ok:status>=200&&status<300,headers:{get:key=>headers[key]??null},json:()=>Promise.resolve(value)});await h.settle();},async jsonGate(index,status=200){const gate=deferred();requests[index].resolve({status,ok:status>=200&&status<300,headers:{get:()=>null},json:()=>gate.promise});await h.settle();return gate;},async visible(value){document.hidden=!value;events.get('visibilitychange')?.();await h.settle();},unmount:()=>h.unmount()};
}
test('Search debounces 200 ms and sends only the fixed passive product endpoint',async()=>{
  const h=harness(' coffee ');await h.tick(199);assert.equal(h.requests.length,0);await h.tick(1);assert.equal(h.requests.length,1);const url=new URL(h.requests[0].url,'https://example.test');assert.equal(url.pathname,'/api/products');assert.equal(url.searchParams.get('q'),'coffee');assert.equal(url.searchParams.get('retailer'),'walmart');assert.equal(url.searchParams.get('limit'),'12');assert.equal(h.requests[0].options.cache,'no-store');await h.reply(0);assert.equal(h.view.results.length,1);assert.equal(h.view.loading,false);h.unmount();
});
test('Changed query immediately hides prior rows and a late old body cannot overwrite its replacement',async()=>{
  const h=harness('A');await h.tick(200);await h.reply(0);assert.equal(h.view.results[0].itemId,'1');h.setQuery('B');assert.equal(h.view.results.length,0);await h.tick(200);const old=await h.jsonGate(1);h.setQuery('C');await h.tick(200);await h.reply(2,page([row(3)]));old.resolve(page([row(2)]));await h.settle();assert.equal(h.requests[1].options.signal.aborted,true);assert.equal(h.view.results[0].itemId,'3');assert.equal(h.view.error,'');h.unmount();
});
test('Invalid local query and disabled hook make no product request',async()=>{
  const h=harness('x'.repeat(2049));await h.tick(16000);assert.equal(h.requests.length,0);assert.match(h.view.error,/2048/);h.setQuery('valid');h.setEnabled(false);await h.tick(16000);assert.equal(h.requests.length,0);assert.equal(h.view.data,null);h.unmount();
});
test('An empty page can retain its cursor and load a nonempty following page',async()=>{
  const h=harness();await h.tick(200);await h.reply(0,page([],'cursor-A'));assert.equal(h.view.results.length,0);assert.equal(h.view.data.nextCursor,'cursor-A');h.view.loadMore();h.render();assert.equal(h.view.loadingMore,true);assert.match(h.requests[1].url,/cursor=cursor-A/);await h.reply(1,page([row(2)]));assert.equal(h.view.results[0].itemId,'2');h.unmount();
});
test('A multi-page poll replaces all loaded pages atomically rather than publishing a partial refresh',async()=>{
  const h=harness();await h.tick(200);await h.reply(0,page([row(1)],'A'));h.view.loadMore();await h.reply(1,page([row(2)]));assert.deepEqual(Array.from(h.view.results,r=>r.itemId),['1','2']);await h.tick(14800);await h.reply(2,page([row(3)],'B'));assert.deepEqual(Array.from(h.view.results,r=>r.itemId),['1','2']);assert.equal(h.view.pending,true);await h.reply(3,page([row(4)]));assert.deepEqual(Array.from(h.view.results,r=>r.itemId),['3','4']);assert.equal(h.view.pending,false);h.unmount();
});
test('A failed refresh of a later page preserves the complete old matching view',async()=>{
  const h=harness();await h.tick(200);await h.reply(0,page([row(1)],'A'));h.view.loadMore();await h.reply(1,page([row(2)]));h.view.refresh();await h.reply(2,page([row(3)],'B'));await h.reply(3,{ok:false},500);assert.deepEqual(Array.from(h.view.results,r=>r.itemId),['1','2']);assert.match(h.view.error,/temporarily unavailable/);h.unmount();
});
test('RESET_REQUIRED during load more performs one bounded full rebuild before committing',async()=>{
  const h=harness();await h.tick(200);await h.reply(0,page([row(1)],'old'));h.view.loadMore();await h.reply(1,{code:'RESET_REQUIRED'},409);assert.equal(new URL(h.requests[2].url,'https://example.test').searchParams.has('cursor'),false);await h.reply(2,page([row(3)],'new'));assert.equal(h.view.results[0].itemId,'1');await h.reply(3,page([row(4)]));assert.deepEqual(Array.from(h.view.results,r=>r.itemId),['3','4']);h.unmount();
});
test('Repeated reset errors stop after one reset and preserve the prior data',async()=>{
  const h=harness();await h.tick(200);await h.reply(0,page([row(1)],'old'));h.view.loadMore();await h.reply(1,{code:'RESET_REQUIRED'},409);await h.reply(2,{code:'RESET_REQUIRED'},409);assert.equal(h.requests.length,3);assert.match(h.view.error,/changed again/);assert.equal(h.view.results[0].itemId,'1');h.unmount();
});
test('The 12-second total deadline includes JSON and late body completion cannot publish',async()=>{
  const h=harness();await h.tick(200);await h.tick(8000);const body=await h.jsonGate(0);await h.tick(3999);assert.equal(h.view.loading,true);await h.tick(1);assert.equal(h.requests[0].options.signal.aborted,true);assert.match(h.view.error,/timed out/);body.resolve(page());await h.settle();assert.equal(h.view.results.length,0);h.view.refresh();await h.reply(1,page([row(2)]));assert.equal(h.view.results[0].itemId,'2');h.unmount();
});
test('The entire multi-page rebuild shares one deadline and keeps the prior view on timeout',async()=>{
  const h=harness();await h.tick(200);await h.reply(0,page([row(1)],'A'));h.view.loadMore();await h.reply(1,page([row(2)]));h.view.refresh();await h.tick(8000);await h.reply(2,page([row(3)],'B'));await h.tick(4000);assert.equal(h.requests[3].options.signal.aborted,true);assert.deepEqual(Array.from(h.view.results,r=>r.itemId),['1','2']);assert.match(h.view.error,/timed out/);h.unmount();
});
test('Hiding aborts pending work, suppresses hidden polls and refreshes on visibility',async()=>{
  const h=harness();await h.tick(200);const body=await h.jsonGate(0);await h.visible(false);assert.equal(h.requests[0].options.signal.aborted,true);await h.tick(30000);assert.equal(h.requests.length,1);body.resolve(page());await h.settle();assert.equal(h.view.results.length,0);await h.visible(true);assert.equal(h.requests.length,2);await h.reply(1);assert.equal(h.view.results.length,1);h.unmount();
});
test('Unmount clears all timers, aborts the request and ignores queued work without state updates',async()=>{
  const h=harness();await h.tick(200);const body=await h.jsonGate(0);h.unmount();body.resolve(page());await h.settle();assert.equal(h.requests[0].options.signal.aborted,true);assert.equal(h.h.writesAfterUnmount,0);assert.equal(h.clock.timers.size,0);assert.equal(h.events.size,0);
});
test('One short Retry-After is honored and transient failures stop after the second attempt',async()=>{
  const h=harness();await h.tick(200);await h.reply(0,{ok:false},503,{'Retry-After':'3'});await h.tick(2999);assert.equal(h.requests.length,1);await h.tick(1);assert.equal(h.requests.length,2);await h.reply(1,{ok:false},503,{'Retry-After':'3'});assert.match(h.view.error,/refreshing/);await h.tick(3000);assert.equal(h.requests.length,2);h.unmount();
});
test('A long cooldown survives query replacement and blocks polls and manual refresh before its deadline',async()=>{
  const h=harness();await h.tick(200);await h.reply(0,{ok:false},429,{'Retry-After':'30'});h.setQuery('other');await h.tick(200);h.view.refresh();await h.tick(29600);assert.equal(h.requests.length,1);assert.match(h.view.error,/wait/);await h.tick(200);assert.equal(h.requests.length,2);await h.reply(1);h.unmount();
});
test('HTTP-date Retry-After is preserved and late superseded error headers still establish cooldown',async()=>{
  const h=harness('A');await h.tick(200);h.setQuery('B');await h.reply(0,{ok:false},429,{'Retry-After':new Date(epoch+30000).toUTCString()});await h.tick(200);assert.equal(h.requests.length,1);h.view.refresh();assert.equal(h.requests.length,1);await h.tick(29600);h.view.refresh();assert.equal(h.requests.length,2);await h.reply(1);h.unmount();
});
test('Malformed current identity, malformed payload and 400 errors do not retry automatically',async()=>{
  for(const [value,status] of[[page([row(1,{productUrl:'https://www.walmart.com/ip/2'})]),200],[{ok:true,rows:'wrong'},200],[{ok:false},400]]){const h=harness();await h.tick(200);await h.reply(0,value,status);assert.equal(h.requests.length,1);assert.ok(h.view.error);assert.equal(h.view.results.length,0);h.unmount();}
});
test('Expired-in-transit and locally expiring rows disappear without losing later pagination',async()=>{
  const h=harness();await h.tick(200);await h.reply(0,page([row(1,{validUntil:epoch+100}),row(2,{validUntil:epoch+1000})],'A'));assert.deepEqual(Array.from(h.view.results,r=>r.itemId),['2']);await h.tick(800);assert.equal(h.view.results.length,0);assert.equal(h.view.data.nextCursor,'A');assert.equal(h.requests.length,1);h.unmount();
});
test('Repeated cursor or duplicate listing rejects the new page and retains existing results',async()=>{
  for(const next of[page([row(2)],'A'),page([row(1)],'B')]){const h=harness();await h.tick(200);await h.reply(0,page([row(1)],'A'));h.view.loadMore();await h.reply(1,next);assert.deepEqual(Array.from(h.view.results,r=>r.itemId),['1']);assert.ok(h.view.error);h.unmount();}
});
test('Five loaded pages is the explicit cap and no sixth request is started',async()=>{
  const h=harness();await h.tick(200);await h.reply(0,page([row(1)],'cursor-1'));for(let i=2;i<=5;i++){h.view.loadMore();await h.reply(i-1,page([row(i)],'cursor-'+i));}assert.equal(h.view.results.length,5);assert.equal(h.view.capped,true);assert.equal(h.view.data.nextCursor,null);h.view.loadMore();assert.equal(h.requests.length,5);h.unmount();
});
test('Manual refresh before the initial debounce cancels that redundant pending request',async()=>{
  const h=harness();h.view.refresh();assert.equal(h.requests.length,1);await h.reply(0);await h.tick(200);assert.equal(h.requests.length,1);h.unmount();
});
test('A long pasted product URL is accepted within the 2048-character input bound',async()=>{
  const query='https://www.walmart.com/ip/'+'long-slug-'.repeat(30)+'/123';const h=harness(query);await h.tick(200);assert.equal(new URL(h.requests[0].url,'https://example.test').searchParams.get('q'),query);await h.reply(0,page([row(123)]));assert.equal(h.view.results[0].itemId,'123');h.unmount();
});
test('Becoming visible before debounce runs only one request',async()=>{
  const h=harness();await h.visible(false);await h.tick(100);await h.visible(true);assert.equal(h.requests.length,1);await h.reply(0);await h.tick(100);assert.equal(h.requests.length,1);h.unmount();
});
