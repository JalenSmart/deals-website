import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.SITE_DIR||fileURLToPath(new URL('../',import.meta.url));
const {parseSteamFeatured,createSteamCollector}=await import(pathToFileURL(path.join(site,'lib/steam-featured.ts')).href);
const {normalize}=await import(pathToFileURL(path.join(site,'lib/retailer-core.ts')).href);
const NOW=Date.parse('2026-09-13T12:00:00Z'),seconds=NOW/1000;
const item=(patch={})=>({id:123,type:0,name:'Example game',discounted:true,currency:'USD',original_price:1999,final_price:999,discount_percent:50,discount_expiration:seconds+3600,...patch});
const payload=(specials=[],extra={})=>({status:1,specials:{id:'cat_specials',items:specials},top_sellers:{id:'cat_topsellers',items:[]},new_releases:{id:'cat_newreleases',items:[]},...extra});
const parse=value=>parseSteamFeatured(value,normalize,NOW);
const identifiers=result=>result.deals.map(deal=>deal.id);
const fixture=()=>JSON.parse(fs.readFileSync(new URL('./fixtures/steam-featured-prices.json',import.meta.url),'utf8'));
test('validated featured listings retain supplied product photos and their smaller fallback',()=>{
 const image='https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/123/capsule_616x353.jpg',small='https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/123/header.jpg';
 const result=parse(payload([item({large_capsule_image:image,header_image:small})])).deals[0];assert.equal(result.image,image);assert.deepEqual(result.imageFallbacks,[small]);
 const invalid=parse(payload([item({large_capsule_image:'https://example.test/unrelated.jpg'})])).deals[0];assert.equal(invalid.image,'');assert.equal(invalid.price,9.99);
});

test('saved official response yields 29 unique offers from the same featured request',()=>{
 const input=fixture(),before=JSON.stringify(input),result=parse(input);assert.equal(result.snapshot,true);assert.equal(result.deals.length,29);assert.equal(new Set(identifiers(result)).size,29);assert.ok(result.deals.some(deal=>deal.id==='steam-0-212680'));assert.equal(JSON.stringify(input),before);
 for(const deal of result.deals){assert.equal(deal.currency,'USD');assert.equal(deal.image,'');assert.equal(deal.availability,'unknown');assert.match(deal.note,/US storefront/);assert.match(deal.note,/Featured selection only/);assert.ok(deal.originalPrice>deal.price);assert.match(deal.url,/^https:\/\/store\.steampowered\.com\/(app|sub|bundle)\/\d+\/$/);}
});
test('complete featured snapshot can truthfully be empty, but partial envelopes cannot',()=>{
 assert.equal(parse(payload()).deals.length,0);for(const key of ['specials','top_sellers','new_releases']){const input=payload();delete input[key];assert.throws(()=>parse(input),key);}
 for(const value of [null,[],{},payload([],{status:0}),payload([],{status:'1'}),payload([],{specials:null}),payload([],{new_releases:{items:{}}})])assert.throws(()=>parse(value));
});
test('core sections inspect rows even when specials is empty and unpriced spotlights stay excluded',()=>{
 const result=parse(payload([],{top_sellers:{items:[item({id:321})]},new_releases:{items:[item({id:456})]},6:{id:'cat_dailydeal',items:[item({id:789})]},0:{id:'cat_spotlight',items:[{name:'Big sale',url:'https://example.test/advert'}]},coming_soon:{items:[item({id:999})]}}));assert.deepEqual(identifiers(result),['steam-0-321','steam-0-456','steam-0-789']);
});
test('unpriced nondiscounted releases are valid but never fabricated as free discounts',()=>{
 const result=parse(payload([],{new_releases:{items:[{id:10,type:0,name:'Free release',discounted:false},{id:11,type:0,name:'Another release',discounted:false,final_price:0}]}}));assert.equal(result.deals.length,0);assert.equal(result.snapshot,true);
});
test('app, package and bundle identifiers remain distinct for the same numeric ID',()=>{
 const result=parse(payload([item(),item({type:1}),item({type:2})]));assert.deepEqual(identifiers(result),['steam-0-123','steam-1-123','steam-2-123']);assert.deepEqual(result.deals.map(row=>new URL(row.url).pathname),['/app/123/','/sub/123/','/bundle/123/']);assert.match(result.deals[1].note,/package/);assert.match(result.deals[2].note,/bundle/);
});
test('identical duplicates collapse and an omitted duplicate deadline never erases a known deadline',()=>{
 const row=item(),without=item();delete without.discount_expiration;const result=parse(payload([row],{top_sellers:{items:[without]},new_releases:{items:[{...row}]}}));assert.equal(result.deals.length,1);assert.equal(result.deals[0].endsAt,new Date(NOW+3600000).toISOString());
});
test('conflicting duplicate prices, reference prices and titles reject atomically',()=>{
 for(const patch of [{name:'Different game'},{original_price:2099,discount_percent:52},{final_price:899,discount_percent:55}])assert.throws(()=>parse(payload([item()],{top_sellers:{items:[item(patch)]}})),JSON.stringify(patch));
});
test('conflicting discounted and nondiscounted duplicates cannot advertise a stale deal',()=>{
 const plain=item({discounted:false,final_price:1999,discount_percent:0});delete plain.discount_expiration;
 assert.throws(()=>parse(payload([item()],{top_sellers:{items:[plain]}})));
 assert.throws(()=>parse(payload([plain],{new_releases:{items:[item()]}})));
});
test('duplicate deadlines choose the earliest observed deadline, including already expired entries',()=>{
 const sooner=item({discount_expiration:seconds+60});assert.equal(parse(payload([item()],{top_sellers:{items:[sooner]}})).deals[0].endsAt,new Date(NOW+60000).toISOString());
 assert.equal(parse(payload([item()],{new_releases:{items:[item({discount_expiration:seconds})]}})).deals.length,0);
});
test('past and exact deadline entries expire, future and absent deadlines remain distinct',()=>{
 const absent=item({id:3});delete absent.discount_expiration;const result=parse(payload([item({id:1,discount_expiration:seconds-1}),item({id:2,discount_expiration:seconds}),absent,item({id:4,discount_expiration:seconds+1})]));assert.deepEqual(identifiers(result),['steam-0-3','steam-0-4']);assert.equal(result.deals[0].endsAt,null);assert.equal(result.deals[1].endsAt,new Date(NOW+1000).toISOString());
});
test('USD integer cents are mandatory and advertised discount must fit its prices',()=>{
 for(const patch of [{currency:'EUR'},{currency:null},{original_price:'1999'},{final_price:'999'},{original_price:1999.5},{final_price:-1},{final_price:NaN},{final_price:Infinity},{original_price:100000000},{final_price:1999},{final_price:2000},{original_price:0,final_price:0},{discount_percent:'50'},{discount_percent:0},{discount_percent:101},{discount_percent:90}])assert.throws(()=>parse(payload([item(patch)])),JSON.stringify(patch));
 const free=parse(payload([item({final_price:0,discount_percent:100})])).deals[0];assert.equal(free.price,0);assert.equal(free.discount,100);
});
test('invalid identity/name/deadline data cannot silently produce an incomplete snapshot',()=>{
 for(const patch of [{id:0},{id:-1},{id:'123'},{id:Number.MAX_SAFE_INTEGER+1},{type:3},{type:'0'},{name:'   '},{name:'bad\nname'},{name:'x'.repeat(1001)},{discounted:'true'},{discount_expiration:null},{discount_expiration:'1790000000'},{discount_expiration:0},{discount_expiration:seconds+0.5},{discount_expiration:8640000000001}])assert.throws(()=>parse(payload([item(patch)])),JSON.stringify(patch));
 assert.throws(()=>parse(payload([item(),null])));assert.throws(()=>parse(payload([{}])));
});
test('malformed discovered daily section fails instead of silently dropping its offers',()=>{
 for(const group of [{id:'cat_dailydeal'},{id:'cat_dailydeal',items:null},{id:'cat_dailydeal',items:[item({currency:'GBP'})]}])assert.throws(()=>parse(payload([item()],{6:group})));
});
test('per-section and total bounds prevent unbounded work without truncating a success response',()=>{
 assert.throws(()=>parse(payload(Array.from({length:201},(_,id)=>item({id:id+1})))));
 const section=offset=>Array.from({length:180},(_,id)=>item({id:id+offset}));assert.throws(()=>parse(payload(section(1),{top_sellers:{items:section(1000)},new_releases:{items:section(2000)}})));
});
test('collector makes exactly one existing US featured request with no individual product calls',async()=>{
 const calls=[],row=item();delete row.discount_expiration;const collect=createSteamCollector({request:async url=>{calls.push(url);return Response.json(payload([row]));},normalize});const result=await collect();assert.deepEqual(calls,['https://store.steampowered.com/api/featuredcategories?cc=us&l=en']);assert.equal(result.deals.length,1);
});
