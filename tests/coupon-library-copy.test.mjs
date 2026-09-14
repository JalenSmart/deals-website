import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
const site=process.env.SITE_DIR||path.resolve(here,'..');
process.env.PRICE_DEALS_SITE=site;
const local=path.join(here,'candidate/app/coupon-library.tsx');
const source=process.env.COUPON_LIBRARY_SOURCE||(fs.existsSync(local)?local:path.join(site,'app/coupon-library.tsx'));
const require=createRequire(path.join(site,'package.json')),ts=require('typescript');
const {reactHarness,jsxRuntime,find,textOf,deferred}=await import(pathToFileURL(path.join(site,'tests/v25-ux-harness.mjs')));
const compiled=ts.transpileModule(fs.readFileSync(source,'utf8'),{fileName:'coupon-library.tsx',compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const BASE=Date.parse('2026-09-13T21:00:00Z');
const row=(code,patch={})=>({id:'offer-'+code,dealId:'oldnavy-'+code,retailer:'Old Navy',title:'Synthetic '+code,label:'Conditional saving',code,requirements:['Check eligibility.'],checkedAt:new Date(BASE-1000).toISOString(),expiresAt:null,validUntil:BASE+60000,...patch});
function setup(initial=[row('FIRST'),row('SECOND')],writer=async()=>{}){
 let now=BASE,rows=initial,error='',totalPages=1;const h=reactHarness(),writes=[];
 const hooks={useCouponFeed(params){const page=Number(params.get('page')||1);return{data:{rows,total:rows.length,page,totalPages,nextPage:page<totalPages?page+1:null,retailers:[{id:'oldnavy',name:'Old Navy',count:rows.length}]},loading:false,error,retry(){}};}};
 class ClockDate extends Date{static now(){return now;}}
 const dependencies={react:h.react,'react/jsx-runtime':jsxRuntime,'lucide-react':new Proxy({},{get:(_,name)=>name}),'./use-coupon-feed':hooks,'./use-retailer-promotions':{useRetailerPromotions:()=>({data:{rows:[],stores:[]},loading:false,error:''})},'../lib/retailer-promotions':{currentPromotion:()=>false}};const exports={};
 Object.assign(dependencies,{'./use-official-discoveries':{useOfficialDiscoveries:()=>({data:null,error:'',loading:false,retry(){}})},'./official-coupon-shelf':{default:'OfficialCouponShelf'}});
 Function('require','exports','Date','navigator',compiled)(key=>{if(!(key in dependencies))throw Error(key);return dependencies[key];},exports,ClockDate,{clipboard:{writeText:code=>{writes.push(code);return writer(code);}}});
 h.render(()=>exports.default({now}));
 const button=code=>find(h.view,node=>node.type==='button'&&node.props['aria-label']===`Copy coupon ${code}`);
 return{h,writes,button,setRows:value=>{rows=value;h.render();},setError:value=>{error=value;h.render();},time:(value,render=true)=>{now=value;if(render)h.render();},pages:value=>{totalPages=value;h.render();},search:value=>{find(h.view,n=>n.type==='input').props.onChange({target:{value}});h.render();},store:value=>{find(h.view,n=>n.type==='select').props.onChange({target:{value}});h.render();},next:()=>{const next=find(h.view,n=>n.type==='button'&&textOf(n).trim()==='Next');assert(next);next.props.onClick();h.render();}};
}

test('coupon library copies the exact visible code and keeps existing feedback text',async()=>{
 const s=setup();await s.button('FIRST').props.onClick();await s.h.settle();assert.deepEqual(s.writes,['FIRST']);assert.match(textOf(s.h.view),/Copied FIRST/);assert.match(textOf(s.h.view),/Terms to confirm/);s.h.unmount();
});
test('latest clipboard completion owns feedback even if an older request finishes afterward',async()=>{
 const a=deferred(),b=deferred(),s=setup(undefined,code=>code==='FIRST'?a.promise:b.promise);const first=s.button('FIRST').props.onClick(),second=s.button('SECOND').props.onClick();b.resolve();await second;await s.h.settle();a.resolve();await first;await s.h.settle();assert.match(textOf(s.h.view),/Copied SECOND/);assert.doesNotMatch(textOf(s.h.view),/Copied FIRST/);s.h.unmount();
});
test('search changes invalidate pending copy, including returning to the original query before completion',async()=>{
 const pending=deferred(),s=setup(undefined,()=>pending.promise);const copy=s.button('FIRST').props.onClick();s.search('another item');s.search('');pending.resolve();await copy;await s.h.settle();assert.doesNotMatch(textOf(s.h.view),/Copied FIRST/);s.h.unmount();
});
test('store filter changes and page changes clear pending copy ownership',async()=>{
 for(const mode of ['store','page']){const pending=deferred(),s=setup(undefined,()=>pending.promise);s.pages(2);const copy=s.button('FIRST').props.onClick();if(mode==='store')s.store('oldnavy');else s.next();pending.resolve();await copy;await s.h.settle();assert.doesNotMatch(textOf(s.h.view),/Copied FIRST/);s.h.unmount();}
});
test('successful prior feedback clears when changing filter or page',async()=>{
 const s=setup();await s.button('FIRST').props.onClick();await s.h.settle();assert.match(textOf(s.h.view),/Copied FIRST/);s.search('milk');assert.doesNotMatch(textOf(s.h.view),/Copied FIRST/);s.search('');assert.doesNotMatch(textOf(s.h.view),/Copied FIRST/);s.h.unmount();
});
test('source refresh removing an offer or changing its code cannot announce the old code',async()=>{
 for(const rows of [[row('SECOND')],[row('NEW',{id:'offer-FIRST'})]]){const pending=deferred(),s=setup(undefined,()=>pending.promise);const copy=s.button('FIRST').props.onClick();s.setRows(rows);pending.resolve();await copy;await s.h.settle();assert.doesNotMatch(textOf(s.h.view),/Copied FIRST/);s.h.unmount();}
});
test('request error hiding source offers invalidates clipboard completion',async()=>{
 const pending=deferred(),s=setup(undefined,()=>pending.promise),copy=s.button('FIRST').props.onClick();s.setError('Source temporarily unavailable');pending.resolve();await copy;await s.h.settle();assert.doesNotMatch(textOf(s.h.view),/Copied FIRST/);s.h.unmount();
});
test('an expired button captured before the next render cannot initiate clipboard access',async()=>{
 const s=setup([row('FIRST',{validUntil:BASE+100})]);const old=s.button('FIRST');s.time(BASE+101,false);await old.props.onClick();await s.h.settle();assert.deepEqual(s.writes,[]);assert.doesNotMatch(textOf(s.h.view),/Copied FIRST/);s.h.unmount();
});
test('offer expiry during clipboard completion suppresses feedback',async()=>{
 const pending=deferred(),s=setup([row('FIRST',{validUntil:BASE+100})],()=>pending.promise),copy=s.button('FIRST').props.onClick();s.time(BASE+101);pending.resolve();await copy;await s.h.settle();assert.doesNotMatch(textOf(s.h.view),/Copied FIRST/);s.h.unmount();
});
test('explicit source expiry is respected independently of freshness deadline',async()=>{
 const s=setup([row('FIRST',{validUntil:BASE+60000,expiresAt:new Date(BASE+100).toISOString()})]);const old=s.button('FIRST');s.time(BASE+101,false);await old.props.onClick();await s.h.settle();assert.deepEqual(s.writes,[]);s.h.unmount();
});
test('clipboard failure replaces earlier success only while the failed offer remains current',async()=>{
 const s=setup(undefined,code=>code==='FIRST'?Promise.resolve():Promise.reject(Error('denied')));await s.button('FIRST').props.onClick();await s.h.settle();await s.button('SECOND').props.onClick();await s.h.settle();assert.match(textOf(s.h.view),/Copy unavailable\. Select the visible code/);assert.doesNotMatch(textOf(s.h.view),/Copied FIRST/);s.h.unmount();
});
test('late success and failure after unmount perform no state writes',async()=>{
 for(const reject of [false,true]){const pending=deferred(),s=setup(undefined,()=>pending.promise),copy=s.button('FIRST').props.onClick();s.h.unmount();if(reject)pending.reject(Error('denied'));else pending.resolve();await copy;assert.equal(s.h.writesAfterUnmount,0);}
});

test('reviewing an offer opens a separate tab so an unfinished cart estimate stays mounted',()=>{
 const dealId='oldnavy-a/b?x=1&y=2',s=setup([row('FIRST',{dealId})]);
 const review=find(s.h.view,node=>node.type==='a'&&node.props.href?.startsWith('/?deal='));
 assert.equal(review.props.href,'/?deal='+encodeURIComponent(dealId));
 assert.equal(review.props.target,'_blank');
 assert.deepEqual(new Set(review.props.rel.split(/\s+/)),new Set(['noopener','noreferrer']));
 assert.match(textOf(review),/opens in a new tab/);
 assert.equal(review.props.onClick,undefined);
 s.h.unmount();
});
