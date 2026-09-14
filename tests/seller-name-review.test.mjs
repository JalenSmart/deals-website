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

test('matching choices expose source-supplied seller names for otherwise identical products',()=>{
 const h=harness(),stamp=new Date().toISOString();
 const products=[['a','Walmart'],['b','Marketplace Beauty LLC']].map(([id,sellerName])=>({id:'wm1_'+id.repeat(64),title:'Identical product 12 oz',priceCents:500,checkedAt:stamp,listing:{sellerId:id.repeat(32),sellerName,condition:'new'}}));
 const tree=h.SavedProductSearch(searchProps({products,matchingTitle:'Requested product'}));
 const choices=[...nodes(tree)].filter(node=>node.type==='li');
 assert.equal(choices.length,2);
 assert.match(words(choices[0]),/Walmart/,'seller name must be available on this product choice');
 assert.match(words(choices[1]),/Marketplace Beauty LLC/,'different seller must be named rather than only an opaque ID');
});


