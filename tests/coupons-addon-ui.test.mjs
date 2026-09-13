import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';

const candidateRoot=fileURLToPath(new URL('../',import.meta.url));
const site=fs.existsSync(candidateRoot+'/lib/cart-state.ts')?candidateRoot:'C:/Users/Jonat/OneDrive/Desktop/Deals Website';
const require=createRequire(site+'/package.json'),ts=require('typescript');
const modules=Object.fromEntries(await Promise.all(['cart-state','cart-offers','shopping-list-import','cart-edit','source-offer-retention'].map(async name=>['../lib/'+name,await import(pathToFileURL(site+'/lib/'+name+'.ts'))])));
const compiled=ts.transpileModule(fs.readFileSync(site+'/app/coupons-page.tsx','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const gate=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {resolve,promise};};
const words=n=>typeof n==='string'?n:typeof n==='number'?String(n):n&&typeof n==='object'?[n.props?.children].flat(Infinity).map(words).join(''):'';
const find=(n,p)=>{if(!n||typeof n!=='object')return null;if(p(n))return n;for(const child of [n.props?.children].flat(Infinity)){const hit=find(child,p);if(hit)return hit;}return null;};
const item=id=>({key:'line-'+id,title:'Synthetic '+id,itemId:id,sellerId:null,variantId:null,listingOfferId:null,unitPriceCents:1000,quantity:1,entrySource:'manual',checkedAt:null,referenceIds:[]});
const preview=id=>({key:'preview-'+id,title:'Synthetic preview '+id,itemId:id,quantity:1,unitPriceCents:500,priceVerified:false});
const row=(id,itemId,value=100)=>({id,dealId:'walmart-'+itemId,retailerId:'walmart',source:'walmart',currency:'USD',label:'Synthetic coupon '+id,offerType:'amount',value:value/100,additionalSavingCents:value,validUntil:Date.now()+60000,expiresAt:new Date(Date.now()+60000).toISOString(),requirements:[],code:null,checkedAt:new Date().toISOString(),sourceLabel:'Synthetic fixture'});
const page=(rows,page=1,totalPages=1)=>({rows,page,totalPages,nextPage:page<totalPages?page+1:null});
const product=id=>({id:'walmart-'+id,title:'Synthetic product '+id,priceCents:500,checkedAt:new Date().toISOString(),productUrl:'https://www.walmart.com/ip/'+id});
const deal=id=>({id:'walmart-'+id,source:'walmart',title:'Synthetic product '+id,currency:'USD',price:5,url:'https://www.walmart.com/ip/'+id,validUntil:Date.now()+60000,availability:'unknown',lastChecked:new Date().toISOString(),productIdentity:{itemId:id,sellerId:'fixture-seller'}});

function harness(initialItems=[item('100')]){
  const slots=[];let cursor=0,dirty=true,view,uuid=0;let effects=[];
  const memory={raw:JSON.stringify({version:1,retailer:'walmart',items:initialItems}),writes:0,getItem(){return this.raw;},setItem(_key,value){this.raw=value;this.writes++;},removeItem(){this.raw=null;this.writes++;}};
  const pages=new Map(),fetches=[],couponRequests=[];
  const react={
    useState(initial){const at=cursor++;slots[at]??={value:typeof initial==='function'?initial():initial};return [slots[at].value,next=>{const value=typeof next==='function'?next(slots[at].value):next;if(!Object.is(value,slots[at].value)){slots[at].value=value;dirty=true;}}];},
    useRef(initial){const at=cursor++;return slots[at]??(slots[at]={current:initial});},
    useEffect(fn,deps){const at=cursor++,previous=slots[at];if(!previous||deps.some((value,index)=>!Object.is(value,previous.deps[index]))){slots[at]={deps,cleanup:previous?.cleanup};effects.push(()=>{slots[at].cleanup?.();slots[at].cleanup=fn();});}},
  };
  const fakePagedFeed={results:[],data:null,error:null,loading:false,pending:false,loadingMore:false,refresh(){},loadMore(){}};
  const dependencies={...modules,react,'react/jsx-runtime':{jsx:(type,props,key)=>({type,props,key}),jsxs:(type,props,key)=>({type,props,key})},'lucide-react':new Proxy({},{get:(_,name)=>name}),
    './walmart-cart-planner':{default:'Planner'},'./coupon-library':{default:'Library'},'./cart-addon-planner':{default:'Addon'},
    './use-paged-feed':{usePagedFeed:()=>fakePagedFeed},
    './use-coupon-feed':{useCouponFeed(params,enabled){const key=params.get('dealIds')+':'+params.get('page');couponRequests.push({key,enabled});return {data:enabled?pages.get(key)??null:null,error:'',loading:false};}},
    './use-cart-calculator':{useCartCalculator:()=>({result:null,dirty:true,calculating:false,error:'',calculate(){}})},
  };
  const env={window:{localStorage:memory,addEventListener(){},removeEventListener(){}},document:{documentElement:{dataset:{theme:'dark'}}},localStorage:memory,navigator:{clipboard:{writeText:async()=>{}}},setInterval:()=>1,clearInterval(){},crypto:{randomUUID:()=>`synthetic-${++uuid}`},
    fetch(url,options){const pending=gate();fetches.push({url,options,pending});return pending.promise;},
  };
  const exports={};Function('require','exports',...Object.keys(env),compiled)(name=>{if(!(name in dependencies))throw Error('Unmocked dependency '+name);return dependencies[name];},exports,...Object.values(env));
  function render(){let rounds=0;do{assert(++rounds<30,'hook render loop');dirty=false;cursor=0;view=exports.default();const pending=effects;effects=[];for(const run of pending)run();}while(dirty);return view.props;}
  function click(root,text){const button=find(root,n=>n.type==='button'&&words(n).trim()===text);assert(button,'button '+text);button.props.onClick();return render();}
  render();return {render,memory,pages,fetches,couponRequests,click,get view(){return view.props;},
    async respond(index,id){fetches[index].pending.resolve({ok:true,json:async()=>({deal:deal(id)})});await settle();return render();},
    unmount(){for(const slot of slots)slot?.cleanup?.();},
  };
}

test('Preview coupon selection survives changing to another page of the same item',()=>{
  const h=harness();h.pages.set('walmart-200:1',page([row('coupon-a','200')],1,2));h.pages.set('walmart-200:2',page([row('coupon-b','200')],2,2));
  h.view.addonPanel.props.onPreviewItem(preview('200'));h.render();h.view.onToggleOffer('coupon-a');h.render();assert.deepEqual(h.view.selectedOfferIds,['coupon-a']);
  h.click(h.view.library,'More preview matches');
  assert(h.view.offers.some(offer=>offer.id==='coupon-a'),'selected previous-page coupon must remain available');
  assert.deepEqual(h.view.selectedOfferIds,['coupon-a']);
  assert(h.view.addonPanel.props.offers.some(offer=>offer.id==='coupon-a'));h.unmount();
});

test('Replacing preview identity cannot retain coupons from the previous item',()=>{
  const h=harness();h.pages.set('walmart-200:1',page([row('coupon-a','200')],1,2));h.pages.set('walmart-300:1',page([row('coupon-c','300')]));
  h.view.addonPanel.props.onPreviewItem(preview('200'));h.render();h.view.onToggleOffer('coupon-a');h.render();
  h.view.addonPanel.props.onPreviewItem(preview('300'));h.render();
  assert(!h.view.offers.some(offer=>offer.id==='coupon-a'));assert.deepEqual(h.view.selectedOfferIds,[]);h.unmount();
});

test('Clear basket remounts the local draft and clears parent preview, selections and storage',async()=>{
  const h=harness();h.view.onPreviewProduct(product('200'));await h.respond(0,'200');
  h.view.addonPanel.props.onPreviewItem(preview('200'));h.render();const priorKey=h.view.addonPanel.key;
  h.click(h.view.basketTools,'Clear basket');h.click(h.view.basketTools,'Yes, clear basket');
  assert.equal(h.view.items.length,0);assert.equal(h.view.previewItem,null);assert.equal(h.view.addonPanel.props.preset,null);assert.deepEqual(h.view.selectedOfferIds,[]);assert.equal(h.memory.raw,null);
  assert.notEqual(h.view.addonPanel.key,priorKey,'explicit clear must reset child-local draft/activePreset too');h.unmount();
});

test('The latest saved-product preview wins when an older request returns last',async()=>{
  const h=harness();h.view.onPreviewProduct(product('200'));h.render();h.view.onPreviewProduct(product('300'));h.render();
  await h.respond(1,'300');assert.equal(h.view.addonPanel.props.preset.item.itemId,'300');
  await h.respond(0,'200');assert.equal(h.view.addonPanel.props.preset.item.itemId,'300');assert.equal(h.view.items.length,1);assert.equal(h.memory.writes,0);h.unmount();
});

test('An explicit manual draft edit invalidates a pending saved-product preview',async()=>{
  const h=harness();h.view.onPreviewProduct(product('200'));h.render();h.view.addonPanel.props.onDraftChange();
  h.view.addonPanel.props.onPreviewItem(preview('300'));h.render();await h.respond(0,'200');
  assert.equal(h.view.addonPanel.props.preset,null);assert.equal(h.view.previewItem.itemId,'300');assert.equal(h.memory.writes,0);h.unmount();
});

test('A selected preview coupon carries its short retention deadline into the worker after paging',()=>{
  const h=harness();h.pages.set('walmart-200:1',page([row('coupon-a','200')],1,2));h.pages.set('walmart-200:2',page([row('coupon-b','200')],2,2));
  h.view.addonPanel.props.onPreviewItem(preview('200'));h.render();h.view.onToggleOffer('coupon-a');h.render();const latestAllowed=Date.now()+30000;
  h.click(h.view.library,'More preview matches');
  const selected=h.view.addonPanel.props.offers.find(offer=>offer.id==='coupon-a');assert(selected);assert(selected.validUntil<=latestAllowed,'worker deadline must be the retained selection deadline, not the old response TTL');h.unmount();
});

test('Changing basket item IDs resets coupon page while keeping the current identity query',()=>{
  const h=harness();h.pages.set('walmart-100:1',page([row('basket-a','100')],1,2));h.pages.set('walmart-100:2',page([row('basket-b','100')],2,2));h.render();
  h.click(h.view.library,'More matches');assert(h.couponRequests.some(request=>request.key==='walmart-100:2'&&request.enabled));
  h.view.onAddManual({title:'Second product',unitPriceCents:100,quantity:1,productUrl:'200'});h.render();
  assert(h.couponRequests.some(request=>request.key==='walmart-100,walmart-200:1'&&request.enabled));assert(!h.couponRequests.some(request=>request.key==='walmart-100,walmart-200:2'&&request.enabled));h.unmount();
});

test('A late product response after Clear cannot revive its preview',async()=>{
  const h=harness();h.view.onPreviewProduct(product('200'));h.render();
  h.click(h.view.basketTools,'Clear basket');h.click(h.view.basketTools,'Yes, clear basket');
  assert.equal(h.fetches[0].options.signal.aborted,true);await h.respond(0,'200');
  assert.equal(h.view.addonPanel.props.preset,null);assert.equal(h.view.items.length,0);h.unmount();
});

test('Add rejects a basket that changed after the comparison without partial mutation',()=>{
  const h=harness(),old=h.view.addonPanel.props,basis=old.basketBasis;
  h.view.onAddManual({title:'Another manual line',unitPriceCents:100,quantity:1});h.render();const current=h.memory.raw;
  assert.throws(()=>old.onAdd(preview('200'),basis),/basket changed/i);assert.equal(h.memory.raw,current);assert.equal(h.render().items.length,2);h.unmount();
});

test('One explicit current Add appends exactly once and repeats cannot use the old basis',()=>{
  const h=harness(),request=h.view.addonPanel.props;request.onAdd(preview('200'),request.basketBasis);h.render();
  assert.equal(h.view.items.length,2);assert.equal(h.view.items[1].itemId,'200');assert.equal(h.view.items[1].origin,'manual');
  assert.throws(()=>request.onAdd(preview('200'),request.basketBasis),/basket changed/i);assert.equal(h.render().items.length,2);h.unmount();
});

test('A former basket coupon does not duplicate the same preview-source offer',()=>{
  const h=harness([item('100'),item('200')]),shared=row('coupon-shared','200');h.pages.set('walmart-100,walmart-200:1',page([shared],1,2));h.render();
  h.view.onToggleOffer('coupon-shared');h.render();h.view.onRemoveItem('line-200');h.render();
  h.pages.set('walmart-200:1',page([shared]));h.view.addonPanel.props.onPreviewItem(preview('200'));h.render();
  assert.equal(h.view.offers.filter(offer=>offer.id==='coupon-shared').length,1,'one source offer ID must never enter the worker twice');h.unmount();
});
