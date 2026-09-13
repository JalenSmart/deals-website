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

test('matching search names its target and exposes selection and cancel actions',()=>{
 const h=harness();let canceled=0,chosen;const tree=h.SavedProductSearch(searchProps({matchingTitle:'Requested milk',onCancelMatch:()=>canceled++,products:[selected],onAdd:p=>chosen=p}));assert.match(words(tree),/Choose a match for Requested milk/);assert.match(words(tree),/exact product, size and seller/);const match=find(tree,n=>n.type==='button'&&n.props['aria-label']==='Use '+selected.title+' for Requested milk');assert(match);assert.equal(words(match).includes('Use match'),true);match.props.onClick();assert.equal(chosen,selected);find(tree,n=>n.type==='button'&&words(n)==='Cancel matching').props.onClick();assert.equal(canceled,1);assert.equal(find(tree,n=>n.type==='input').props.id,'wcp-product-query');
});
test('missing saved data keeps unknown prices and does not present a fabricated match',()=>{
 const h=harness(),tree=h.SavedProductSearch(searchProps({matchingTitle:'Milk'}));assert.match(words(tree),/Keep this item with an unknown price/);assert.equal([...nodes(tree)].filter(n=>n.type==='button'&&n.props.className==='wcp-product-add').length,0);assert.doesNotMatch(words(tree),/free|100%/i);
});
test('matching existing row bypasses capacity disable and hides unrelated extra-item preview',()=>{
 const h=harness(),tree=h.default(props({items:Array.from({length:50},(_,i)=>line('row-'+i,{quantity:10})),matchingItem:{key:'row-0',title:'Milk'},onFindProduct(){},onPreviewProduct(){}}));const search=find(tree,n=>n.type===h.SavedProductSearch);assert.equal(search.props.atLimit,false);assert.equal(search.props.onPreview,undefined);const ordinary=h.default(props({items:Array.from({length:50},(_,i)=>line('row-'+i)),onPreviewProduct(){}}));assert.equal(find(ordinary,n=>n.type===h.SavedProductSearch).props.atLimit,true);
});
test('only rows without an exact catalog listing offer Find Walmart match',()=>{
 const h=harness(),keys=[],tree=h.default(props({items:[line('unknown'),line('id-only',{itemId:'123'}),line('observed',{itemId:'123',catalogListingId:'wm1_'+'a'.repeat(64)})],onFindProduct:key=>keys.push(key)}));const rows=[...nodes(tree)].filter(n=>n.type===h.__CartItemRow);assert.equal(rows.length,3);assert.equal(typeof rows[0].props.onFind,'function');assert.equal(typeof rows[1].props.onFind,'function');assert.equal(rows[2].props.onFind,undefined);rows[1].props.onFind();assert.deepEqual(keys,['id-only']);
});
test('unpriced row has a real matching button with a clear accessible label',()=>{
 const h=harness();let called=0;const tree=h.__CartItemRow({item:line(),atUnitLimit:false,editing:false,onEdit(){},onCancel(){},onSave(){},onQuantity(){},onRemove(){},onFind:()=>called++});assert.match(words(tree),/Price not matched/);const button=find(tree,n=>n.type==='button'&&words(n)==='Find Walmart match');assert(button);button.props.onClick();assert.equal(called,1);assert.doesNotMatch(words(tree),/\$0\.00/);
});
test('empty coupon state tells unresolved lists how to activate scoped matching',()=>{const h=harness(),tree=h.default(props({items:[line()]}));assert.match(words(tree),/Choose a Walmart match for your unmatched list items/);assert.match(words(tree),/Prices can stay unknown/);});
