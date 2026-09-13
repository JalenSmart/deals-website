import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.SITE_DIR||fileURLToPath(new URL('../',import.meta.url));
const shared=await import(pathToFileURL(path.join(site,'tests/v25-ux-harness.mjs')).href);
const {reactHarness,find,textOf}=shared;
const compile=(file,deps={},globals={})=>shared.compile(path.relative(shared.site,path.join(site,file)),deps,globals);
const NOW=Date.parse('2026-09-13T12:00:00Z'),iso=offset=>new Date(NOW+offset).toISOString();
class FixedDate extends Date{static now(){return NOW;}}
const coupons=compile('lib/coupons.ts',{}, {Date:FixedDate});
const catalog=compile('lib/catalog.ts');
function render(patch,globals={}){const h=reactHarness(),module=compile('app/coupon-breakdown.tsx',{'react':h.react,'lucide-react':new Proxy({},{get:(_t,key)=>key}),'../lib/coupons':coupons,'../lib/catalog':catalog},{Date:FixedDate,...globals});const deal={price:100,originalPrice:120,currency:'USD',source:'oldnavy',coupon:'Extra 20% off with code OLD20',reference:'Advertised regular price',...patch};h.render(()=>module.default({deal}));return h;}
const promo=expiresAt=>({id:'old',code:'OLD20',label:'Extra 20% off',type:'percent',value:20,requirements:[],stackWith:[],expiresAt});
test('known expired promotion is not resurrected as an Additional offer from raw coupon text',()=>{
 const h=render({promotions:[promo(iso(-1))]});assert.equal(find(h.view,n=>n.props?.className==='coupon-box'),undefined);assert.ok(!textOf(h.view).includes('OLD20'));h.unmount();
});
test('an authoritative empty promotion list does not reintroduce withdrawn raw coupon text',()=>{
 const h=render({promotions:[]});assert.equal(find(h.view,n=>n.props?.className==='coupon-box'),undefined);assert.ok(!textOf(h.view).includes('OLD20'));h.unmount();
});
test('raw unsupported coupon details remain visible when no authoritative promotions exist',()=>{
 const h=render({coupon:'Free gift for eligible customers'});assert.match(textOf(h.view),/Free gift for eligible customers/);assert.match(textOf(h.view),/not deducted/);h.unmount();
});
test('current modeled coupon still shows its conditional price and copyable code',()=>{
 const h=render({promotions:[promo(iso(60000))]});assert.match(textOf(h.view),/80\.00/);assert.ok(find(h.view,n=>n.props?.['aria-label']==='Copy coupon OLD20'));h.unmount();
});
test('expired candidates and malformed authoritative collections never revive raw terms',()=>{
 for(const patch of [{couponCandidates:[]},{couponCandidates:[{id:'gone',title:'Expired extra saving',code:'OLD20',requirements:[],expiresAt:iso(-1)}]},{promotions:null},{couponCandidates:'broken'}]){
  const h=render(patch);assert.equal(find(h.view,n=>n.props?.className==='coupon-box'),undefined);assert.ok(!textOf(h.view).includes('OLD20'));h.unmount();
 }
});
test('future benefit remains visible with its code and complete terms beside an immediate coupon',()=>{
 const immediate={...promo(iso(60000)),id:'current'};
 const future={...promo(iso(60000)),id:'later',code:'NEXT20',label:'Extra 20% off your next purchase',requirements:['Valid only on a later order.']};
 const h=render({promotions:[immediate,future]});assert.match(textOf(h.view),/80\.00/);assert.match(textOf(h.view),/NEXT20/);assert.match(textOf(h.view),/Valid only on a later order/);assert.match(textOf(h.view),/not deducted/);h.unmount();
});
test('raw recognized immediate coupon does not also claim its savings were not deducted',()=>{
 const h=render({});assert.match(textOf(h.view),/80\.00/);assert.ok(!textOf(h.view).includes('not deducted'));h.unmount();
});

test('additional offer code copies without changing immediate savings',async()=>{
 const writes=[],future={...promo(iso(60000)),id:'later',code:'NEXT20',label:'Extra 20% off your next purchase',requirements:['Valid only on a later order.']};
 const h=render({promotions:[promo(iso(60000)),future]},{navigator:{clipboard:{writeText:async code=>writes.push(code)}}});
 await find(h.view,n=>n.props?.['aria-label']==='Copy coupon NEXT20').props.onClick();await h.settle();
 assert.deepEqual(writes,['NEXT20']);assert.match(textOf(h.view),/Copied NEXT20/);assert.match(textOf(h.view),/80\.00/);assert.match(textOf(h.view),/not deducted/);h.unmount();
});

test('deferred-only offer has accessible copy feedback without a numeric coupon plan',async()=>{
 const writes=[],future={...promo(iso(60000)),id:'later',code:'NEXT20',label:'Extra 20% off your next purchase'};
 const h=render({promotions:[future]},{navigator:{clipboard:{writeText:async code=>writes.push(code)}}});
 await find(h.view,n=>n.props?.['aria-label']==='Copy coupon NEXT20').props.onClick();await h.settle();
 assert.deepEqual(writes,['NEXT20']);assert.match(textOf(h.view),/Copied NEXT20/);assert.ok(!textOf(h.view).includes('80.00'));assert.match(textOf(h.view),/not deducted/);h.unmount();
});

test('failed copying of an additional code retains selectable code and reports failure',async()=>{
 const future={...promo(iso(60000)),id:'later',code:'NEXT20',label:'Extra 20% off your next purchase'};
 const h=render({promotions:[future]},{navigator:{clipboard:{writeText:async()=>{throw Error('denied');}}}});
 await find(h.view,n=>n.props?.['aria-label']==='Copy coupon NEXT20').props.onClick();await h.settle();
 assert.match(textOf(find(h.view,n=>n.props?.role==='alert')),/Copy unavailable/);assert.match(textOf(h.view),/NEXT20/);assert.ok(!textOf(h.view).includes('Copied NEXT20'));h.unmount();
});
