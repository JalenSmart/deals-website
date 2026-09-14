import test from 'node:test';
import assert from 'node:assert/strict';
import {load,read,transpile} from './plain-cart-harness.mjs';
import {reactHarness,fakeClock,jsxRuntime,deferred,find,nodes,textOf} from './observed-products-harness.mjs';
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

const PAGE_NOW=Date.parse('2026-09-14T08:30:00Z');
const campaign=(number,patch={})=>({id:'pagination-promo-'+number,retailerId:'skechers',retailer:'Skechers',title:'Official promotion '+number,subtitle:'Select styles only',code:'SAVE'+number,terms:['Membership required. Excludes gift cards.'],sourceUrl:'https://www.skechers.com/',shopUrl:'https://www.skechers.com/sale/',detailsUrl:'https://www.skechers.com/terms/',observedAt:new Date(PAGE_NOW).toISOString(),validUntil:PAGE_NOW+1800000,validFromDate:'2026-09-13',validThroughDate:'2026-09-15',datePrecision:'date-only',sourceTimezone:null,checkoutVerified:false,cartCalculationAllowed:false,...patch});
function pagedLibrary(initial=Array.from({length:32},(_,i)=>campaign(i+1))){
 const h=reactHarness(),exports={},calls=[],motions=[];let rows=initial,now=PAGE_NOW,error='';
 const dependencies={react:h.react,'react/jsx-runtime':jsxRuntime,'lucide-react':new Proxy({},{get:(_,name)=>name}),
  './use-coupon-feed':{useCouponFeed:params=>{calls.push({kind:'products',query:params.toString()});const page=Number(params.get('page'));return{data:{rows:[],retailers:[],total:30,page,totalPages:2,nextPage:page===1?2:null},loading:false,error:'',retry(){}};}},
  './use-retailer-promotions':{useRetailerPromotions:(query,store)=>{calls.push({kind:'promotions',query,store});return{data:{rows:rows.filter(row=>(store==='all'||store===row.retailerId)&&(!query||row.title===query)),stores:[{id:'skechers',name:'Skechers',count:rows.length}]},loading:false,error,retry(){}};}},
  './use-official-discoveries':{useOfficialDiscoveries:(query,store,page)=>{calls.push({kind:'artwork',query,store,page});return{data:null,loading:false,error:'',retry(){}};}},
  './official-coupon-shelf':{default:'OfficialCouponShelf'},'../lib/retailer-promotions':promotions};
 Function('require','exports',transpile(read('app/coupon-library.tsx')))(key=>{assert(key in dependencies,key);return dependencies[key];},exports);
 const byId=id=>find(h.view,n=>n.props?.id===id);
 function render(){h.render(()=>exports.default({now}));for(const id of ['official-store-promotions','product-coupon-discoveries'])byId(id).props.ref.current={focus:options=>motions.push({id,action:'focus',options}),scrollIntoView:options=>motions.push({id,action:'scroll',options})};}
 render();
 const nav=label=>find(h.view,n=>n.type==='nav'&&n.props['aria-label']===label);
 return{h,calls,motions,nav,byId,cards:()=>[...nodes(byId('official-store-promotions'))].filter(n=>n.type==='article'),move:(label,name)=>{const button=find(nav(label),n=>n.type==='button'&&textOf(n).trim()===name);assert(button&&!button.props.disabled);button.props.onClick();render();},filter:(value,store=false)=>{find(h.view,n=>n.type===(store?'select':'input')).props.onChange({target:{value}});render();},rows:value=>{rows=value;render();},error:value=>{error=value;render();},time:value=>{now=value;render();}};
}

test('store promotion pages expose every current campaign exactly once without changing API scopes',()=>{
 const s=pagedLibrary(),seen=[];
 for(let page=1;page<=6;page++){
  const cards=s.cards();assert.equal(cards.length,page===6?2:6);seen.push(...cards.map(card=>card.key));
  assert.match(textOf(s.byId('official-store-promotions')),new RegExp(`Showing ${(page-1)*6+1}–${Math.min(page*6,32)}`));
  assert.match(textOf(cards[0]),/Membership required\. Excludes gift cards\./);
  if(page<6)s.move('Official store promotion pages','Next');
 }
 assert.equal(new Set(seen).size,32);
 assert(s.calls.filter(c=>c.kind==='promotions').every(c=>c.query===''&&c.store==='all'));
 assert(s.calls.filter(c=>c.kind==='products').every(c=>new URLSearchParams(c.query).get('page')==='1'));
 assert(s.calls.filter(c=>c.kind==='artwork').every(c=>c.page===1));
 assert(s.motions.every(m=>m.id==='official-store-promotions'));assert.equal(s.motions.length,10);
 s.move('Official store promotion pages','Previous');assert.match(textOf(s.cards()[0]),/Official promotion 25/);s.h.unmount();
});

test('filter round trips reset promotion pages without scrolling and changing one page leaves the others alone',()=>{
 const s=pagedLibrary();s.move('Official store promotion pages','Next');const motions=s.motions.length;
 s.filter('skechers',true);assert.match(textOf(s.cards()[0]),/Official promotion 1/);
 s.move('Official store promotion pages','Next');s.filter('all',true);assert.match(textOf(s.cards()[0]),/Official promotion 1/);
 s.filter('Official promotion 31');assert.equal(s.cards().length,1);assert.equal(s.nav('Official store promotion pages'),undefined);
 s.filter('');assert.match(textOf(s.cards()[0]),/Official promotion 1/);assert.equal(s.motions.length,motions+2);
 s.move('Official store promotion pages','Next');s.move('Coupon pages','Next');assert.match(textOf(s.cards()[0]),/Official promotion 7/);
 assert.deepEqual(s.motions.slice(-2).map(m=>m.id),['product-coupon-discoveries','product-coupon-discoveries']);
 assert.equal(s.calls.filter(c=>c.kind==='artwork').at(-1).page,1);s.h.unmount();
});

test('real withdrawals and clock expiry clamp promotion pages permanently without stale rows or focus changes',()=>{
 const all=Array.from({length:32},(_,i)=>campaign(i+1)),s=pagedLibrary(all);
 for(let i=0;i<5;i++)s.move('Official store promotion pages','Next');
 const motions=s.motions.length;s.rows(all.slice(0,12));assert.match(textOf(s.nav('Official store promotion pages')),/2 \/ 2/);
 s.rows(all);assert.match(textOf(s.nav('Official store promotion pages')),/2 \/ 6/);
 s.rows(all.map((row,i)=>({...row,validUntil:i<6?PAGE_NOW+60000:PAGE_NOW+1000})));
 s.time(PAGE_NOW+1000);assert.equal(s.nav('Official store promotion pages'),undefined);assert.equal(s.cards().length,6);
 s.rows(all);assert.match(textOf(s.nav('Official store promotion pages')),/1 \/ 6/);assert.equal(s.motions.length,motions);
 s.rows([]);assert.equal(s.cards().length,0);assert.equal(s.nav('Official store promotion pages'),undefined);assert.doesNotMatch(textOf(s.byId('official-store-promotions')),/Showing/);s.h.unmount();
});

test('temporary promotion errors hide cards and recover the selected page while same-size refreshes replace terms',()=>{
 const all=Array.from({length:13},(_,i)=>campaign(i+1)),s=pagedLibrary(all);s.move('Official store promotion pages','Next');
 const motions=s.motions.length;s.error('Try later');assert.equal(s.cards().length,0);assert.equal(s.nav('Official store promotion pages'),undefined);
 s.error('');assert.match(textOf(s.cards()[0]),/Official promotion 7/);
 s.rows(all.map(row=>({...row,title:row.title+' updated',terms:['New exclusions apply.']})));assert.match(textOf(s.cards()[0]),/updated/);assert.match(textOf(s.cards()[0]),/New exclusions apply/);assert.doesNotMatch(textOf(s.cards()[0]),/Membership required/);
 assert.equal(s.motions.length,motions);s.h.unmount();
});

test('coupon type links reach distinct focusable subsections',()=>{
 const s=pagedLibrary(),nav=s.nav('Coupon types'),links=[...nodes(nav)].filter(n=>n.type==='a');
 assert.deepEqual(links.map(n=>n.props.href),['#official-store-promotions','#official-coupon-discoveries','#product-coupon-discoveries']);
 for(const id of ['official-store-promotions','product-coupon-discoveries'])assert.equal(s.byId(id).props.tabIndex,-1);
 assert.equal(s.byId('product-coupon-discoveries').props['aria-labelledby'],'product-coupon-discoveries-title');s.h.unmount();
});

test('future rewards have usable account instructions and original terms without checkout-code controls',()=>{
 const parser=load('lib/walgreens-promotions.ts'),rows=parser.parseWalgreensPromotions(read('tests/fixtures/walgreens-promotions.html'),PAGE_NOW).entries.filter(row=>row.code===null),s=pagedLibrary(rows);
 assert.equal(s.cards().length,6);
 for(const card of s.cards()){
  assert.match(textOf(card),/Future rewards/);assert.match(textOf(card),/for a future purchase, not money off this order/);
  assert.equal(find(card,node=>node.type==='code'),undefined);assert.equal(find(card,node=>node.type==='button'),undefined);
  const source=find(card,node=>node.type==='a'&&textOf(node).includes('View reward at Walgreens'));assert.equal(source.props.href,'https://www.walgreens.com/promotion/offer-details');
 }
 const clip=s.cards().find(card=>textOf(card).includes('spend $50+'));assert.match(textOf(clip),/Clip the offer.*single use/);
 const pampers=s.cards().find(card=>textOf(card).includes('Pampers'));assert.match(textOf(pampers),/omits AM or PM/);assert.match(textOf(pampers),/entire order is shipped or picked up/);assert.doesNotMatch(textOf(pampers),/Clip the offer|single use|Code to use|Advertised deadline:/);
 const beauty=s.cards().find(card=>textOf(card).includes('Beauty'));assert.match(textOf(beauty),/Excludes gift sets, Design Essentials/);s.h.unmount();
});

test('in-store teacher and salon offers show redemption instructions without invented checkout codes',()=>{
 const parser=load('lib/jcpenney-promotions.ts'),rows=parser.parseJCPenneyPromotions(read('tests/fixtures/jcpenney-promotions.html'),PAGE_NOW).entries.filter(row=>row.code===null),s=pagedLibrary(rows);
 assert.equal(s.cards().length,2);
 for(const card of s.cards()){
  assert.match(textOf(card),/In store only/);assert.doesNotMatch(textOf(card),/Future rewards|Code to use/);
  assert.equal(find(card,node=>node.type==='code'),undefined);
  assert.equal(find(card,node=>node.type==='button'),undefined);
 }
 const teacher=s.cards().find(card=>textOf(card).includes('TEACHER APPRECIATION'));
 assert.match(textOf(teacher),/Present valid Teacher ID/);
 const salon=s.cards().find(card=>textOf(card).includes('JCPenney Salon'));
 assert.match(textOf(salon),/New salon clients only.*\$30 or more/);
 const action=find(salon,node=>node.type==='a'&&textOf(node).includes('View original coupon & barcode'));
 assert.equal(action.props.href,'https://www.jcpenney.com/m/jcpenney-coupons');s.h.unmount();
});
