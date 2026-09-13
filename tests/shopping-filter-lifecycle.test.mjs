import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL,fileURLToPath} from 'node:url';
const site=process.env.SITE_DIR||fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(path.join(site,'package.json')),ts=require('typescript');
const load=p=>import(pathToFileURL(path.join(site,p)));
const explorer=await load('lib/explorer-filters.ts'),shopping=await load('lib/shopping-filters.ts'),facet=await load('lib/shopping-facets.ts');
const {createFeedEngine}=await load('lib/feed-query.ts'),{feedQueryParams,feedQueryKey,readFeedState}=await load('lib/feed-coordinator.ts');
const {reactHarness,jsxRuntime,textOf}=await load('tests/v25-ux-harness.mjs');
const engine=createFeedEngine({categoryIds:['clothing','kids','toys','shoes','home'],bestCouponPlan:()=>null});
const base=engine.normalizeQuery({}),picks={productType:['shirts'],ageRange:['2-4y'],clothingSize:['xs','m'],audience:['kids']};
function module(relative,deps,extra={}){
  const exports={},code=ts.transpileModule(fs.readFileSync(path.join(site,relative),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  new Function('exports','require',...Object.keys(extra),code)(exports,key=>{if(key==='react/jsx-runtime')return jsxRuntime;if(Object.hasOwn(deps,key))return deps[key];throw Error(`Unstubbed ${key}`);},...Object.values(extra));return exports;
}
function hook(start){
  const h=reactHarness(),listeners=new Map(),writes=[],location={href:start,get search(){return new URL(this.href).search;}};
  const history={state:{keep:true},replaceState(state,_,url){writes.push({state,url:String(url)});location.href=String(url);}};
  const m=module('app/use-explorer-filters.ts',{'react':h.react,'../lib/explorer-filters':explorer},{location,history,window:{addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:(k,v)=>{if(listeners.get(k)===v)listeners.delete(k);}}});
  return {h,writes,location,render:()=>h.render(()=>m.useExplorerFilters()),navigate(url){location.href=url;listeners.get('popstate')?.();}};
}
test('All four facet groups roundtrip through editor URL and server query',()=>{
  const selected={...explorer.defaultExplorerFilters,...picks};
  const url=explorer.writeExplorerFilters(new URL('https://example.test/?deal=a&other=b#keep'),selected);
  const read=explorer.readExplorerFilters(url.search);
  for(const key of shopping.shoppingFilterKeys)assert.deepEqual(read[key],picks[key]);
  assert.equal(url.searchParams.get('deal'),'a');assert.equal(url.hash,'#keep');
  const query=engine.queryFromParams(feedQueryParams({...base,...picks})).query;
  for(const key of shopping.shoppingFilterKeys)assert.deepEqual(query[key],picks[key]);
});
test('Every facet affects canonical request identity while [] is absent',()=>{
  for(const key of shopping.shoppingFilterKeys){assert.notEqual(feedQueryKey(base),feedQueryKey({...base,[key]:picks[key]}));assert.equal(feedQueryKey(base),feedQueryKey({...base,[key]:[]}));}
  assert.equal(feedQueryKey({...base,clothingSize:['m','xs']}),feedQueryKey({...base,clothingSize:['xs','m']}));
});
test('Malformed and repeated wire groups fail rather than returning broad rows',()=>{
  for(const q of ['clothingSize=wrong','ageRange=','audience=men&audience=women','productType=shirts,'])assert.throws(()=>engine.queryFromParams(new URLSearchParams(q)));
});
test('Initial hydration preserves applicable source choices and selected deal',()=>{
  const start='https://example.test/?deal=a&category=kids&productType=shirts&ageRange=2-4y&audience=kids';
  const h=hook(start),view=h.render();assert.equal(view.ready,true);assert.equal(h.location.href,start);assert.deepEqual(view.filters.ageRange,['2-4y']);
});
test('Popstate restores facet values and root clears absent values',()=>{
  const h=hook('https://example.test/?category=clothing&clothingSize=m');h.render();
  h.navigate('https://example.test/?category=kids&ageRange=2-4y');let v=h.render();assert.deepEqual(v.filters.ageRange,['2-4y']);assert.equal(v.filters.clothingSize,undefined);
  h.navigate('https://example.test/');v=h.render();assert.equal(shopping.hasShoppingFilters(v.filters),false);
});
test('Same-turn category and facets are retained after intentional reset',()=>{
  const h=hook('https://example.test/?category=clothing&clothingSize=m&deal=a');let v=h.render();
  v.setFilter('category','kids');v.setFilter('productType',['shirts']);v.setFilter('ageRange',['2-4y']);v=h.render();
  assert.equal(v.filters.clothingSize,undefined);assert.deepEqual(v.filters.productType,['shirts']);assert.deepEqual(v.filters.ageRange,['2-4y']);assert.equal(new URL(h.location.href).searchParams.get('deal'),'a');
  v.setFilter('category','kids');assert.deepEqual(h.render().filters.ageRange,['2-4y']);
});
test('Directory and full reset clear all facets while retailer dropdown preserves them',()=>{
  const h=hook('https://example.test/?category=clothing&clothingSize=m');let v=h.render();v.setFilter('retailer','amazon');v=h.render();assert.deepEqual(v.filters.clothingSize,['m']);
  v.browseRetailer('walmart');v=h.render();assert.equal(shopping.hasShoppingFilters(v.filters),false);
  v.setFilter('ageRange',['2-4y']);v=h.render();v.browseSourceZip('12345');v=h.render();assert.equal(shopping.hasShoppingFilters(v.filters),false);
  v.setFilter('clothingSize',['s']);v=h.render();v.reset();assert.equal(shopping.hasShoppingFilters(h.render().filters),false);
});
test('Synchronous requested-query fence hides stale facet rows',()=>{
  const state={query:base,queryKey:feedQueryKey(base),data:{totalMatching:24},results:[{id:'old'}],pending:false,loading:false};
  const next=readFeedState(state,{...base,ageRange:['2-4y']});assert.deepEqual(next.results,[]);assert.equal(next.loading,true);assert.equal(next.data,null);
});
test('Detail reports actual mentioned age, not an expanded bucket',()=>{
  const m=module('app/shopping-filter-panel.tsx',{'lucide-react':{ChevronDown:'svg'},'../lib/shopping-facets':facet,'../lib/shopping-filters':shopping});
  const text=textOf(m.ProductShoppingDetails({deal:{category:'toys',title:'Building Blocks Toy for Ages 4-12 years'}}));
  assert.ok(!text.includes('2–4 years'),text);
});
