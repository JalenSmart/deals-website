import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {reactHarness,fakeClock,deferred,compile,nodes,find,textOf} from './observed-products-harness.mjs';
import * as domain from '../lib/official-coupon-discoveries.ts';
import * as parser from '../lib/harborfreight-coupons.ts';
const RSS=fs.readFileSync(new URL('./fixtures/harborfreight-coupons.xml',import.meta.url),'utf8'),OBSERVED=Date.parse('2026-09-14T07:04:11.903Z');
const parsed=parser.parseHarborCouponRss(RSS,OBSERVED),feeds=parsed.campaigns.map(c=>parser.parseHarborCouponCampaign(c.content,c,parsed.products,new Date(OBSERVED).toISOString(),true));
const page=(params='')=>domain.officialDiscoveryQuery(feeds,new URLSearchParams(params),OBSERVED);
function hook(initialCounts=false){
 const h=reactHarness(),clock=fakeClock(),requests=[],events=new Map();let query='',store='all',atPage=1,counts=initialCounts;
 const document={hidden:false,addEventListener:(k,v)=>events.set(k,v),removeEventListener:(k,v)=>{if(events.get(k)===v)events.delete(k);}};
 const actualValidation={...domain,validateOfficialDiscoveryPage:(input,mode)=>domain.validateOfficialDiscoveryPage(input,mode,OBSERVED+clock.now)};
 const exp=compile('app/use-official-discoveries.ts',{react:h.react,'../lib/official-coupon-discoveries':actualValidation},{...clock.globals,document,AbortSignal,fetch:(url,init)=>{const pending=deferred();requests.push({url,init,...pending});return pending.promise;}});
 const render=()=>h.render(()=>exp.useOfficialDiscoveries(query,store,atPage,counts));render();
 return{h,clock,requests,events,document,render,tick:ms=>clock.advance(ms,()=>h.settle()),filter(q,s='all',p=1,c=counts){query=q;store=s;atPage=p;counts=c;return render();},async reply(index,body=page(),ok=true){requests[index].resolve({ok,json:async()=>body});await h.settle();},async gate(index){const gate=deferred();requests[index].resolve({ok:true,json:()=>gate.promise});await h.settle();return gate;},async hidden(value){document.hidden=value;events.get('visibilitychange')?.();await h.settle();},unmount:()=>h.unmount()};
}
await test('filter-immediately-scopes-data-and-error',async()=>{
 const s=hook();try{await s.tick(200);await s.reply(0);assert.equal(s.h.view.data.rows.length,12);s.filter('other');assert.equal(s.h.view.data,null);assert.equal(s.h.view.error,'');assert.equal(s.h.view.loading,true);await s.tick(200);await s.reply(1,{},false);assert(s.h.view.error);s.filter('third');assert.equal(s.h.view.data,null);assert.equal(s.h.view.error,'');assert.equal(s.h.view.loading,true);}finally{s.unmount();}
});
await test('late-old-json-and-error-cannot-replace-new-filter',async()=>{
 const s=hook();try{await s.tick(200);const old=await s.gate(0);s.filter('79680438');await s.tick(200);await s.reply(1,page('q=79680438'));old.resolve(page());await s.h.settle();assert.equal(s.h.view.data.total,1);assert.equal(s.requests[0].init.signal.aborted,true);s.filter('second');await s.tick(200);s.filter('third');await s.tick(200);await s.reply(3,page('q=absent'));await s.reply(2,{},false);assert.equal(s.h.view.data.total,0);assert.equal(s.h.view.error,'');}finally{s.unmount();}
});
await test('visibility-aborts-pending-json-and-suppresses-hidden-polls',async()=>{
 const s=hook();try{await s.tick(200);const old=await s.gate(0);await s.hidden(true);assert.equal(s.requests[0].init.signal.aborted,true);await s.tick(30000);assert.equal(s.requests.length,1);old.resolve(page());await s.h.settle();assert.equal(s.h.view.data,null);await s.hidden(false);assert.equal(s.requests.length,2);await s.reply(1);assert.equal(s.h.view.data.total,94);}finally{s.unmount();}
});
await test('unmount-aborts-and-cleans-timers-listeners-late-writes',async()=>{
 const s=hook();await s.tick(200);const old=await s.gate(0);s.unmount();assert.equal(s.requests[0].init.signal.aborted,true);assert.equal(s.clock.timers.size,0);assert.equal(s.events.size,0);old.resolve(page());await s.h.settle();assert.equal(s.h.writesAfterUnmount,0);
});
await test('count-mode-rejects-full-page-and-malformed-store-metadata',async()=>{
 for(const bad of [page(),{...page('counts=1'),stores:[null]},{...page('counts=1'),stores:[{id:'harborfreight',count:94,validUntil:OBSERVED+1800000}]}]){const s=hook(true);try{await s.tick(200);assert.equal(new URL(s.requests[0].url,'https://example.test').searchParams.get('counts'),'1');await s.reply(0,bad);assert.equal(s.h.view.data,null);assert(s.h.view.error);}finally{s.unmount();}}
 const s=hook(true);try{await s.tick(200);await s.reply(0,page('counts=1'));assert.equal(s.h.view.data.rows.length,0);assert.equal(s.h.view.data.stores[0].count,94);}finally{s.unmount();}
});
const icons=new Proxy({},{get:(_,name)=>name});
function shelf(){const h=reactHarness(),exp=compile('app/official-coupon-shelf.tsx',{react:h.react,'lucide-react':icons,'../lib/official-coupon-discoveries':domain});let now=OBSERVED,feed={data:page(),error:'',loading:false,retry(){}};const moves=[];h.render(()=>exp.default({feed,now,onPage:value=>moves.push(value)}));return{h,moves,setNow(value){now=value;h.render();},setFeed(value){feed=value;h.render();}};}
const cards=tree=>[...nodes(tree)].filter(n=>typeof n.type==='function'&&n.props.row);
await test('shelf-renders-12-cards-and-navigates-through-page-eight',()=>{
 const s=shelf();try{assert.equal(cards(s.h.view).length,12);find(s.h.view,n=>n.type==='button'&&textOf(n).trim()==='Next').props.onClick();assert.deepEqual(s.moves,[2]);s.setFeed({data:page('page=8'),error:'',loading:false,retry(){}});assert.equal(cards(s.h.view).length,10);assert.equal(find(s.h.view,n=>n.type==='button'&&textOf(n).trim()==='Next').props.disabled,true);find(s.h.view,n=>n.type==='button'&&textOf(n).trim()==='Previous').props.onClick();assert.deepEqual(s.moves,[2,7]);}finally{s.h.unmount();}
});
await test('card-artwork-error-keeps-original-source-link-and-conditions',()=>{
 const h=reactHarness(),exp=compile('app/official-coupon-shelf.tsx',{react:h.react,'lucide-react':icons,'../lib/official-coupon-discoveries':domain});
 const row=page().rows[0],card=cards(exp.default({feed:{data:page(),error:'',loading:false},now:OBSERVED,onPage(){}}))[0];
 try{h.render(()=>card.type({row}));const image=find(h.view,n=>n.type==='img');assert.equal(image.props.src,row.couponArtwork.url);assert.equal(image.props.referrerPolicy,'no-referrer');image.props.onError();h.render();assert.equal(find(h.view,n=>n.type==='img'),undefined);assert.match(textOf(h.view),/Open the original coupon to view its image/);const link=find(h.view,n=>n.type==='a'&&n.props.className==='wcp-coupon-artwork');assert.equal(link.props.href,row.sourceUrl);assert.equal(link.props.target,'_blank');assert.match(textOf(h.view),/Checkout and stacking are unconfirmed/);assert.match(textOf(h.view),/not included in the Walmart cart estimate/);}finally{h.unmount();}
});
await test('exact-expiry-removes-cards-and-stale-page-controls',()=>{
 const s=shelf();try{s.setNow(OBSERVED+domain.OFFICIAL_DISCOVERY_TTL-1);assert.equal(cards(s.h.view).length,12);s.setNow(OBSERVED+domain.OFFICIAL_DISCOVERY_TTL);assert.equal(cards(s.h.view).length,0);assert.match(textOf(s.h.view),/Some saved coupons have expired/);const nav=find(s.h.view,n=>n.type==='nav');assert.equal(nav,undefined,'Expired data retains 1 / 8 navigation and an enabled Next button');}finally{s.h.unmount();}
});
await test('directory-count-mode-link-and-exact-expiry',()=>{
 const h=reactHarness();let now=OBSERVED;const calls=[];
 const exp=compile('app/store-directory.tsx',{react:h.react,'lucide-react':icons,'./modal':{default:'Modal'},'../lib/stores':{retailerDirectory:[{id:'harborfreight',name:'Harbor Freight',url:'https://www.harborfreight.com',kind:'retailer'}]},'./use-retailer-promotions':{useRetailerPromotions:()=>({data:{rows:[],stores:[]},loading:false,error:''})},'./use-official-discoveries':{useOfficialDiscoveries:(...args)=>{calls.push(args);return{data:page('counts=1'),loading:false,error:''};}},'../lib/retailer-promotions':{currentPromotion:()=>false}});
 try{h.render(()=>exp.default({summary:{retailers:[],sources:[]},now,onClose(){},onSelect(){}}));assert.deepEqual(calls.at(-1),['','all',1,true]);assert.match(textOf(h.view),/94 official coupon discoveries/);const link=find(h.view,n=>n.type==='a'&&n.props['aria-label']==='View original coupons for Harbor Freight');assert.equal(link.props.href,'/coupons?store=harborfreight#official-coupon-discoveries');now=OBSERVED+domain.OFFICIAL_DISCOVERY_TTL;h.render();assert.doesNotMatch(textOf(h.view),/94 official coupon discoveries/);assert.equal(find(h.view,n=>n.type==='a'&&n.props['aria-label']==='View original coupons for Harbor Freight'),undefined);}finally{h.unmount();}
});
await test('library-filter-roundtrip-resets-discovery-page',()=>{
 const h=reactHarness(),calls=[];
 const exp=compile('app/coupon-library.tsx',{react:h.react,'lucide-react':icons,'./use-coupon-feed':{useCouponFeed:()=>({data:{rows:[],retailers:[],total:0,page:1,totalPages:1,nextPage:null},loading:false,error:''})},'./use-retailer-promotions':{useRetailerPromotions:()=>({data:{rows:[],stores:[]},loading:false,error:''})},'./use-official-discoveries':{useOfficialDiscoveries:(...args)=>{calls.push(args);return{data:page(),loading:false,error:''};}},'./official-coupon-shelf':{default:'OfficialCouponShelf'},'../lib/retailer-promotions':{currentPromotion:()=>false,formatOffsetPromotionTime:()=>''}});
 try{h.render(()=>exp.default({now:OBSERVED}));find(h.view,n=>n.type==='OfficialCouponShelf').props.onPage(8);h.render();assert.equal(calls.at(-1)[2],8);find(h.view,n=>n.type==='input').props.onChange({target:{value:'knife'}});h.render();assert.equal(calls.at(-1)[2],1);find(h.view,n=>n.type==='input').props.onChange({target:{value:''}});h.render();assert.equal(calls.at(-1)[2],1,'Clearing a search restores stale page 8 instead of resetting to page 1');}finally{h.unmount();}
});
