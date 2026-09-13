import test from 'node:test';
import assert from 'node:assert/strict';
import {createFeedEngine} from '../lib/feed-query.ts';
import {bestCouponPlan} from '../lib/coupons.ts';
import {encodeSnapshot,decodeSnapshot} from '../lib/feed-codec.ts';
const NOW=Date.parse('2026-09-13T12:00:00Z'),iso=offset=>new Date(NOW+offset).toISOString();
const engine=createFeedEngine({categoryIds:['clothing'],bestCouponPlan});
const deal=patch=>({id:'oldnavy-123',source:'oldnavy',retailerId:'oldnavy',retailer:'Old Navy',title:'Example hoodie',category:'clothing',price:100,originalPrice:120,currency:'USD',discount:17,image:'',url:'https://oldnavy.gap.com/browse/product.do?pid=123',condition:'new',availability:'unknown',firstSeen:iso(-2000),lastChecked:iso(-1000),availableAt:null,endsAt:null,coupon:'Old expired raw coupon',note:null,reference:'Advertised regular price',...patch});
async function snapshot(patch,query={}){const prepared=engine.prepareCatalog({deals:[deal(patch)],sources:[],updatedAt:iso(0),scanning:false},{revision:'coupon-policy-v34',asOf:NOW});return decodeSnapshot(await encodeSnapshot(engine.createQuerySnapshot(prepared,query,{id:'coupon-audit'})));}
function page(snapshot,now=NOW){const result=engine.page(snapshot,{now,limit:24});assert.equal(result.ok,true);return result;}
test('feed and stored snapshots cannot resurrect raw coupons after authoritative removal',async()=>{
 for(const patch of [{promotions:[]},{couponCandidates:[]},{promotions:[{id:'gone',code:'OLD',label:'Old extra discount',type:'amount',value:20,requirements:[],stackWith:[],expiresAt:iso(-1)}]},{couponCandidates:[{id:'gone',title:'Old candidate',code:null,requirements:[],expiresAt:iso(-1)}]}]){
  const result=page(await snapshot(patch));assert.equal(result.results[0].couponText,null);assert.equal(result.results[0].coupon,null);
 }
});
test('future reward never changes feed filtering or numeric coupon estimates',async()=>{
 const patch={coupon:'Extra 20% off your next online order with code NEXT20'};
 const normal=page(await snapshot(patch,{includeCoupons:true}));assert.equal(normal.results[0].coupon,null);assert.match(normal.results[0].couponText,/next online order/);
 assert.equal(page(await snapshot(patch,{includeCoupons:true,maxPrice:90})).results.length,0);
});
test('current candidate indicator expires during a retained snapshot without reviving old raw text',async()=>{
 const saved=await snapshot({couponCandidates:[{id:'gift',title:'Gift with eligible product',code:null,requirements:[],expiresAt:iso(1000)}]});
 assert.equal(page(saved).results[0].couponText,'Additional offer · review terms');
 assert.equal(page(saved,NOW+1000).results[0].couponText,null);
});
