import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {compile,reactHarness,find,nodes,textOf} from './v25-ux-harness.mjs';
import * as promotions from '../lib/retailer-promotions.ts';
import {parseStaplesPromotions} from '../lib/staples-promotions.ts';
const NOW=Date.parse('2026-09-14T03:59:19.255Z');
const campaigns=parseStaplesPromotions(fs.readFileSync(new URL('./fixtures/staples-promotions.html',import.meta.url),'utf8'),NOW).entries;
const icons=new Proxy({},{get:(_,name)=>name});
function directory({products=0,reports=0,rows=[campaigns[0]],error='',loading=false}={}){
  const h=reactHarness(),sources=[{id:'staples',name:'Staples · Official coupons',state:'live',count:0,checkedAt:null,message:''}];
  if(reports)sources.push({id:'dealnews-staples',name:'Staples · DealNews',state:'live',count:products,reportCount:reports,checkedAt:null,message:''});
  const summary={totalCurrent:products,categories:[],retailers:products?[{id:'staples',name:'Staples',count:products}]:[],localZipCounts:[],sources,updatedAt:'',scanning:false};
  let now=NOW,official={data:{rows,stores:[{id:'staples',name:'Staples',count:999}]},error,loading,retry:()=>calls.push('retry')};const calls=[];
  const component=compile('app/store-directory.tsx',{react:h.react,'lucide-react':icons,'./modal':{default:'Modal'},'../lib/stores':{retailerDirectory:[{id:'staples',name:'Staples',url:'https://www.staples.com/',kind:'retailer'},{id:'amazon',name:'Amazon',url:'https://www.amazon.com/',kind:'retailer'}]},'./use-retailer-promotions':{useRetailerPromotions:(q,store)=>{assert.equal(q,'');assert.equal(store,'all');return official;}},'../lib/retailer-promotions':promotions});
  h.render(()=>component.default({summary,now,onClose:()=>calls.push('close'),onSelect:()=>calls.push('select')}));
  const row=()=>find(h.view,node=>node.props?.className==='directory-row'&&[...nodes(node)].some(child=>child.type==='strong'&&textOf(child)==='Staples'));
  return{h,calls,row,time:value=>{now=value;h.render();},state:patch=>{official={...official,...patch};h.render();}};
}

test('promotion-only stores count once and link directly to their official coupons',()=>{
  const s=directory();assert.match(textOf(s.h.view),/1 retailers with offers, coupons or publisher reports/);assert.match(textOf(s.row()),/1 official store offer/);assert.doesNotMatch(textOf(s.row()),/No current offers|999/);
  const link=find(s.row(),node=>node.props?.['aria-label']==='View official offers for Staples');assert.equal(link.props.href,'/coupons?store=staples#official-promotions-title');link.props.onClick();assert.deepEqual(s.calls,['close']);
  assert.equal(find(s.row(),node=>node.props?.['aria-label']==='Browse Staples deals'),undefined);s.h.unmount();
});

test('mixed directory counts preserve product, report and unique official campaign meanings',()=>{
  const s=directory({products:4,reports:7,rows:[campaigns[0],campaigns[0],campaigns[1]]});assert.match(textOf(s.row()),/4 available offers · 7 publisher reports \(4 priced\)/);assert.match(textOf(s.row()),/2 official store offers/);assert.match(textOf(s.h.view),/1 retailers with offers/);
  assert.equal(find(s.row(),node=>node.props?.['aria-label']==='View publisher reports for Staples').props.href,'/coupons?store=staples#store-offers');assert(find(s.row(),node=>node.props?.['aria-label']==='Browse Staples deals'));s.h.unmount();
});

test('same saved page loses expired coupons when only the parent clock changes',()=>{
  const s=directory();s.time(NOW+1800000);assert.doesNotMatch(textOf(s.row()),/1 official store offer/);assert.equal(find(s.row(),node=>node.props?.['aria-label']==='View official offers for Staples'),undefined);assert.match(textOf(s.h.view),/0 retailers with offers/);s.h.unmount();
});

test('loading and errors describe incomplete coupon counts and retry recovers',()=>{
  const s=directory({rows:[],loading:true});assert.match(textOf(s.h.view),/Counts are still updating/);assert.doesNotMatch(textOf(s.row()),/No current offers/);
  s.state({loading:false,error:'Unavailable',data:{rows:[campaigns[0]]}});assert.match(textOf(s.row()),/Store coupons could not load/);assert.doesNotMatch(textOf(s.row()),/1 official store offer/);
  find(s.h.view,node=>node.type==='button'&&textOf(node)==='Try coupons again').props.onClick();assert.deepEqual(s.calls,['retry']);s.state({error:''});assert.match(textOf(s.row()),/1 official store offer/);s.h.unmount();
});

function library(url){
  const h=reactHarness(),requests=[];
  const component=compile('app/coupon-library.tsx',{react:h.react,'lucide-react':icons,'./use-coupon-feed':{useCouponFeed:params=>{requests.push({kind:'products',store:params.get('retailer')});return{data:{rows:[],retailers:[],total:0,totalPages:1},loading:false,error:''};}},'./use-retailer-promotions':{useRetailerPromotions:(_q,store)=>{requests.push({kind:'official',store});return{data:{rows:campaigns,stores:[{id:'staples',name:'Staples',count:12}]},loading:false,error:''};}},'../lib/retailer-promotions':promotions},{location:{href:url}});
  h.render(()=>component.default({now:NOW}));return{h,requests};
}

test('coupon shelf deep links initialize both queries without overriding later manual filters',()=>{
  const s=library('https://site.test/coupons?store=staples#official-promotions-title');assert.equal(find(s.h.view,node=>node.type==='select').props.value,'staples');assert.deepEqual(s.requests.slice(-2),[{kind:'products',store:'staples'},{kind:'official',store:'staples'}]);
  find(s.h.view,node=>node.type==='select').props.onChange({target:{value:'all'}});s.h.render();assert.equal(find(s.h.view,node=>node.type==='select').props.value,'all');s.h.unmount();
  for(const query of ['','?store=staples&store=walmart','?store=%3Cscript%3E']){const other=library('https://site.test/coupons'+query);assert.equal(find(other.h.view,node=>node.type==='select').props.value,'all');other.h.unmount();}
});

test('Staples cards identify clip redemption and missing terms without implying manual checkout verification',()=>{
  const s=library('https://site.test/coupons?store=staples');const card=find(s.h.view,node=>node.props?.className==='wcp-library-card wcp-official-card');const text=textOf(card);
  assert.match(text,/Published code65134/);assert.match(text,/buy 5 or more/);assert.match(text,/Additional exclusions and full terms were not supplied/);assert.match(text,/Start date not supplied/);assert.match(text,/Manual code entry has not been verified/);assert.doesNotMatch(text,/Code to use|Full terms & dates|through: null/);
  const clip=find(card,node=>node.type==='a'&&textOf(node).includes('Clip at Staples'));assert.equal(clip.props.href,'https://www.staples.com/sbd/cre/coupons');assert.equal(clip.props.target,'_blank');
  const shop=find(card,node=>node.type==='a'&&textOf(node).includes('Browse the offer'));assert.equal(shop.props.href,campaigns[0].shopUrl);assert.notEqual(shop.props.href,clip.props.href);s.h.unmount();
});
