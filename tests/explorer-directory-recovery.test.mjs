import test from 'node:test';
import assert from 'node:assert/strict';
import {compile as compileModule,reactHarness,fakeClock,browser,find,nodes,textOf} from './v25-ux-harness.mjs';
const compile=(file,dependencies={},globals={})=>compileModule(file,{'./use-retailer-promotions':{useRetailerPromotions:()=>({data:{rows:[]},loading:false,error:''})},'../lib/retailer-promotions':{currentPromotion:()=>false},...dependencies},globals);
const catalog=compile('lib/catalog.ts'),stores=compile('lib/stores.ts');
const filterModule=compile('lib/explorer-filters.ts',{'./catalog':catalog});
const links=compile('lib/deal-links.ts'),freshness=compile('lib/deal-freshness.ts');
const qualifierModule=compile('app/offer-qualifiers.tsx',{'../lib/giveaway-labels':compile('lib/giveaway-labels.ts')});
const icons=new Proxy({},{get:(_target,key)=>String(key)});
const baseSummary={totalCurrent:20,categories:[],retailers:[{id:'amazon',name:'Amazon',count:20}],localZipCounts:[],sources:[],updatedAt:'',scanning:false};
const rowFor=(view,name)=>find(view,node=>node.props?.className==='directory-row'&&[...nodes(node)].some(child=>child.type==='strong'&&textOf(child)===name));
function directory(props){
  const h=reactHarness(),module=compile('app/store-directory.tsx',{'react':h.react,'lucide-react':icons,'./modal':{default:'Modal'},'../lib/stores':stores});
  h.render(()=>module.default(props));return h;
}
function explorer(start='https://example.test/',detail={deal:null,history:null,loading:false,error:'',retry(){}}){
  const h=reactHarness(),clock=fakeClock(),b=browser(start),feedQueries=[];
  const globals={...b.globals,...clock.globals,fetch:async()=>({json:async()=>({account:null})})};
  const filterHook=compile('app/use-explorer-filters.ts',{'react':h.react,'../lib/explorer-filters':filterModule},globals);
  const feed={data:{summary:baseSummary,totalMatching:0,highlights:[]},results:[],loading:false,pending:false,loadingMore:false,error:null,refresh(){},loadMore(){},read(){return this;}};
  const dependencies={
    '../lib/account-request':{accountRequest:async()=>({configured:true,account:null})},
    'react':h.react,'lucide-react':icons,'./offer-qualifiers':qualifierModule,'./use-explorer-filters':filterHook,'../lib/explorer-filters':filterModule,'../lib/catalog':catalog,'../lib/stores':stores,
    '../lib/deal-links':links,'../lib/deal-freshness':freshness,'../lib/product-search':{productLinkKey:()=>null},
    './use-saved-finds':{useSavedFinds:()=>({state:{items:[]}})},'./use-paged-feed':{usePagedFeed:(query,enabled)=>{feedQueries.push({query,enabled});return feed;}},
    './use-deal-detail':{useDealDetail:()=>detail},'./use-deal-tools':{useDealTools(){}},'../lib/deal-tool-results':{projectDealToolResults(){}},'../lib/images':{imageCandidates:()=>[]},'./product-photo':{ProductPhoto:'ProductPhoto'},'./shopping-filter-panel':{ShoppingFilterPanel:'ShoppingFilterPanel',ProductShoppingDetails:'ProductShoppingDetails'},
  };
  for(const name of['account-setup','nearby-stores','store-directory','alert-setup','modal','spotlight-carousel','coupon-breakdown','deal-share','price-history','site-info-links','filter-share','source-freshness','saved-finds','offer-identity'])dependencies['./'+name]={default:name==='store-directory'?'StoreDirectory':name==='modal'?'Modal':name,SaveFindButton:'SaveFindButton'};
  const component=compile('app/deal-explorer.tsx',dependencies,globals);
  h.render(()=>component.default());
  return{h,b,clock,feedQueries,get view(){return h.view;},render:()=>h.render(),setDetail(value){detail=value;return h.render();},unmount:()=>h.unmount()};
}
test('The actual StoreDirectory distinguishes failed collection, empty live, pending and disconnected sources',()=>{
  const summary={...baseSummary,retailers:[],sources:[{id:'amazon',state:'error'},{id:'walmart',state:'live'},{id:'bestbuy',state:'pending'},{id:'newegg',state:'needs-key'}]};
  const h=directory({summary,onSelect(){},onClose(){}});
  assert.match(textOf(rowFor(h.view,'Amazon')),/Collection temporarily unavailable/);
  assert.match(textOf(rowFor(h.view,'Walmart')),/No current offers right now/);
  assert.match(textOf(rowFor(h.view,'Best Buy')),/Waiting for the first successful check/);
  assert.match(textOf(rowFor(h.view,'Newegg')),/Deal feed connection needed/);
  assert.match(textOf(rowFor(h.view,'Target')),/Store link only/);
  assert.equal(find(rowFor(h.view,'Amazon'),node=>node.type==='button'),undefined);h.unmount();
});
test('Retained offers remain browsable with an explicit failed-latest-check label',()=>{
  const calls=[],summary={...baseSummary,sources:[{id:'amazon',state:'error'}]};
  const h=directory({summary,onSelect:id=>calls.push(['select',id]),onClose:()=>calls.push(['close'])});
  const row=rowFor(h.view,'Amazon');assert.match(textOf(row),/20 saved offers · latest check unavailable/);assert.doesNotMatch(textOf(row),/20 current offers/);
  find(row,node=>node.type==='button').props.onClick();assert.deepEqual(calls,[['select','amazon'],['close']]);h.unmount();
});
test('Connected current offers retain an accurate count and directory name search is case insensitive',()=>{
  const h=directory({summary:{...baseSummary,sources:[{id:'amazon',state:'live'}]},onSelect(){},onClose(){}});
  assert.match(textOf(rowFor(h.view,'Amazon')),/20 current offers/);
  find(h.view,node=>node.props?.['aria-label']==='Search stores').props.onChange({target:{value:'AMAZ'}});h.render();assert.equal([...nodes(h.view)].filter(node=>node.props?.className==='directory-row').length,1);assert.ok(rowFor(h.view,'Amazon'));h.unmount();
});
test('Actual Explorer → Directory → filter hook browsing clears every restrictive filter and preserves selected-deal URL state',()=>{
  const h=explorer('https://example.test/?q=OLED&category=gaming&retailer=walmart&condition=used&sort=price-desc&maxPrice=5&minDiscount=75&includeCoupons=false&sourceZip=01001&priceContext=source-location&deal=amazon%3AA');
  assert.equal(h.feedQueries.at(-1).query.sourceZip,'01001');assert.equal(h.feedQueries.at(-1).query.maxPrice,5);
  find(h.view,node=>node.props?.['aria-label']==='Browse all 1 stores with offers').props.onClick();h.render();
  const directoryNode=find(h.view,node=>node.type==='StoreDirectory');assert.ok(directoryNode);
  const d=directory(directoryNode.props);find(d.view,node=>node.props?.['aria-label']==='Browse Amazon deals').props.onClick();h.render();
  const query=JSON.parse(JSON.stringify(h.feedQueries.at(-1).query));
  assert.deepEqual(query,{query:'',category:'all',retailer:'amazon',sort:'best',condition:'all',maxPrice:null,minDiscount:0,includeCoupons:true,sourceZip:null,priceContext:'all'});
  const params=new URL(h.b.location.href).searchParams;assert.equal(params.get('retailer'),'amazon');assert.equal(params.get('deal'),'amazon:A');
  for(const key of['q','category','condition','sort','maxPrice','minDiscount','includeCoupons','sourceZip','priceContext'])assert.equal(params.has(key),false,key);
  assert.equal(find(h.view,node=>node.type==='StoreDirectory'),undefined);assert.deepEqual(h.b.writes.at(-1).state,{framework:'preserved'});assert.ok(h.b.scrolls.length>0);d.unmount();h.unmount();
});
test('Temporary detail failure has its own headline and a working retry action, without claiming absence',()=>{
  let retries=0;const h=explorer('https://example.test/?deal=amazon%3AA',{deal:null,history:null,loading:false,error:'This check took too long. Try again.',retry(){retries++;}});
  const modal=find(h.view,node=>node.type==='Modal'&&node.props.title==='Unable to check offer');assert.ok(modal);assert.match(textOf(modal),/We could not check this offer\./);assert.doesNotMatch(textOf(modal),/may have ended|not available in the current feed/);
  find(modal,node=>node.type==='button'&&textOf(node)==='Retry check').props.onClick();assert.equal(retries,1);
  h.setDetail({deal:null,history:null,loading:true,error:'',retry(){}});assert.ok(find(h.view,node=>node.type==='Modal'&&node.props.title==='Checking offer'));assert.equal(find(h.view,node=>node.type==='Modal'&&node.props.title==='Unable to check offer'),undefined);h.unmount();
});

test('Main store navigation opens the searchable directory without switching the active retailer',()=>{
  const h=explorer('https://example.test/?retailer=amazon&deal=amazon%3AA');
  find(h.view,node=>node.type==='button'&&textOf(node).includes('Browse all stores')).props.onClick();h.render();
  assert.ok(find(h.view,node=>node.type==='StoreDirectory'));assert.equal(new URL(h.b.location.href).searchParams.get('retailer'),'amazon');
  assert.equal(new URL(h.b.location.href).searchParams.get('deal'),'amazon:A');h.unmount();
});

test('Collapsed-filter chips remove only the selected constraint and preserve the offer link',()=>{
  const h=explorer('https://example.test/?q=OLED&retailer=amazon&condition=used&maxPrice=100&priceContext=source-location&sourceZip=01001&includeCoupons=false&deal=amazon%3AA');
  assert.equal(find(h.view,node=>node.props?.className==='expanded-filters'),undefined);
  assert.ok(find(h.view,node=>node.props?.['aria-label']==='Active filters'));
  find(h.view,node=>node.props?.['aria-label']==='Remove filter: Used / Like New').props.onClick();h.render();
  let params=new URL(h.b.location.href).searchParams;assert.equal(params.has('condition'),false);
  for(const [key,value] of Object.entries({q:'OLED',retailer:'amazon',maxPrice:'100',sourceZip:'01001',priceContext:'source-location',includeCoupons:'false',deal:'amazon:A'}))assert.equal(params.get(key),value,key);
  find(h.view,node=>node.type==='button'&&textOf(node)==='Clear all').props.onClick();h.render();
  params=new URL(h.b.location.href).searchParams;assert.deepEqual([...params.entries()],[['deal','amazon:A']]);
  assert.equal(find(h.view,node=>node.props?.['aria-label']==='Active filters'),undefined);h.unmount();
});
test('Confirmed absence uses the unavailable explanation, and Browse closes the deep link while preserving filters',()=>{
  const h=explorer('https://example.test/?deal=amazon%3AA&retailer=amazon',{deal:null,history:null,loading:false,error:'',retry(){throw Error('Should not retry');}});
  const modal=find(h.view,node=>node.type==='Modal'&&node.props.title==='Offer unavailable');assert.ok(modal);assert.match(textOf(modal),/not available in the current feed/);assert.equal(find(modal,node=>node.type==='button'&&textOf(node)==='Retry check'),undefined);
  find(modal,node=>node.type==='button'&&textOf(node)==='Browse current offers').props.onClick();h.render();assert.equal(new URL(h.b.location.href).searchParams.has('deal'),false);assert.equal(new URL(h.b.location.href).searchParams.get('retailer'),'amazon');assert.equal(find(h.view,node=>node.type==='Modal'),undefined);h.unmount();
});
test('A refresh error alongside a valid retained offer displays the actual deal plus a saved-data warning',()=>{
  const deal={id:'amazon:A',title:'Retained offer',retailer:'Amazon',retailerId:'amazon',source:'amazon',category:'electronics',condition:'new',availability:'unknown',price:10,originalPrice:null,discount:null,currency:'USD',firstSeen:'2026-09-13T12:00:00Z',lastChecked:'2026-09-13T12:00:00Z',availableAt:null,endsAt:null,reference:'',note:null};
  const h=explorer('https://example.test/?deal=amazon%3AA',{deal,history:{points:[]},loading:false,error:'Temporary failure',retry(){}});
  const modal=find(h.view,node=>node.type==='Modal'&&node.props.title===deal.title);assert.ok(modal);assert.match(textOf(modal),/Showing the last saved offer and history/);assert.equal(find(h.view,node=>node.type==='Modal'&&node.props.title==='Unable to check offer'),undefined);h.unmount();
});
