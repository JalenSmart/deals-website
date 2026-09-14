import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';

import {load,read,transpile} from './plain-cart-harness.mjs';
const modules=Object.fromEntries(['cart-state','cart-offers','shopping-list-import','cart-edit','source-offer-retention','product-selection','addon-provenance','cart-product-match'].map(name=>['../lib/'+name,load('lib/'+name+'.ts')]));
const compiled=transpile(read('app/coupons-page.tsx'));
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const gate=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {resolve,promise};};
const words=n=>typeof n==='string'?n:typeof n==='number'?String(n):n&&typeof n==='object'?[n.props?.children].flat(Infinity).map(words).join(''):'';
const find=(n,p)=>{if(!n||typeof n!=='object')return null;if(p(n))return n;for(const child of [n.props?.children].flat(Infinity)){const hit=find(child,p);if(hit)return hit;}return null;};
const item=id=>({key:'line-'+id,title:'Synthetic '+id,itemId:id,sellerId:null,variantId:null,listingOfferId:null,unitPriceCents:1000,quantity:1,entrySource:'manual',checkedAt:null,referenceIds:[]});
const preview=id=>({key:'preview-'+id,title:'Synthetic preview '+id,itemId:id,quantity:1,unitPriceCents:500,priceVerified:false});
const row=(id,itemId,value=100)=>({id,dealId:'walmart-'+itemId,retailerId:'walmart',source:'walmart',currency:'USD',label:'Synthetic coupon '+id,offerType:'amount',value:value/100,additionalSavingCents:value,validUntil:Date.now()+60000,expiresAt:new Date(Date.now()+60000).toISOString(),requirements:[],code:null,checkedAt:new Date().toISOString(),sourceLabel:'Synthetic fixture'});
const page=(rows,page=1,totalPages=1)=>({rows,page,totalPages,nextPage:page<totalPages?page+1:null});
const listingId=id=>'wm1_'+String(id).padStart(64,'0');
const observed=(id,patch={})=>({id:listingId(id),retailerId:'walmart',itemId:id,sellerId:'fixture-seller',sellerName:'Fixture seller',variantId:null,listingOfferId:'fixture-offer',title:'Synthetic product '+id,productUrl:'https://www.walmart.com/ip/'+id,priceCents:500,originalPriceCents:null,currency:'USD',condition:'unknown',availability:'unknown',checkedAt:new Date().toISOString(),validUntil:Date.now()+60000,...patch});
const product=(id,patch={})=>{const listing=observed(id,patch);return {...listing,listing};};

function harness(initialItems=[item('100')],hash=''){
  const slots=[];let cursor=0,dirty=true,view,uuid=0;let effects=[];
  const memory={raw:JSON.stringify({version:1,retailer:'walmart',items:initialItems}),writes:0,getItem(){return this.raw;},setItem(_key,value){this.raw=value;this.writes++;},removeItem(){this.raw=null;this.writes++;}};
  const pages=new Map(),fetches=[],couponRequests=[],scrolls=[],timeouts=new Map();let timeoutId=0;
  const react={
    useState(initial){const at=cursor++;slots[at]??={value:typeof initial==='function'?initial():initial};return [slots[at].value,next=>{const value=typeof next==='function'?next(slots[at].value):next;if(!Object.is(value,slots[at].value)){slots[at].value=value;dirty=true;}}];},
    useRef(initial){const at=cursor++;return slots[at]??(slots[at]={current:initial});},
    useEffect(fn,deps){const at=cursor++,previous=slots[at];if(!previous||deps.some((value,index)=>!Object.is(value,previous.deps[index]))){slots[at]={deps,cleanup:previous?.cleanup};effects.push(()=>{slots[at].cleanup?.();slots[at].cleanup=fn();});}},
  };
  const fakePagedFeed={results:[],data:null,error:null,loading:false,pending:false,loadingMore:false,refresh(){},loadMore(){}};
  const dependencies={...modules,react,'react/jsx-runtime':{jsx:(type,props,key)=>({type,props,key}),jsxs:(type,props,key)=>({type,props,key})},'lucide-react':new Proxy({},{get:(_,name)=>name}),
    './walmart-cart-planner':{default:'Planner'},'./publisher-shelf':{default:'PublisherShelf'},'./coupon-library':{default:'Library'},'./cart-addon-planner':{default:'Addon'},
    './use-observed-products':{useObservedProducts:()=>fakePagedFeed},
    './use-coupon-feed':{useCouponFeed(params,enabled){const key=[params.get('listingIds'),params.get('dealIds')].filter(Boolean).join('|')+':'+params.get('page');couponRequests.push({key,enabled,listingIds:params.get('listingIds'),dealIds:params.get('dealIds')});return {data:enabled?pages.get(key)??null:null,error:'',loading:false};}},
    './use-cart-calculator':{useCartCalculator:()=>({result:null,dirty:true,calculating:false,error:'',calculate(){}})},
  };
  const env={location:{hash},window:{localStorage:memory,addEventListener(){},removeEventListener(){}},document:{documentElement:{dataset:{theme:'dark'}},getElementById:id=>id===hash.slice(1)?{scrollIntoView:options=>scrolls.push({id,options,viewType:view.type})}:null},requestAnimationFrame:fn=>{fn();return 1;},localStorage:memory,navigator:{clipboard:{writeText:async()=>{}}},setInterval:()=>1,clearInterval(){},setTimeout:(callback,delay)=>{const id=++timeoutId;timeouts.set(id,{callback,delay});return id;},clearTimeout:id=>timeouts.delete(id),crypto:{randomUUID:()=>`synthetic-${++uuid}`},
    fetch(url,options){const pending=gate();fetches.push({url,options,pending});return pending.promise;},
  };
  const exports={};Function('require','exports',...Object.keys(env),compiled)(name=>{if(!(name in dependencies))throw Error('Unmocked dependency '+name);return dependencies[name];},exports,...Object.values(env));
  function render(){let rounds=0;do{assert(++rounds<30,'hook render loop');dirty=false;cursor=0;view=exports.default();const pending=effects;effects=[];for(const run of pending)run();}while(dirty);return view.props;}
  function click(root,text){const button=find(root,n=>n.type==='button'&&words(n).trim()===text);assert(button,'button '+text);button.props.onClick();return render();}
  render();return {render,memory,pages,fetches,couponRequests,scrolls,click,search:fakePagedFeed,timeouts,fireDeadline(){const due=[...timeouts].filter(([,timer])=>timer.delay===12000);assert.equal(due.length,1);for(const [id,timer] of due){timeouts.delete(id);timer.callback();}},get view(){return view.props;},
    async respond(index,id,patch={}){fetches[index].pending.resolve({ok:true,json:async()=>({product:observed(id,patch)})});await settle();return render();},
    unmount(){for(const slot of slots)slot?.cleanup?.();},
  };
}
const unknown=(key='line-list',title='Milk',quantity=1)=>({...item('100'),key,title,itemId:null,unitPriceCents:null,quantity});
const startMatch=(h,key='line-list')=>{h.view.onFindProduct(key);h.render();};

const shelfRequest=h=>find(h.view.library,n=>n.type==='PublisherShelf').props.searchRequest;
const manualDraft={title:'Fixture coupon estimate',code:'SAVEFIXTURE',kind:'amount',amountCents:200,mechanism:'code',scope:{kind:'items',itemIds:['100']},channel:'any',expiresAt:null};

test('direct section links scroll after the restored planner mounts and never jump again on later edits',()=>{
 for(const id of ['official-promotions-title','coupon-library-title','store-offers','wcp-basket-title']){
  const h=harness([],`#${id}`);assert.deepEqual(h.scrolls,[{id,options:{block:'start',behavior:'auto'},viewType:'Planner'}]);
  h.view.onSearch('coffee');h.render();h.view.onChannel('pickup');h.render();assert.equal(h.scrolls.length,1);h.unmount();
 }
});
test('normal visits and unrelated URL fragments do not move the planner',()=>{
 for(const hash of ['', '#unrelated-section']){const h=harness([],hash);assert.deepEqual(h.scrolls,[]);h.unmount();}
});

test('report handoff preserves the cart, session coupon estimates, selection and direct search',()=>{
 const h=harness([unknown()]);h.view.onAddOffer(manualDraft);h.render();h.view.onSearch('oat milk');h.view.onChannel('pickup');h.render();
 const before={cart:h.memory.raw,writes:h.memory.writes,items:JSON.stringify(h.view.items),offers:JSON.stringify(h.view.offers),selected:JSON.stringify(h.view.selectedOfferIds),channel:h.view.channel,query:h.view.search};
 h.view.onBrowseReports();h.render();const request=shelfRequest(h);assert.equal(request.store,'walmart');assert.equal(request.query,'oat milk');assert.equal(typeof request.id,'string');
 assert.equal(h.memory.raw,before.cart);assert.equal(h.memory.writes,before.writes);assert.equal(JSON.stringify(h.view.items),before.items);assert.equal(JSON.stringify(h.view.offers),before.offers);assert.equal(JSON.stringify(h.view.selectedOfferIds),before.selected);assert.equal(h.view.channel,before.channel);assert.equal(h.view.search,before.query);assert.equal(h.fetches.length,0);h.unmount();
});

test('identity searches hand off the matching item title without altering the matching target',()=>{
 const h=harness([{...unknown(),itemId:'12345',title:'Whole milk'}]);startMatch(h);assert.equal(h.view.search,'12345');const before=h.view.matchingItem;
 h.view.onBrowseReports();h.render();assert.equal(shelfRequest(h).query,'Whole milk');assert.equal(h.view.search,'12345');assert.equal(h.view.matchingItem,before);assert.equal(h.memory.writes,0);h.unmount();
});

test('raw IDs and product URLs never become publisher text searches without a named basket target',()=>{
 for(const query of ['12345','https://www.walmart.com/ip/12345','http://www.walmart.com/ip/12345']){
  const h=harness([]);h.view.onSearch(query);h.render();h.view.onBrowseReports();h.render();assert.equal(shelfRequest(h).query,'');assert.equal(h.view.search,query);assert.equal(h.memory.writes,0);h.unmount();
 }
});

test('report requests bound text and repeated handoffs carry a new request identity',()=>{
 const h=harness([]);h.view.onSearch('x'.repeat(250));h.render();h.view.onBrowseReports();h.render();const first=shelfRequest(h);assert.equal(first.query.length,160);
 h.view.onBrowseReports();h.render();assert.notEqual(shelfRequest(h).id,first.id);assert.equal(h.memory.writes,0);h.unmount();
});

test('matching handoff respects a shopper-refined visible product search',()=>{
 const h=harness([unknown()]);startMatch(h);h.view.onSearch('almond milk unsweetened');h.render();h.view.onBrowseReports();h.render();
 assert.equal(shelfRequest(h).query,'almond milk unsweetened');assert.equal(h.view.search,'almond milk unsweetened');assert.equal(h.view.matchingItem.title,'Milk');assert.equal(h.memory.writes,0);h.unmount();
});

test('clearing a matching product search hands off all Walmart reports without restoring old words',()=>{
 const h=harness([unknown()]);startMatch(h);h.view.onSearch('');h.render();h.view.onBrowseReports();h.render();assert.equal(shelfRequest(h).query,'');assert.equal(h.view.matchingItem.title,'Milk');assert.equal(h.memory.writes,0);h.unmount();
});

test('plain import -> exact observed match replaces the row and starts listing-scoped coupon lookup',async()=>{
 const h=harness([]);h.view.onImport('Milk\nEggs','lines');h.render();const key=h.view.items[0].key;assert.equal(h.view.items[0].unitPriceCents,null);assert(!h.couponRequests.some(r=>r.enabled));
 h.view.onUpdateItem(key,{title:'Milk',quantity:3,unitPriceCents:null});h.render();startMatch(h,key);assert.equal(h.view.matchingItem.key,key);assert.equal(h.view.search,'Milk');
 h.view.onAddProduct(product('200'));h.render();assert.equal(h.fetches[0].url,'/api/product?id='+listingId('200'));
 await h.respond(0,'200',{priceCents:725,membershipRequired:true,priceContext:'source-location',sourceLocation:{postalCode:'12345'}});
 assert.equal(h.view.items.length,2);const line=h.view.items.find(r=>r.key===key);assert.equal(line.quantity,3);assert.equal(line.unitPriceCents,725);assert.equal(line.catalogListingId,listingId('200'));assert.equal(line.origin,'saved');assert.equal(line.priceVerified,false);assert.equal(line.priceConditions.membershipRequired,true);assert.equal(h.view.matchingItem,undefined);assert(h.couponRequests.some(r=>r.enabled&&r.listingIds===listingId('200')));h.unmount();
});
test('choosing a newer candidate wins regardless of response order',async()=>{
 const h=harness([unknown()]);startMatch(h);h.view.onAddProduct(product('200'));h.render();h.view.onAddProduct(product('300'));h.render();
 await h.respond(0,'200');assert.equal(h.view.items[0].itemId,undefined,'older selection is invalidated before newer result arrives');assert.equal(h.memory.writes,0);
 await h.respond(1,'300');assert.equal(h.view.items[0].itemId,'300');assert.equal(h.view.items.length,1);assert.equal(h.memory.writes,1);h.unmount();
});
test('newer candidate remains matched when an older result arrives afterward',async()=>{
 const h=harness([unknown()]);startMatch(h);h.view.onAddProduct(product('200'));h.render();h.view.onAddProduct(product('300'));h.render();await h.respond(1,'300');await h.respond(0,'200');assert.equal(h.view.items[0].itemId,'300');assert.equal(h.memory.writes,1);h.unmount();
});
test('canceling pending matching keeps unknown-price row and ignores late response',async()=>{
 const h=harness([unknown()]);startMatch(h);h.view.onAddProduct(product('200'));h.render();h.view.onCancelProductMatch();h.render();await h.respond(0,'200');assert.equal(h.view.items[0].unitPriceCents,null);assert.equal(h.view.items[0].itemId,undefined);assert.equal(h.memory.writes,0);assert.equal(h.view.matchingItem,undefined);h.unmount();
});
test('switching target rows invalidates the earlier request without replacing either row',async()=>{
 const h=harness([unknown(),unknown('second','Eggs')]);startMatch(h);h.view.onAddProduct(product('200'));h.render();startMatch(h,'second');await h.respond(0,'200');assert(h.view.items.every(r=>r.unitPriceCents===null));assert.equal(h.memory.writes,0);assert.equal(h.view.matchingItem.key,'second');h.unmount();
});
test('row edits during fresh detail validation cannot be overwritten by a match',async()=>{
 const h=harness([unknown()]);startMatch(h);h.view.onAddProduct(product('200'));h.render();h.view.onUpdateItem('line-list',{title:'Oat milk',quantity:2,unitPriceCents:null});h.render();await h.respond(0,'200');assert.equal(h.view.items[0].title,'Oat milk');assert.equal(h.view.items[0].quantity,2);assert.equal(h.view.items[0].unitPriceCents,null);assert.match(words(h.view.basketTools),/list item changed/i);h.unmount();
});
test('removing the matching row or clearing the basket prevents late product resurrection',async()=>{
 for(const clear of [false,true]){const h=harness([unknown()]);startMatch(h);h.view.onAddProduct(product('200'));h.render();if(clear){h.click(h.view.basketTools,'Clear basket');h.click(h.view.basketTools,'Yes, clear basket');}else{h.view.onRemoveItem('line-list');h.render();}await h.respond(0,'200');assert.equal(h.view.items.length,0);assert.equal(h.view.matchingItem,undefined);h.unmount();}
});
test('unavailable or expired product leaves a usable unpriced request',async()=>{
 for(const mode of ['unavailable','expired','seller']){const h=harness([unknown()]);startMatch(h);h.view.onAddProduct(product('200'));h.render();if(mode==='unavailable'){h.fetches[0].pending.resolve({ok:false});await settle();h.render();}else await h.respond(0,'200',mode==='expired'?{validUntil:Date.now()-1}:{sellerId:'wrong-seller'});assert.equal(h.view.items[0].unitPriceCents,null);assert.equal(h.memory.writes,0);assert.equal(h.view.matchingItem.key,'line-list');assert(!h.couponRequests.some(r=>r.enabled));h.unmount();}
});
test('timed-out matching can retry and ignores the old late body',async()=>{
 const h=harness([unknown()]),body=gate();startMatch(h);h.view.onAddProduct(product('200'));h.render();h.fetches[0].pending.resolve({ok:true,json:()=>body.promise});await settle();h.fireDeadline();await settle();h.render();assert.equal(h.view.items[0].unitPriceCents,null);assert.match(words(h.view.basketTools),/timed out/);
 h.view.onAddProduct(product('200'));h.render();await h.respond(1,'200',{priceCents:899});body.resolve({product:observed('200',{priceCents:500})});await settle();h.render();assert.equal(h.view.items[0].unitPriceCents,899);assert.equal(h.memory.writes,1);h.unmount();
});
test('matching at fifty lines and five hundred units replaces without consuming another slot',async()=>{
 const h=harness(Array.from({length:50},(_,i)=>unknown('line-'+i,'Request '+i,10)));startMatch(h,'line-0');h.view.onAddProduct(product('200'));h.render();await h.respond(0,'200');assert.equal(h.view.items.length,50);assert.equal(h.view.items.reduce((n,r)=>n+r.quantity,0),500);assert.equal(h.view.items[0].itemId,'200');h.unmount();
});
test('unmount invalidates a pending match before product body completion',async()=>{
 const h=harness([unknown()]);startMatch(h);h.view.onAddProduct(product('200'));h.render();h.unmount();h.fetches[0].pending.resolve({ok:true,json:async()=>({product:observed('200')})});await settle();assert.equal(h.memory.writes,0);assert.equal(h.fetches[0].options.signal.aborted,true);
});

test('matched product feedback retains the dollar currency symbol',async()=>{
 const h=harness([unknown()]);h.search.results=[observed('200')];startMatch(h);h.view.onAddProduct(product('200'));h.render();await h.respond(0,'200',{priceCents:725});assert.equal(h.view.products[0].message,'Matched at $7.25 per item.');h.unmount();
});

test('rechecking an older catalog row updates its price and coupon scope without adding a duplicate',async()=>{
 const prior={...item('200'),unitPriceCents:500,quantity:4,entrySource:'catalog',sellerId:'fixture-seller',listingOfferId:'fixture-offer',checkedAt:new Date(Date.now()-7200000).toISOString(),referenceIds:[listingId('200')]};
 const h=harness([prior]);startMatch(h,'line-200');assert.equal(h.view.search,'200');h.view.onAddProduct(product('200'));h.render();await h.respond(0,'200',{priceCents:650});
 assert.equal(h.view.items.length,1);assert.equal(h.view.items[0].quantity,4);assert.equal(h.view.items[0].unitPriceCents,650);assert.equal(h.view.items[0].catalogListingId,listingId('200'));assert.equal(h.memory.writes,1);h.unmount();
});
