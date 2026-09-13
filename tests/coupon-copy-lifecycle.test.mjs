import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.SITE_DIR||fileURLToPath(new URL('../',import.meta.url));
process.env.PRICE_DEALS_SITE=site;
const shared=await import(pathToFileURL(path.join(site,'tests/v25-ux-harness.mjs')));
const {reactHarness,find,textOf,deferred}=shared;
const compile=(file,deps={},globals={})=>shared.compile(path.relative(shared.site,path.join(site,file)),deps,globals);
const BASE=Date.parse('2026-09-13T16:50:00Z');
const promo=(code,until=BASE+60000)=>({id:code,code,label:'Extra 20% off your next purchase',type:'percent',value:20,requirements:['Valid only on a later order.'],stackWith:[],expiresAt:new Date(until).toISOString()});
function setup(promotions,writeText){
 let now=BASE,deal={id:'oldnavy-123',price:100,originalPrice:120,currency:'USD',source:'oldnavy',coupon:null,reference:'Advertised reference price',promotions};
 class ClockDate extends Date{static now(){return now;}}
 const h=reactHarness();
 const coupons=compile('lib/coupons.ts',{}, {Date:ClockDate});
 const catalog=compile('lib/catalog.ts');
 const component=compile('app/coupon-breakdown.tsx',{'react':h.react,'lucide-react':new Proxy({},{get:(_target,key)=>key}),'../lib/coupons':coupons,'../lib/catalog':catalog},{Date:ClockDate,navigator:{clipboard:{writeText}}});
 h.render(()=>component.default({deal}));
 const button=code=>find(h.view,node=>node.props?.['aria-label']===`Copy coupon ${code}`);
 return{h,button,setDeal:patch=>{deal={...deal,...patch};h.render();},time:value=>{now=value;},render:()=>h.render()};
}
test('latest copy request owns feedback even if an earlier completion arrives last',async()=>{
 const a=deferred(),b=deferred(),s=setup([promo('FIRST'),promo('SECOND')],code=>code==='FIRST'?a.promise:b.promise);
 const first=s.button('FIRST').props.onClick(),second=s.button('SECOND').props.onClick();
 b.resolve();await second;await s.h.settle();assert.match(textOf(s.h.view),/Copied SECOND/);
 a.resolve();await first;await s.h.settle();assert.match(textOf(s.h.view),/Copied SECOND/);assert.doesNotMatch(textOf(s.h.view),/Copied FIRST/);s.h.unmount();
});
test('copy completion cannot announce a removed offer after the same deal refreshes',async()=>{
 const pending=deferred(),s=setup([promo('OLD')],()=>pending.promise);
 const copy=s.button('OLD').props.onClick();s.setDeal({promotions:[promo('NEW')]});
 pending.resolve();await copy;await s.h.settle();assert.doesNotMatch(textOf(s.h.view),/Copied OLD/);assert.ok(s.button('NEW'));s.h.unmount();
});
test('copy completion cannot announce a code that expired during the clipboard request',async()=>{
 const pending=deferred(),s=setup([promo('EXPIRING',BASE+500),promo('CURRENT')],()=>pending.promise);
 const copy=s.button('EXPIRING').props.onClick();s.time(BASE+1000);s.render();
 pending.resolve();await copy;await s.h.settle();assert.doesNotMatch(textOf(s.h.view),/Copied EXPIRING/);assert.ok(s.button('CURRENT'));s.h.unmount();
});
test('failed latest request does not retain a contradictory prior success announcement',async()=>{
 const s=setup([promo('GOOD'),promo('FAIL')],code=>code==='GOOD'?Promise.resolve():Promise.reject(Error('denied')));
 await s.button('GOOD').props.onClick();await s.h.settle();assert.match(textOf(s.h.view),/Copied GOOD/);
 await s.button('FAIL').props.onClick();await s.h.settle();assert.match(textOf(s.h.view),/Copy unavailable/);assert.doesNotMatch(textOf(s.h.view),/Copied GOOD/);s.h.unmount();
});
test('an expired stale-render button does not initiate a new clipboard write',async()=>{
 const writes=[],s=setup([promo('EXPIRING',BASE+500)],code=>{writes.push(code);return Promise.resolve();});
 const stale=s.button('EXPIRING');s.time(BASE+1000);await stale.props.onClick();await s.h.settle();assert.deepEqual(writes,[]);s.h.unmount();
});
test('late copy failure after unmount causes no state writes',async()=>{
 const pending=deferred(),s=setup([promo('OLD')],()=>pending.promise);
 const copy=s.button('OLD').props.onClick();s.h.unmount();pending.reject(Error('denied'));await copy;assert.equal(s.h.writesAfterUnmount,0);
});
