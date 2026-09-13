import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import * as filters from '../lib/explorer-filters.ts';
const require=createRequire(import.meta.url),ts=require('typescript');
const code=ts.transpileModule(fs.readFileSync(new URL('../app/use-explorer-filters.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function harness(start){
  const slots=[],effects=[],listeners=new Map(),writes=[];let cursor=0;
  const location={href:start,get search(){return new URL(this.href).search;}};
  const history={state:{preserved:'framework'},replaceState(state,_title,url){writes.push({state,url:String(url)});location.href=String(url);}};
  const react={useState(value){const at=cursor++;if(!Object.hasOwn(slots,at))slots[at]=value;return [slots[at],value=>slots[at]=typeof value==='function'?value(slots[at]):value];},useEffect(effect,deps){const at=cursor++,old=slots[at];if(!old||deps.some((v,i)=>v!==old.deps[i]))effects.push(()=>{old?.cleanup?.();slots[at]={deps:[...deps],cleanup:effect()};});}};
  const exports={};vm.runInNewContext(code,{exports,require:key=>key==='react'?react:filters,location,history,URL,window:{addEventListener:(event,callback)=>listeners.set(event,callback),removeEventListener:(event,callback)=>{if(listeners.get(event)===callback)listeners.delete(event);}}});
  function render(){cursor=0;const view=exports.useExplorerFilters();while(effects.length)effects.shift()();return view;}
  return {render,writes,location,navigate(url){location.href=url;listeners.get('popstate')?.();},unmount(){for(const slot of slots)slot?.cleanup?.();},listeners};
}
test('Hydration never overwrites the initial link with default filters',()=>{
  const start='https://example.test/?retailer=walmart&condition=used&maxPrice=0&minDiscount=25&includeCoupons=false&sort=price-desc';
  const h=harness(start);assert.equal(h.render().ready,false);assert.equal(h.writes.length,0);const view=h.render();assert.equal(view.ready,true);assert.equal(view.filters.retailer,'walmart');assert.equal(view.filters.maxPrice,'0');assert.equal(view.filters.includeCoupons,false);assert.equal(new URL(h.location.href).searchParams.get('condition'),'used');
});
test('Filter edits merge and preserve the framework history state and selected deal',()=>{
  const h=harness('https://example.test/?deal=a');h.render();const view=h.render();view.setFilter('retailer','amazon');view.setFilter('condition','open-box');view.setFilter('sort','newest');h.render();
  assert.equal(new URL(h.location.href).searchParams.get('deal'),'a');assert.equal(new URL(h.location.href).searchParams.get('retailer'),'amazon');assert.equal(new URL(h.location.href).searchParams.get('condition'),'open-box');assert.deepEqual(h.writes.at(-1).state,{preserved:'framework'});
});
test('Back and forward restore every filter and clear previous values absent in the destination',()=>{
  const h=harness('https://example.test/?retailer=walmart&sort=price');h.render();h.render();h.navigate('https://example.test/?q=OLED&category=electronics&condition=used&includeCoupons=false');let view=h.render();assert.equal(view.filters.retailer,'all');assert.equal(view.filters.sort,'best');assert.equal(view.filters.query,'OLED');assert.equal(view.filters.category,'electronics');assert.equal(view.filters.includeCoupons,false);
  h.navigate('https://example.test/');view=h.render();assert.deepEqual(view.filters,filters.defaultExplorerFilters);
});
test('Reset clears all filter URL state and unmount removes the navigation listener',()=>{
  const h=harness('https://example.test/?retailer=walmart&minDiscount=50&deal=a');h.render();h.render().reset();h.render();assert.equal(new URL(h.location.href).search,'?deal=a');h.unmount();assert.equal(h.listeners.size,0);
});

test('price context survives hydration, sharing and navigation, and resets with retailer/area browsing',()=>{
 const h=harness('https://example.test/?priceContext=source-location&sourceZip=01001');h.render();let view=h.render();assert.equal(view.filters.priceContext,'source-location');
 assert.equal(new URL(filters.filterShareUrl('https://example.test',view.filters)).searchParams.get('priceContext'),'source-location');
 view.setFilter('priceContext','warehouse-advertised');view=h.render();assert.equal(new URL(h.location.href).searchParams.get('priceContext'),'warehouse-advertised');
 h.navigate('https://example.test/?priceContext=online-advertised');view=h.render();assert.equal(view.filters.priceContext,'online-advertised');
 view.browseRetailer('amazon');view=h.render();assert.equal(view.filters.priceContext,'all');assert.equal(new URL(h.location.href).searchParams.has('priceContext'),false);
 view.setFilter('priceContext','unspecified');h.render().browseSourceZip('01001');assert.equal(h.render().filters.priceContext,'all');
 for(const query of ['priceContext=local','priceContext=source-location&priceContext=online-advertised'])assert.equal(filters.readExplorerFilters(query).priceContext,'all');h.unmount();
});
