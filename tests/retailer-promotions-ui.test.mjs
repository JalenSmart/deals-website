import test from 'node:test';
import assert from 'node:assert/strict';
import {load,read,transpile} from './plain-cart-harness.mjs';
import {reactHarness,fakeClock,jsxRuntime,deferred} from './observed-products-harness.mjs';
const promotions=load('lib/retailer-promotions.ts');
function setup(body){
 const h=reactHarness(),clock=fakeClock(),fetches=[];
 let query='',store='all';const listeners=new Map();
 const document={hidden:false,addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
 const env={...clock.globals,document,AbortSignal,fetch:(url,init)=>{const pending=deferred();fetches.push({url,init,pending});return pending.promise;}};
 const dependencies={react:h.react,'../lib/retailer-promotions':promotions},exports={};
 Function('require','exports',...Object.keys(env),transpile(read('app/use-retailer-promotions.ts')))(key=>dependencies[key],exports,...Object.values(env));
 h.render(()=>exports.useRetailerPromotions(query,store));
 return {h,clock,fetches,async initial(){await clock.advance(200,()=>h.settle());fetches[0].pending.resolve({ok:true,json:async()=>body});await h.settle();},filter(q,s='all'){query=q;store=s;h.render();}};
}
function renderLibrary(official){
 const h=reactHarness(),exports={};
 const dependencies={react:h.react,'react/jsx-runtime':jsxRuntime,'lucide-react':new Proxy({},{get:(_,name)=>name}),
  './use-coupon-feed':{useCouponFeed:()=>({data:{rows:[],retailers:[{id:'walmart',name:'Walmart',count:0}],total:0,page:1,totalPages:1},loading:false,error:'',retry(){}})},
  './use-retailer-promotions':{useRetailerPromotions:()=>official},'../lib/retailer-promotions':promotions};
 Object.assign(dependencies,{'./use-official-discoveries':{useOfficialDiscoveries:()=>({data:null,error:'',loading:false,retry(){}})},'./official-coupon-shelf':{default:'OfficialCouponShelf'}});
 Function('require','exports',transpile(read('app/coupon-library.tsx')))(key=>{assert(key in dependencies,key);return dependencies[key];},exports);
 try{return h.render(()=>exports.default({now:Date.now()}));}finally{h.unmount();}
}

test('promotion hook rejects null store metadata before rendering the shared shelf',async()=>{
 const s=setup({rows:[],stores:[null],total:0});await s.initial();
 assert.equal(s.h.view.data,null,'malformed store metadata was accepted by the response boundary');
 assert.match(s.h.view.error,/promotion|store|check/i);s.h.unmount();
});
test('promotion hook rejects a store missing its display name',async()=>{
 const s=setup({rows:[],stores:[{id:'skechers',count:1}],total:0});await s.initial();
 assert.equal(s.h.view.data,null,'a store without name reaches localeCompare');s.h.unmount();
});
test('malformed promotion store metadata must not crash the whole CouponLibrary',async()=>{
 const s=setup({rows:[],stores:[null],total:0});await s.initial();
 assert.doesNotThrow(()=>renderLibrary(s.h.view));s.h.unmount();
});
test('old promotion response cannot replace results after changing the filter',async()=>{
 const s=setup({rows:[],stores:[],total:0});await s.clock.advance(200,()=>s.h.settle());s.filter('shoes','skechers');await s.clock.advance(200,()=>s.h.settle());
 s.fetches[1].pending.resolve({ok:true,json:async()=>({rows:[],stores:[{id:'skechers',name:'Skechers',count:1}],total:0})});await s.h.settle();
 s.fetches[0].pending.resolve({ok:true,json:async()=>({rows:[],stores:[],total:0})});await s.h.settle();
 assert.equal(s.h.view.data?.stores[0]?.id,'skechers');s.h.unmount();
});

test('closing the promotion consumer aborts work and ignores a late response',async()=>{
 const s=setup({rows:[],stores:[],total:0});assert.equal(s.fetches.length,0);
 await s.clock.advance(200,()=>s.h.settle());assert.equal(s.fetches.length,1);
 s.h.unmount();assert.equal(s.fetches[0].init.signal.aborted,true);
 s.fetches[0].pending.resolve({ok:true,json:async()=>({rows:[],stores:[],total:0})});
 for(let i=0;i<12;i++)await Promise.resolve();assert.equal(s.h.writesAfterUnmount,0);
});
