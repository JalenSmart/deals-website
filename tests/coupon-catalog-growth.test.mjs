import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL,fileURLToPath} from 'node:url';
const path=process.env.COUPON_CATALOG_MODULE??fileURLToPath(new URL('../lib/coupon-catalog.ts',import.meta.url));
const {projectCouponCandidates:project,pageCouponCatalog:page,MAX_COUPON_DEALS,MAX_COUPON_ROWS,MAX_COUPON_CATALOG_DEALS}=await import(pathToFileURL(path).href);
const NOW=Date.parse('2026-09-13T06:00:00Z'),iso=(offset=0)=>new Date(NOW+offset).toISOString();
const promo=(id='SAVE10',extra={})=>({id,code:'SAVE10',label:'Save with code',type:'percent',value:10,requirements:[],stackWith:[],...extra});
const deal=(id='coupon',extra={})=>({id,source:'newegg',retailerId:'newegg',retailer:'Newegg',title:'Example monitor',category:'computers',price:100,originalPrice:120,currency:'USD',discount:17,image:'',url:'https://www.newegg.com/p/123',condition:'new',availability:'unknown',firstSeen:iso(-1000),lastChecked:iso(-1000),availableAt:null,endsAt:null,coupon:null,note:null,reference:'Store Was',validUntil:NOW+60000,promotions:[promo()],...extra});
const filler=count=>Array.from({length:count},(_,i)=>deal('game-'+i,{source:'cheapshark',retailerId:'steam',retailer:'Steam',category:'gaming',promotions:undefined,coupon:null}));
const projectAt=(rows,extra={})=>project(rows,{now:NOW,...extra});
test('100k couponless catalog grows without breaking the coupon feed or fabricating rows',()=>{
 assert.equal(MAX_COUPON_CATALOG_DEALS,100000);assert.equal(MAX_COUPON_DEALS,20000);assert.equal(MAX_COUPON_ROWS,50000);
 const rows=filler(100000),start=performance.now(),heap=process.memoryUsage().heapUsed;
 assert.deepEqual(projectAt(rows),[]);
 console.log(JSON.stringify({catalogRows:rows.length,projectionMs:Math.round(performance.now()-start),heapDeltaBytes:process.memoryUsage().heapUsed-heap}));
});
test('a coupon after99999 couponless rows survives and totals describe only projected coupons',()=>{
 const rows=projectAt([...filler(99999),deal('last')]);assert.equal(rows.length,1);assert.equal(rows[0].dealId,'last');const result=page(rows,{now:NOW});assert.equal(result.total,1);assert.equal(result.queryTotal,1);assert.deepEqual(result.retailers.map(x=>[x.id,x.count]),[['newegg',1]]);
});
test('newest couponless observation suppresses older coupon across large catalog in either order',()=>{
 const old=deal('same'),newer=deal('same',{lastChecked:iso(),promotions:undefined,coupon:null}),others=filler(25000);
 for(const rows of [[old,...others,newer],[newer,...others,old]])assert.deepEqual(projectAt(rows),[]);
});
test('equal-time coupon and couponless duplicate conflict cannot be filtered away early',()=>{
 const old=deal('same'),withdraw=deal('same',{promotions:undefined,coupon:null}),others=filler(25000);
 for(const rows of [[old,...others,withdraw],[withdraw,...others,old]])assert.deepEqual(projectAt(rows),[]);
});
test('strictly newer observation clears older equal-time conflict regardless ordering',()=>{
 const old=deal('same'),conflict=deal('same',{price:90}),latest=deal('same',{lastChecked:iso(),price:80});
 for(const rows of [[old,conflict,latest],[latest,conflict,old],[conflict,latest,old]]){const result=projectAt([...filler(20001),...rows]);assert.equal(result.length,1);assert.equal(result[0].price,80);}
});
test('empty, malformed and expired authoritative arrays preserve every no-fallback rule',()=>{
 const cases=[{promotions:[]},{promotions:[promo('old',{expiresAt:iso()})]},{promotions:null},{promotions:undefined,couponCandidates:[]},{promotions:undefined,couponCandidates:null},{promotions:undefined,couponCandidates:[{id:'bad',title:'X',code:null,requirements:[],expiresAt:iso()}]}];
 const rows=cases.map((override,i)=>deal('withdraw-'+i,{coupon:'Extra20% off with code OLD20',...override}));assert.deepEqual(projectAt([...filler(21000),...rows]),[]);
});
test('source candidate and promotion coexist while source arrays suppress text-only fallback',()=>{
 const candidate={id:'source',title:'Conditional savings',code:null,requirements:[],additionalSavingCents:125};
 const rows=projectAt([...filler(20001),deal('both',{couponCandidates:[candidate]}),deal('source',{promotions:undefined,couponCandidates:[candidate],coupon:'Code OLD'}),deal('text',{source:'oldnavy',promotions:undefined,coupon:'Extra20% off with code SAVE20'})]);
 assert.equal(rows.length,4);assert.deepEqual(rows.filter(x=>x.dealId==='both').map(x=>x.origin).sort(),['promotion','source-candidate']);assert.equal(rows.find(x=>x.dealId==='text').origin,'coupon-text');
});
test('newer expired, future or invalid metadata observations cannot resurrect old coupons',()=>{
 const others=filler(20001);
 for(const override of [{availability:'out-of-stock'},{validUntil:NOW},{lastChecked:iso(1)},{title:''},{promotions:[]},{endsAt:iso()}])assert.deepEqual(projectAt([deal('same'),...others,deal('same',{lastChecked:iso(),...override})]),[]);
});
test('repeated references preserve existing same-object duplicate semantics',()=>{
 const same=deal('same');const result=projectAt([...filler(20001),same,same]);assert.equal(result.length,1);
});
test('exact20000 coupon-bearing deals pass;20001 fails instead of truncating',()=>{
 const rows=Array.from({length:20001},(_,i)=>deal('coupon-'+i));assert.equal(projectAt(rows.slice(0,20000)).length,20000);assert.throws(()=>projectAt(rows),/Coupon-bearing deal projection exceeds bounds/);
});
test('50k valid coupon rows pass and50001+ fails with unchanged row bound',()=>{
 const promotions=Array.from({length:10},(_,i)=>promo('p-'+i));const rows=Array.from({length:5001},(_,i)=>deal('coupon-'+i,{promotions}));assert.equal(projectAt(rows.slice(0,5000)).length,50000);assert.throws(()=>projectAt(rows),/Coupon projection exceeds bounds/);
});
test('more than20k stale or malformed coupon-bearing input rows do not consume valid-output budget',()=>{
 const rows=Array.from({length:20001},(_,i)=>deal('expired-'+i,{promotions:[promo('expired',{expiresAt:iso()})]}));assert.deepEqual(projectAt(rows),[]);
});
test('raw catalog overflow remains an explicit error before scanning',()=>assert.throws(()=>projectAt(Array(100001)),/Coupon deal input exceeds bounds/));
test('storage map and candidate expiry still control catalog and cache-hit visibility',()=>{
 const row=deal('expiring',{promotions:[promo('p',{expiresAt:iso(500)})]});const projected=projectAt([row],{storageExpiresAt:new Map([['expiring',NOW+1000]])});assert.equal(projected[0].validUntil,NOW+500);assert.equal(page(projected,{now:NOW+500}).total,0);assert.deepEqual(projectAt([row],{storageExpiresAt:new Map()}),[]);
});
test('input records remain unchanged after latest resolution and large-catalog projection',()=>{
 const a=deal('same'),b=deal('same',{lastChecked:iso(),promotions:undefined,coupon:null}),rows=[a,b],before=JSON.stringify(rows);projectAt([...filler(20001),...rows]);assert.equal(JSON.stringify(rows),before);
});
