import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.SITE_DIR||fileURLToPath(new URL('../',import.meta.url)),source=process.env.CART_PROVENANCE_SOURCE||site;
const require=createRequire(path.join(site,'package.json')),ts=require('typescript');
const shared=await import(pathToFileURL(path.join(site,'tests/v25-ux-harness.mjs')).href);
const {reactHarness,fakeClock,deferred,find,textOf}=shared;
const load=(name,root=source)=>import(pathToFileURL(path.join(root,'lib',name+'.ts')).href);
const state=await load('cart-state'),provenance=await load('addon-provenance'),addon=await load('addon-draft'),selection=await load('product-selection',site),estimates=await load('addon-estimates',site);
const NOW=Date.parse('2026-09-13T12:00:00Z'),scope='wm1_'+'a'.repeat(64),q={condition:'used',membershipRequired:true,priceContext:'source-location',sourceLocation:{postalCode:'01001'}};
const observed=(patch={})=>({id:scope,retailerId:'walmart',itemId:'123',sellerId:'seller-A',sellerName:'Example seller',variantId:'blue',listingOfferId:'offer-A',title:'Saved monitor',productUrl:'https://www.walmart.com/ip/123',priceCents:5000,originalPriceCents:7000,currency:'USD',availability:'unknown',checkedAt:new Date(NOW-60000).toISOString(),validUntil:NOW+60000,...q,...patch});
function compile(file,deps={},globals={}){const code=ts.transpileModule(fs.readFileSync(path.join(source,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;const exports={};Function('require','exports',...Object.keys(globals),code)(key=>key==='react/jsx-runtime'?shared.jsxRuntime:Object.hasOwn(deps,key)?deps[key]:(()=>{throw Error('Unmapped '+key);})(),exports,...Object.values(globals));return exports;}
const modules={'../lib/cart-state':state,'../lib/product-selection':selection,'../lib/addon-provenance':provenance};
for(const name of ['cart-offers','shopping-list-import','cart-product-match','source-offer-retention','cart-edit'])modules['../lib/'+name]=await load(name,site);
function parent(){const h=reactHarness(),clock=fakeClock(),fetches=[];let time=NOW,raw=null,uuid=0;
 const storage={getItem:()=>raw,setItem:(_key,value)=>{raw=value;},removeItem:()=>{raw=null;}};
 class FixedDate extends Date{static now(){return time;}}
 const deps={...modules,'../lib/cart-state':{...state,normalize:value=>state.normalize(value,{now:time}),createStorageAdapter:port=>state.createStorageAdapter(port,{now:time})},react:h.react,'lucide-react':new Proxy({},{get:(_target,key)=>key}),'./walmart-cart-planner':{default:'Planner'},'./publisher-shelf':{default:'PublisherShelf'},'./coupon-library':{default:'Library'},'./cart-addon-planner':{default:'Addon'},'./use-observed-products':{useObservedProducts:()=>({results:[],data:null,error:'',loading:false,pending:false,loadingMore:false,refresh(){},loadMore(){}})},'./use-coupon-feed':{useCouponFeed:()=>({data:null,error:'',loading:false})},'./use-cart-calculator':{useCartCalculator:()=>({result:null,dirty:true,calculating:false,error:'',calculate(){}})}};
 const module=compile('app/coupons-page.tsx',deps,{...clock.globals,Date:FixedDate,window:{localStorage:storage,addEventListener(){},removeEventListener(){}},localStorage:storage,document:{documentElement:{dataset:{theme:'dark'}}},crypto:{randomUUID:()=>`token-${++uuid}`},fetch:(url,options)=>{const request={url,options,...deferred()};fetches.push(request);return request.promise;}});h.render(()=>module.default());
 return{h,get props(){return h.view.props;},get saved(){return raw?JSON.parse(raw):null;},at:value=>{time=value;},async preview(row=observed()){h.view.props.onPreviewProduct({...row,listing:row});fetches.at(-1).resolve(new Response(JSON.stringify({product:row}),{status:200,headers:{'Content-Type':'application/json'}}));await h.settle();await h.settle();return h.view.props.addonPanel.props.preset;},unmount:()=>h.unmount()};
}
const itemFor=(p,patch={})=>addon.addonItem({title:p.item.title,price:String(p.item.unitPriceCents/100),quantity:'1',product:p.productUrl,...patch},'preview-item',p);
test('actual parent stores unchanged accepted preview as sourced, with original timestamp and false price verification',async()=>{
 const f=parent(),p=await f.preview(),panel=f.props.addonPanel.props;assert.equal(p.checkedAt,observed().checkedAt);panel.onAdd(itemFor(p),panel.basketBasis,p.token);f.h.render();assert.equal(f.saved.items[0].entrySource,'catalog');assert.equal(f.saved.items[0].checkedAt,p.checkedAt);assert.equal(f.props.items[0].origin,'saved');assert.equal(f.props.items[0].priceVerified,false);assert.deepEqual(f.props.items[0].priceConditions,q);f.unmount();
});
test('actual parent uses current preset ref even when an old acceptance callback retained the same basket basis',async()=>{
 const f=parent(),oldPreset=await f.preview(),old=f.props.addonPanel.props;const fresh=await f.preview();assert.notEqual(oldPreset.token,fresh.token);old.onAdd(itemFor(oldPreset),old.basketBasis,oldPreset.token);f.h.render();assert.equal(f.saved.items[0].entrySource,'manual');assert.equal(f.saved.items[0].checkedAt,null);f.unmount();
});
test('actual acceptance uses current wall time, not the previous render time',async()=>{
 const f=parent(),p=await f.preview(),panel=f.props.addonPanel.props;f.at(p.validUntil);panel.onAdd(itemFor(p),panel.basketBasis,p.token);f.h.render();assert.equal(f.saved.items[0].entrySource,'manual');assert.equal(f.saved.items[0].checkedAt,null);f.unmount();
});
test('actual parent does not treat coupon listing scope or an absent token as saved price provenance',async()=>{
 const f=parent(),p=await f.preview(),panel=f.props.addonPanel.props;panel.onAdd(itemFor(p),panel.basketBasis);f.h.render();assert.equal(f.saved.items[0].entrySource,'manual');assert.equal(f.props.items[0].catalogListingId,scope);assert.deepEqual(f.props.items[0].priceConditions,q);f.unmount();
});
function child(preset){const h=reactHarness(),accepted=[];let currentPreset=preset;
 const props=()=>({items:[{key:'baseline',title:'Needed item',quantity:1,unitPriceCents:10000,priceVerified:false}],offers:[],channel:'shipping',now:NOW,basketBasis:'unchanged',preset:currentPreset,onDraftChange(){},onPreviewItem(){},onAdd:(...args)=>accepted.push(args),onCopy(){}});
 const module=compile('app/cart-addon-planner.tsx',{react:h.react,'lucide-react':new Proxy({},{get:(_target,key)=>key}),'../lib/addon-draft':addon,'./cart-price-conditions':{default:'Conditions'},'./use-addon-calculator':{useAddonCalculator:(input,now)=>({result:input?estimates.compareAddonEstimate({...input.baseline,now:new Date(now).toISOString()},input.addon):null,isCurrent:()=>true,calculate(){},calculating:false,error:''})}},{crypto:{randomUUID:()=> 'child-preview-key'}});h.render(()=>module.default(props()));
 const input=label=>find(h.view,node=>node.type==='input'&&(node.props['aria-label']===label||node.props.placeholder===label));
 return{h,accepted,change(label,value){input(label).props.onChange({target:{value}});h.render();},replace(p){currentPreset=p;h.render();},accept(){const button=find(h.view,node=>node.type==='button'&&textOf(node).includes('Add preview item to basket'));assert.ok(button);button.props.onClick();h.render();},unmount:()=>h.unmount()};
}
const childPreset=()=>({token:'child-current-token',checkedAt:observed().checkedAt,validUntil:NOW+60000,productUrl:observed().productUrl,item:{key:'observed',title:'Saved monitor',quantity:1,unitPriceCents:5000,itemId:'123',sellerId:'seller-A',variantId:'blue',listingOfferId:'offer-A',catalogListingId:scope,priceConditions:q,priceVerified:false}});
test('actual child forwards active token after only quantity changes',()=>{const p=childPreset(),f=child(p);f.change('Preview quantity','2');f.accept();assert.equal(f.accepted[0][2],p.token);assert.equal(f.accepted[0][0].quantity,2);assert.equal(f.accepted[0][0].priceVerified,false);f.unmount();});
test('actual child revokes provenance after price edit even when typed back to source price',()=>{const f=child(childPreset());f.change('Preview unit price in dollars','45');f.change('Preview unit price in dollars','50');f.accept();assert.equal(f.accepted[0][2],null);assert.equal(f.accepted[0][0].catalogListingId,scope);assert.deepEqual(f.accepted[0][0].priceConditions,q);f.unmount();});
test('actual child clears token and product scope for name or product edits',()=>{for(const [label,value] of [['Something you would actually use','New name'],['Match product-specific coupons','456']]){const f=child(childPreset());f.change(label,value);f.accept();assert.equal(f.accepted[0][2],null);assert.equal(f.accepted[0][0].catalogListingId,undefined);assert.equal(f.accepted[0][0].priceConditions,undefined);f.unmount();}});
test('actual child replaces the token and resets edit revocation only on a newly loaded preset',()=>{const p=childPreset(),f=child(p);f.change('Preview unit price in dollars','45');const next={...p,token:'replacement-token'};f.replace(next);f.accept();assert.equal(f.accepted[0][2],next.token);assert.equal(f.accepted[0][0].unitPriceCents,5000);f.unmount();});
