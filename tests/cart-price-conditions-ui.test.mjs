import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.SITE_DIR||fileURLToPath(new URL('../',import.meta.url)),source=process.env.CART_CONDITIONS_SOURCE||site;
const require=createRequire(path.join(site,'package.json')),ts=require('typescript');
const shared=await import(pathToFileURL(path.join(site,'tests/v25-ux-harness.mjs')).href);
const {reactHarness,fakeClock,deferred,find,textOf}=shared;
const get=async name=>import(pathToFileURL(path.join(source,'lib',name+'.ts')).href);
const state=await get('cart-state'),selection=await get('product-selection'),conditions=await get('cart-price-conditions');
const modules={'../lib/cart-state':state,'../lib/product-selection':selection};
for(const name of ['cart-offers','shopping-list-import','cart-product-match','source-offer-retention'])modules['../lib/'+name]=await import(pathToFileURL(path.join(site,'lib',name+'.ts')).href);
modules['../lib/cart-edit']=await get('cart-edit');
modules['../lib/addon-provenance']=await get('addon-provenance');
const NOW=Date.parse('2026-09-13T12:00:00Z'),id='wm1_'+'a'.repeat(64),q={condition:'used',membershipRequired:true,priceContext:'source-location',sourceLocation:{postalCode:'01001',city:'Agawam',state:'MA',storeId:'100'}};
const observed=()=>({id,retailerId:'walmart',itemId:'123',sellerId:'seller-A',sellerName:'Example seller',variantId:'blue',listingOfferId:'offer-A',title:'Example television',productUrl:'https://www.walmart.com/ip/123',priceCents:5000,originalPriceCents:7000,currency:'USD',availability:'unknown',checkedAt:new Date(NOW-1000).toISOString(),validUntil:NOW+60000,...q});
function compile(file,deps={},globals={}){const code=ts.transpileModule(fs.readFileSync(path.join(source,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;const exports={};Function('require','exports',...Object.keys(globals),code)(key=>key==='react/jsx-runtime'?shared.jsxRuntime:Object.hasOwn(deps,key)?deps[key]:(()=>{throw new Error('Unmapped '+key);})(),exports,...Object.values(globals));return exports;}
function harness(initial=[]){const h=reactHarness(),clock=fakeClock(),fetches=[];let raw=JSON.stringify({...state.emptyCart(),items:initial}),uuid=0;
 const storage={getItem:()=>raw,setItem:(_key,value)=>{raw=value;},removeItem:()=>{raw=null;}};
 class FixedDate extends Date{static now(){return NOW;}}
 const dependencies={...modules,'../lib/cart-state':{...state,normalize:value=>state.normalize(value,{now:NOW}),createStorageAdapter:port=>state.createStorageAdapter(port,{now:NOW})},react:h.react,'lucide-react':new Proxy({},{get:(_t,key)=>key}),'./walmart-cart-planner':{default:'Planner'},'./publisher-shelf':{default:'PublisherShelf'},'./coupon-library':{default:'Library'},'./cart-addon-planner':{default:'Addon'},'./use-observed-products':{useObservedProducts:()=>({results:[],data:null,error:'',loading:false,pending:false,loadingMore:false,refresh(){},loadMore(){}})},'./use-coupon-feed':{useCouponFeed:()=>({data:null,error:'',loading:false})},'./use-cart-calculator':{useCartCalculator:()=>({result:null,dirty:true,calculating:false,error:'',calculate(){}})}};
 const module=compile('app/coupons-page.tsx',dependencies,{...clock.globals,Date:FixedDate,window:{localStorage:storage,addEventListener(){},removeEventListener(){}},localStorage:storage,document:{documentElement:{dataset:{theme:'dark'}}},crypto:{randomUUID:()=>`test-${++uuid}`},fetch:(url,options)=>{const request={url,options,...deferred()};fetches.push(request);return request.promise;}});h.render(()=>module.default());
 return{h,fetches,get props(){return h.view.props;},get raw(){return raw;},async reply(){fetches.at(-1).resolve({ok:true,json:async()=>({product:observed()})});await h.settle();await h.settle();},unmount:()=>h.unmount()};
}
test('actual CouponsPage preserves saved conditions into the basket and browser storage',async()=>{
 const f=harness();f.props.onAddProduct({...observed(),listing:observed()});await f.reply();assert.deepEqual(f.props.items[0].priceConditions,q);assert.deepEqual(JSON.parse(f.raw).items[0].priceConditions,q);assert.equal(f.props.items[0].catalogListingId,id);f.unmount();
});
test('actual product preview and acceptance retain conditions through the full parent flow',async()=>{
 const f=harness();f.props.onPreviewProduct({...observed(),listing:observed()});await f.reply();const preset=f.props.addonPanel.props.preset;assert.deepEqual(preset.item.priceConditions,q);const addon=await get('addon-draft');const item=addon.addonItem({title:preset.item.title,price:'50',quantity:'1',product:'123'},'preview-extra',preset);f.props.addonPanel.props.onAdd(item,f.props.addonPanel.props.basketBasis);f.h.render();assert.deepEqual(f.props.items[0].priceConditions,q);assert.equal(f.props.items[0].catalogListingId,id);assert.deepEqual(JSON.parse(f.raw).items[0].priceConditions,q);f.unmount();
});
test('restored conditions are passed to both cart rows and extra-item calculation inputs',()=>{
 const line=selection.prepareProductLine(observed(),observed(),NOW,'stored-A'),f=harness([line]);assert.deepEqual(f.props.items[0].priceConditions,q);assert.deepEqual(f.props.addonPanel.props.items[0].priceConditions,q);f.unmount();
});
test('visible price-condition component retains membership, condition and source area without stock claims',()=>{
 const component=compile('app/cart-price-conditions.tsx',{'../lib/cart-price-conditions':conditions}).default;const view=component({value:q});assert.equal(view.props['aria-label'],'Saved price conditions');assert.match(textOf(view),/requires membership/);assert.match(textOf(view),/used condition/);assert.match(textOf(view),/01001/);assert.match(textOf(view),/Confirm the price and stock/);assert.equal(component({}),null);
});
