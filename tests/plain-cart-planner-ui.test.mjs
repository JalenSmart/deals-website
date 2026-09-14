import test from 'node:test';
import assert from 'node:assert/strict';
import {load,read,transpile} from './plain-cart-harness.mjs';
const jsx=(type,props,key)=>({type,props:props||{},key});
const words=n=>Array.isArray(n)?n.map(words).join(''):typeof n==='string'?n:typeof n==='number'?String(n):n&&typeof n==='object'?words(n.props?.children):'';
function* nodes(n){if(Array.isArray(n)){for(const c of n)yield* nodes(c);}else if(n&&typeof n==='object'){yield n;yield* nodes(n.props?.children);}}
const find=(n,p)=>[...nodes(n)].find(p);
function harness(){const deps={react:{useState:x=>[x,()=>{}],useRef:x=>({current:x})},'react/jsx-runtime':{jsx,jsxs:jsx},'lucide-react':new Proxy({},{get:(_,k)=>k}),'../lib/cart-state':load('lib/cart-state.ts'),'../lib/cart-price-conditions':load('lib/cart-price-conditions.ts'),'./cart-import':{default:'CartImport'},'./cart-price-conditions':{default:'Conditions'},'./site-info-links':{default:'SiteInfoLinks'},'./manual-coupon-form':{default:'ManualCouponForm'}};const out={};Function('require','exports',transpile(read('app/walmart-cart-planner.tsx'))+'\nexports.__CartItemRow=CartItemRow;')(k=>{if(!(k in deps))throw Error(k);return deps[k];},out);return out;}
const props=(patch={})=>({items:[],channel:'any',now:new Date().toISOString(),result:null,dirty:true,calculating:false,search:'milk',products:[],productTotal:null,productsLoading:false,hasMoreProducts:false,offers:[],selectedOfferIds:[],onSearch(){},onSearchRetry(){},onProductsMore(){},onAddProduct(){},onImport(){},onAddManual(){},onUpdateItem(){},onRemoveItem(){},onChannel(){},onToggleOffer(){},onCopyCode(){},onCalculate(){},onAddOffer(){},onRemoveOffer(){},...patch});
const line=(key='a',patch={})=>({key,title:'Milk',quantity:1,unitPriceCents:null,priceVerified:false,origin:'manual',...patch});
const selected={id:'fixture',title:'Exact requested milk, one gallon',priceCents:400,checkedAt:new Date().toISOString()};
const searchProps=(patch={})=>({query:'milk',products:[],total:null,loading:false,hasMore:false,onQuery(){},onRetry(){},onMore(){},onAdd(){},atLimit:false,...patch});

test('empty or failed product search exposes an in-place report action with accurate basket limitations',()=>{
 for(const error of [undefined,'Collection unavailable']){
  let reports=0,adds=0;const h=harness(),tree=h.SavedProductSearch(searchProps({error,onBrowseReports:()=>reports++,onAdd:()=>adds++}));
  const button=find(tree,n=>n.type==='button'&&words(n).startsWith('Search Walmart deal reports'));assert(button);assert.equal(button.props.type,'button');button.props.onClick();assert.equal(reports,1);assert.equal(adds,0);assert.match(words(tree),/do not confirm an exact product, price or coupon match/);
 }
});

test('report fallback is absent while product search loads or shows matching products',()=>{
 const h=harness();for(const patch of [{loading:true},{products:[selected]}]){
  const tree=h.SavedProductSearch(searchProps({...patch,onBrowseReports(){}}));assert.equal(find(tree,n=>n.type==='button'&&words(n).startsWith('Search Walmart deal reports')),undefined);
 }
});

test('planner hands its report callback to product search even at full basket capacity',()=>{
 const h=harness(),callback=()=>{},tree=h.default(props({items:Array.from({length:50},(_,i)=>line('row-'+i)),onBrowseReports:callback}));
 assert.equal(find(tree,n=>n.type===h.SavedProductSearch).props.onBrowseReports,callback);
});

test('matching search names its target and exposes selection and cancel actions',()=>{
 const h=harness();let canceled=0,chosen;const tree=h.SavedProductSearch(searchProps({matchingTitle:'Requested milk',onCancelMatch:()=>canceled++,products:[selected],onAdd:p=>chosen=p}));assert.match(words(tree),/Choose a match for Requested milk/);assert.match(words(tree),/exact product, size and seller/);const match=find(tree,n=>n.type==='button'&&n.props['aria-label']==='Use '+selected.title+' for Requested milk');assert(match);assert.equal(words(match).includes('Use match'),true);match.props.onClick();assert.equal(chosen,selected);find(tree,n=>n.type==='button'&&words(n)==='Cancel matching').props.onClick();assert.equal(canceled,1);assert.equal(find(tree,n=>n.type==='input').props.id,'wcp-product-query');
});
test('missing saved data keeps unknown prices and does not present a fabricated match',()=>{
 const h=harness(),tree=h.SavedProductSearch(searchProps({matchingTitle:'Milk'}));assert.match(words(tree),/Keep this item with an unknown price/);assert.equal([...nodes(tree)].filter(n=>n.type==='button'&&n.props.className==='wcp-product-add').length,0);assert.doesNotMatch(words(tree),/free|100%/i);
});
test('matching existing row bypasses capacity disable and hides unrelated extra-item preview',()=>{
 const h=harness(),tree=h.default(props({items:Array.from({length:50},(_,i)=>line('row-'+i,{quantity:10})),matchingItem:{key:'row-0',title:'Milk'},onFindProduct(){},onPreviewProduct(){}}));const search=find(tree,n=>n.type===h.SavedProductSearch);assert.equal(search.props.atLimit,false);assert.equal(search.props.onPreview,undefined);const ordinary=h.default(props({items:Array.from({length:50},(_,i)=>line('row-'+i)),onPreviewProduct(){}}));assert.equal(find(ordinary,n=>n.type===h.SavedProductSearch).props.atLimit,true);
});
test('both unmatched and previously observed rows can select a current Walmart match',()=>{
 const h=harness(),keys=[],tree=h.default(props({items:[line('unknown'),line('id-only',{itemId:'123'}),line('observed',{itemId:'123',catalogListingId:'wm1_'+'a'.repeat(64)})],onFindProduct:key=>keys.push(key)}));const rows=[...nodes(tree)].filter(n=>n.type===h.__CartItemRow);assert.equal(rows.length,3);assert.equal(typeof rows[0].props.onFind,'function');assert.equal(typeof rows[1].props.onFind,'function');assert.equal(typeof rows[2].props.onFind,'function');rows[1].props.onFind();rows[2].props.onFind();assert.deepEqual(keys,['id-only','observed']);
});

test('an older catalog row exposes a recheck action without requiring manual price editing',()=>{
 const h=harness();let called=0;const tree=h.__CartItemRow({item:line('observed',{itemId:'123',catalogListingId:'wm1_'+'a'.repeat(64),unitPriceCents:500,checkedAt:'2026-08-01T00:00:00Z',origin:'saved'}),atUnitLimit:false,editing:false,onEdit(){},onCancel(){},onSave(){},onQuantity(){},onRemove(){},onFind:()=>called++});
 const recheck=find(tree,n=>n.type==='button'&&words(n)==='Recheck Walmart match');assert.ok(recheck);recheck.props.onClick();assert.equal(called,1);
});
test('unpriced row has a real matching button with a clear accessible label',()=>{
 const h=harness();let called=0;const tree=h.__CartItemRow({item:line(),atUnitLimit:false,editing:false,onEdit(){},onCancel(){},onSave(){},onQuantity(){},onRemove(){},onFind:()=>called++});assert.match(words(tree),/Price not matched/);const button=find(tree,n=>n.type==='button'&&words(n)==='Find Walmart match');assert(button);button.props.onClick();assert.equal(called,1);assert.doesNotMatch(words(tree),/\$0\.00/);
});
test('empty coupon state tells unresolved lists how to activate scoped matching',()=>{const h=harness(),tree=h.default(props({items:[line()]}));assert.match(words(tree),/Choose a Walmart match for your unmatched list items/);assert.match(words(tree),/Prices can stay unknown/);});

const informationalCardOffer=(patch={})=>({id:'terms',itemId:'123',catalogListingId:'wm1_'+'a'.repeat(64),title:'Fixture quantity offer',productTitle:'Fixture product',sourceUrl:'https://www.walmart.com/ip/123',sourceLabel:'Fixture source',requirements:['Minimum quantity: 2. Confirm eligibility.'],code:null,validUntil:Date.now()+60000,expiresAt:null,checkedAt:new Date().toISOString(),...patch});

test('informational coupon card exposes terms and source without a calculator selection action',()=>{
 const h=harness(),offer=informationalCardOffer(),tree=h.InformationalCouponCard({offer,onCopy(){}}),text=words(tree);
 assert.match(text,/Minimum quantity: 2/);assert.match(text,/not included in your calculated total/i);assert.match(text,/seller/i);assert.match(text,/eligibility/i);
 assert.equal([...nodes(tree)].filter(node=>node.type==='button').length,0);assert.equal([...nodes(tree)].filter(node=>node.type==='input').length,0);
 assert.equal(find(tree,node=>node.type==='a').props.href,offer.sourceUrl);
});

test('informational coupon code can be copied without selecting an estimate',()=>{
 const h=harness();let copies=0;const tree=h.InformationalCouponCard({offer:informationalCardOffer({code:'FIXTURE'}),onCopy:()=>copies++});
 const buttons=[...nodes(tree)].filter(node=>node.type==='button');assert.equal(buttons.length,1);assert.match(buttons[0].props['aria-label'],/Copy coupon code FIXTURE/);buttons[0].props.onClick();assert.equal(copies,1);
});

test('planner counts informational matches and expires their cards exactly at the boundary',()=>{
 const h=harness(),until=Date.now()+5000,offer=informationalCardOffer({validUntil:until});
 const before=h.default(props({now:new Date(until-1).toISOString(),informationalCoupons:[offer]}));
 assert.equal([...nodes(before)].filter(node=>node.type===h.InformationalCouponCard).length,1);assert.doesNotMatch(words(before),/No current coupon matches/);assert.match(words(before),/1 match/);
 const after=h.default(props({now:new Date(until).toISOString(),informationalCoupons:[offer]}));assert.equal([...nodes(after)].filter(node=>node.type===h.InformationalCouponCard).length,0);assert.match(words(after),/No current coupon matches/);
});
