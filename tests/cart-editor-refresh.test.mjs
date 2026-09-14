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

function harness(initialItems=[item('100')]){
  const slots=[];let cursor=0,dirty=true,view,uuid=0;let effects=[];
  const memory={raw:JSON.stringify({version:1,retailer:'walmart',items:initialItems}),writes:0,getItem(){return this.raw;},setItem(_key,value){this.raw=value;this.writes++;},removeItem(){this.raw=null;this.writes++;}};
  const pages=new Map(),fetches=[],couponRequests=[],timeouts=new Map();let timeoutId=0;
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
  const env={window:{localStorage:memory,addEventListener(){},removeEventListener(){}},document:{documentElement:{dataset:{theme:'dark'}},getElementById:()=>null},requestAnimationFrame:fn=>{fn();return 1;},localStorage:memory,navigator:{clipboard:{writeText:async()=>{}}},setInterval:()=>1,clearInterval(){},setTimeout:(callback,delay)=>{const id=++timeoutId;timeouts.set(id,{callback,delay});return id;},clearTimeout:id=>timeouts.delete(id),crypto:{randomUUID:()=>`synthetic-${++uuid}`},
    fetch(url,options){const pending=gate();fetches.push({url,options,pending});return pending.promise;},
  };
  const exports={};Function('require','exports',...Object.keys(env),compiled)(name=>{if(!(name in dependencies))throw Error('Unmocked dependency '+name);return dependencies[name];},exports,...Object.values(env));
  function render(){let rounds=0;do{assert(++rounds<30,'hook render loop');dirty=false;cursor=0;view=exports.default();const pending=effects;effects=[];for(const run of pending)run();}while(dirty);return view.props;}
  function click(root,text){const button=find(root,n=>n.type==='button'&&words(n).trim()===text);assert(button,'button '+text);button.props.onClick();return render();}
  render();return {render,memory,pages,fetches,couponRequests,click,search:fakePagedFeed,timeouts,fireDeadline(){const due=[...timeouts].filter(([,timer])=>timer.delay===12000);assert.equal(due.length,1);for(const [id,timer] of due){timeouts.delete(id);timer.callback();}},get view(){return view.props;},
    async respond(index,id,patch={}){fetches[index].pending.resolve({ok:true,json:async()=>({product:observed(id,patch)})});await settle();return render();},
    unmount(){for(const slot of slots)slot?.cleanup?.();},
  };
}

function actualPlannerHarness(){
 const instances=new Map();let active,cursor=0;
 const react={
  useState(initial){const at=cursor++,state=active;if(!(at in state))state[at]=typeof initial==='function'?initial():initial;return [state[at],value=>{state[at]=typeof value==='function'?value(state[at]):value;}];},
  useRef(initial){const at=cursor++;if(!(at in active))active[at]={current:initial};return active[at];},
 };
 const jsx=(type,props,key)=>({type,props:props||{},key});
 const deps={react,'react/jsx-runtime':{jsx,jsxs:jsx},'lucide-react':new Proxy({},{get:(_,key)=>key}),'../lib/cart-state':load('lib/cart-state.ts'),'../lib/cart-price-conditions':load('lib/cart-price-conditions.ts'),'./cart-import':{default:'CartImport'},'./cart-price-conditions':{default:'Conditions'},'./site-info-links':{default:'SiteInfoLinks'},'./manual-coupon-form':{default:'ManualCouponForm'}};
 const exported={};Function('require','exports',transpile(read('app/walmart-cart-planner.tsx'))+'\nexports.__row=CartItemRow;exports.__editor=EditItemForm;')(key=>{assert(key in deps,key);return deps[key];},exported);
 function render(component,props,key){const id=component.name+':'+String(key);if(!instances.has(id))instances.set(id,[]);active=instances.get(id);cursor=0;return component(props);}
 return {
  row(props){const planner=render(exported.default,props,'planner');const element=find(planner,n=>n.type===exported.__row);assert(element);return render(element.type,element.props,element.key);},
  editor(row){const element=find(row,n=>n.type===exported.__editor);assert(element,'edit form still open');return render(element.type,element.props,element.key);},
 };
}

test('actual CouponsPage and planner: matching an unpriced item cannot be undone by an already-open editor',async()=>{
 const h=harness([]),ui=actualPlannerHarness();h.view.onImport('Milk','lines');h.render();const key=h.view.items[0].key;
 let row=ui.row(h.view);const edit=find(row,n=>n.type==='button'&&words(n)==='Edit item & price');assert(edit);edit.props.onClick();row=ui.row(h.view);ui.editor(row);
 const findMatch=find(row,n=>n.type==='button'&&words(n)==='Find Walmart match');assert(findMatch);findMatch.props.onClick();h.render();assert.equal(h.view.matchingItem.key,key);
 h.view.onAddProduct(product('200'));h.render();await h.respond(0,'200',{priceCents:399});
 assert.equal(h.view.items[0].itemId,'200');assert.equal(h.view.items[0].unitPriceCents,399);assert.equal(h.view.items[0].catalogListingId,listingId('200'));
 row=ui.row(h.view);const editor=ui.editor(row);editor.props.onSubmit({preventDefault(){}});h.render();
 assert.equal(h.view.items[0].itemId,'200','the rendered old editor erased the new exact product match');
 assert.equal(h.view.items[0].unitPriceCents,399);assert.equal(h.view.items[0].catalogListingId,listingId('200'));h.unmount();
});

test('actual CouponsPage and planner: quantity control stays authoritative while its item editor is open',()=>{
 const h=harness([]),ui=actualPlannerHarness();h.view.onImport('Milk','lines');h.render();let row=ui.row(h.view);
 find(row,n=>n.type==='button'&&words(n)==='Edit item & price').props.onClick();row=ui.row(h.view);ui.editor(row);
 find(row,n=>n.type==='button'&&n.props['aria-label']==='Increase quantity of Milk').props.onClick();h.render();assert.equal(h.view.items[0].quantity,2);
 const editor=ui.editor(ui.row(h.view));editor.props.onSubmit({preventDefault(){}});h.render();assert.equal(h.view.items[0].quantity,2,'old form quantity erased a newer row-control update');h.unmount();
});

test('actual planner: an unchanged row retains an unsaved editor draft across clock-only renders',()=>{
 const h=harness([]),ui=actualPlannerHarness();h.view.onImport('Milk','lines');h.render();let row=ui.row(h.view);
 find(row,n=>n.type==='button'&&words(n)==='Edit item & price').props.onClick();row=ui.row(h.view);let editor=ui.editor(row);
 find(editor,n=>n.type==='input'&&n.props.value==='Milk').props.onChange({target:{value:'Oat milk draft'}});
 row=ui.row({...h.view,now:new Date(Date.now()+1000).toISOString()});editor=ui.editor(row);
 assert(find(editor,n=>n.type==='input'&&n.props.value==='Oat milk draft'),'clock-only renders must preserve unsaved text');
 assert.equal(h.view.items[0].title,'Milk');assert.equal(h.memory.writes,1);h.unmount();
});
