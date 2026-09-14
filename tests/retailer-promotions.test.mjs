import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createRequire} from 'node:module';
import {moduleLoader} from './plain-cart-harness.mjs';
const NOW=Date.parse('2026-09-14T02:04:54.748Z');
const fixture=fs.readFileSync(new URL('./fixtures/skechers-campaign.html',import.meta.url),'utf8');
const domain=moduleLoader()('lib/retailer-promotions');
const parser=moduleLoader()('lib/skechers-promotions');
const feed=()=>parser.parseSkechersPromotions(fixture,NOW);
const params=(query='')=>new URLSearchParams(query);
test('collector request options execute in the actual Workers runtime',async()=>{
 const {Miniflare,createFetchMock}=createRequire(import.meta.url)('miniflare');
 const mock=createFetchMock();mock.disableNetConnect();
 mock.get('https://www.skechers.com').intercept({path:'/',method:'GET'}).reply(200,'fixture');
 const script=`const exports={SKECHERS_PROMOTIONS:{url:'https://www.skechers.com/'}};const retailer_core_1={request:(url,init)=>fetch(url,init)};function parseSkechersPromotions(text){return {entries:[{text}]};}${parser.collectSkechersPromotions.toString()}export default {async fetch(){return Response.json(await collectSkechersPromotions());}};`;
 const mf=new Miniflare({modules:true,script,compatibilityDate:'2026-05-22',fetchMock:mock});
 try{const response=await mf.dispatchFetch('https://test.example/');assert.equal(response.status,200);assert.equal((await response.json()).promotionFeed.entries[0].text,'fixture');mock.assertNoPendingInterceptors();}finally{await mf.dispose();}
});
test('captured official campaign preserves code, full exclusions and membership without inventing product price or checkout eligibility',()=>{
 const record=feed(),row=record.entries[0];assert.equal(record.entries.length,1);assert.equal(row.code,'EXTRA20');assert.equal(row.shopUrl,'https://www.skechers.com/sale/');assert.equal(row.sourceUrl,'https://www.skechers.com/');
 assert.match(row.terms.join(' '),/Must be logged into Skechers Plus/);assert.match(row.terms.join(' '),/prior purchases, test styles, gift cards, and applicable taxes/);assert.match(row.terms.join(' '),/reserves the right to modify or cancel/);
 assert.equal(row.checkoutVerified,false);assert.equal(row.cartCalculationAllowed,false);assert.equal(row.sourceTimezone,null);assert.equal(row.price,undefined);assert.equal(row.expiresAt,undefined);assert.equal(row.validUntil,NOW+1800000);
});
test('invalid, mismatched, duplicate, partial or foreign-source campaign evidence fails without an empty-success snapshot',()=>{
 for(const html of ['<html>Verify you are human</html>',fixture.replace('Use Code EXTRA20','Use Code OTHER20'),fixture.replace('9/14/26 on','9/14/26 11:59 PM PST on'),fixture.replace('9/14/26','2/30/26'),fixture+fixture,fixture.replace('https://www.skechers.com/sale/ ','https://evil.example/'),fixture.replace('Use code: EXTRA20','Use code: SECOND. Use code: EXTRA20')])assert.throws(()=>parser.parseSkechersPromotions(html,NOW));
});
test('only a complete observed homepage without both campaign containers can confirm withdrawal',()=>{
 const shell='<link rel="canonical" href="https://www.skechers.com/"><div class="page" data-action="Sites-USSkechers-Site"></div><header class="c-header-global"></header><main id="maincontent"></main><footer id="footercontent"></footer>';
 assert.equal(parser.parseSkechersPromotions(shell,NOW).entries.length,0);
 assert.throws(()=>parser.parseSkechersPromotions(shell.replace('footercontent','changed-footer'),NOW));
 assert.throws(()=>parser.parseSkechersPromotions(shell+'<div id="campaign-skinny-banner"></div>',NOW));
});
test('complete terms survive list markup, and competing deadlines or missing source shell reject publication',()=>{
 const exclusion='Offer excludes prior purchases, test styles, gift cards, and applicable taxes.';
 const list=fixture.replace(exclusion,'').replace('</p>',`</p><ul><li>${exclusion}</li></ul>`);
 assert.match(parser.parseSkechersPromotions(list,NOW).entries[0].terms.join(' '),/Offer excludes prior purchases, test styles, gift cards, and applicable taxes\./);
 assert.throws(()=>parser.parseSkechersPromotions(fixture.replace('</p>',' Coupon expires 9/12/26 at 11:59 PM ET.</p>'),NOW));
 assert.throws(()=>parser.parseSkechersPromotions(fixture.replace('maincontent','missing-main'),NOW));
});
test('freshness and conservative date-only bounds do not present stale or not-yet-started campaigns',()=>{
 const row=feed().entries[0];assert(domain.currentPromotion(row,NOW));assert(!domain.currentPromotion(row,NOW+1800000));assert(!domain.currentPromotion({...row,validUntil:NOW+1800001},NOW));assert(!domain.currentPromotion({...row,observedAt:new Date(NOW+6000).toISOString()},NOW));
 const bounds=domain.calendarBounds(row.validFromDate,row.validThroughDate);assert.equal(new Date(bounds.end).toISOString(),'2026-09-14T10:00:00.000Z');
 assert.equal(parser.parseSkechersPromotions(fixture,bounds.start-1).entries.length,0);assert.equal(parser.parseSkechersPromotions(fixture,bounds.start).entries.length,1);assert.equal(parser.parseSkechersPromotions(fixture,bounds.end).entries.length,0);
});
test('shared search matches code, store and requirements, keeps distinct product scope and rejects malformed filters',()=>{
 for(const q of ['q=extra20','q=skechers+plus','store=skechers','q=select+styles'])assert.equal(domain.retailerPromotionQuery([feed()],params(q),NOW).total,1);
 for(const q of ['store=walmart','q=milk'])assert.equal(domain.retailerPromotionQuery([feed()],params(q),NOW).total,0);
 for(const q of ['store=all&store=walmart','url=https://evil.example','q='+('a'.repeat(121))])assert.throws(()=>domain.retailerPromotionQuery([],params(q),NOW),TypeError);
 assert.equal(domain.retailerPromotionQuery([feed()],params(),NOW+1800000).total,0);
});
test('public search reads only saved records and validates parameters before storage',async()=>{
 let reads=0;class ClockDate extends Date{static now(){return NOW;}}
 const route=moduleLoader({'../../../lib/storage':{listRecords:async kind=>{assert.equal(kind,'retailer-promotions');reads++;return[feed()];}}},{Date:ClockDate})('app/api/retailer-promotions/route');
 const invalid=await route.GET(new Request('https://site.test/api/retailer-promotions?url=x'));assert.equal(invalid.status,400);assert.equal(reads,0);
 const valid=await route.GET(new Request('https://site.test/api/retailer-promotions?q=EXTRA20'));assert.equal(valid.status,200);assert.equal((await valid.json()).rows[0].code,'EXTRA20');assert.equal(reads,1);
});
test('scheduled source replaces old campaigns, saves empty withdrawal and never refreshes prior data after failed fetch',async()=>{
 let now=NOW,mode='campaign';const records=new Map(),saved=[];class ClockDate extends Date{static now(){return now;}}
 const storage={config:()=>({}),getRecord:async key=>records.get(key)||null,putRecord:async(key,kind,value,expires)=>{records.set(key,value);saved.push({key,kind,value,expires});},claim:async key=>key!=='cleanup',release:async()=>{},writeDeals:async()=>{},withdrawDeals:async()=>{},consumeLimit:async()=>true};
 storage.readSourceSummaries=async()=>[...records].filter(([key])=>key.startsWith('source:')).map(([,value])=>value);
 storage.storageName=()=> 'memory';
 const provider={id:'skechers',name:'Skechers · Official coupons',configured:true,intervalMs:900000,run:async()=>{if(mode==='error')throw Error('Source unavailable');const promotionFeed=mode==='empty'?{...feed(),observedAt:new Date(now).toISOString(),entries:[]}:parser.parseSkechersPromotions(fixture,now);return{deals:[],promotionFeed};}};
 const scanner=moduleLoader({'./providers':{getProviders:()=>[provider],validDeal:()=>false,SourceError:class extends Error{}},'./storage':storage,'./public-collector':{},'./public-images':{}},{Date:ClockDate,crypto:webcrypto})('lib/scanner');
 await scanner.scan('heavy');const first=records.get('retailer-promotions:skechers');assert.equal(first.entries.length,1);assert.equal(saved.find(row=>row.kind==='retailer-promotions').expires,NOW+1800000);
 now+=900001;mode='error';await scanner.scan('heavy');assert.strictEqual(records.get('retailer-promotions:skechers'),first);assert.equal(records.get('source:skechers').state,'error');
 now+=1800001;mode='empty';await scanner.scan('heavy');assert.equal(records.get('retailer-promotions:skechers').entries.length,0);
});
