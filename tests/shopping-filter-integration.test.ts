import test from 'node:test';
import assert from 'node:assert/strict';
import {createFeedEngine,type Deal,type FeedQuery} from '../lib/feed-query';
import {categoryIds} from '../lib/catalog';
import {feedQueryParams,feedQueryKey} from '../lib/feed-coordinator';
import {canonicalShoppingFilters,shoppingFiltersFromParams} from '../lib/shopping-filters';
import {readExplorerFilters,filterShareUrl,defaultExplorerFilters} from '../lib/explorer-filters';
const now=Date.parse('2026-09-13T19:00:00Z');
const engine=createFeedEngine({categoryIds,bestCouponPlan:()=>null});
function deal(id:number,title:string,category='clothing',note:string|null=null):Deal{return {id:`test-${id}`,title,category,note,source:'example',retailerId:'example',retailer:'Example',price:15,originalPrice:30,currency:'USD',discount:50,image:'',url:'https://example.test/item',condition:'new',availability:'unknown',firstSeen:new Date(now-1000).toISOString(),lastChecked:new Date(now).toISOString(),availableAt:null,endsAt:null,coupon:null,reference:'Source price'};}
function snapshot(rows:Deal[],query:Partial<FeedQuery>={}){return engine.createQuerySnapshot(engine.prepareCatalog({deals:rows,sources:[],updatedAt:new Date(now).toISOString(),scanning:false},{revision:'test',asOf:now}),query,{id:'shopping'});}
function page(s:ReturnType<typeof snapshot>,cursor?:string){const p=engine.page(s,{limit:1,now,...(cursor?{cursor}:{})});if(!p.ok)throw Error(p.reason);return p;}
test('shopping facets filter the entire catalog before paging, OR within a group and AND across groups',()=>{
 const rows=Array.from({length:60},(_,i)=>deal(i,'Plain product without size'));
 rows.push(deal(61,"Men's Cotton Shirt, Size L"),deal(62,"Men's Cotton Shirt, Size XL"),deal(63,"Women's Cotton Shirt, Size L"),deal(64,"Men's Pants, Size L"));
 const snap=snapshot(rows,{audience:['men'],clothingSize:['l','xl'],productType:['shirts']});const first=page(snap);assert.equal(first.totalMatching,2);assert.equal(first.results[0].id,'test-61');assert.ok(first.nextCursor);assert.equal(page(snap,first.nextCursor!).results[0].id,'test-62');
});
test('age filters require explicit baby age evidence; age-unknown products remain in unfiltered results',()=>{
 const rows=[deal(1,'Baby Cotton Onesie, 0-3 Months','kids'),deal(2,'Baby Cotton Onesie, 6-12 Months','kids'),deal(3,'Baby Cotton Onesie','kids'),deal(4,'Baby shower cupcake toppers 24 pack','kids')];
 const first=page(snapshot(rows,{ageRange:['0-3m'],category:'kids'}));assert.equal(first.totalMatching,1);assert.equal(first.results[0].id,'test-1');assert.equal(page(snapshot(rows)).totalMatching,4);
});
test('waist size uses explicit pants evidence and keeps numeric model IDs out',()=>{
 const rows=[deal(1,"Men's Jeans 32W x 30L"),deal(2,"Men's Jeans Style 32 30 Pack"),deal(3,"Men's Jeans Waist 34 Inches")];
 assert.equal(page(snapshot(rows,{clothingSize:['waist-32']})).results[0].id,'test-1');assert.equal(page(snapshot(rows,{clothingSize:['waist-32']})).totalMatching,1);
});
test('shopping selections canonicalize in browser links, request identity and API parsing',()=>{
 const query=engine.normalizeQuery({productType:['shirts','shirts'],clothingSize:['xl','s'],audience:['women']});
 assert.deepEqual(query.clothingSize,['s','xl']);assert.deepEqual(query.productType,['shirts']);
 const restored=readExplorerFilters(new URL(filterShareUrl('https://example.test',{...defaultExplorerFilters,...canonicalShoppingFilters(query)})).search);
 assert.deepEqual(restored.clothingSize,['s','xl']);
 const wire=feedQueryParams(query);assert.deepEqual(engine.queryFromParams(wire).query.clothingSize,['s','xl']);
 assert.notEqual(feedQueryKey(query),feedQueryKey({...query,clothingSize:['m']}));assert.equal(feedQueryKey(query),feedQueryKey({...query,clothingSize:['xl','s','s']}));
});
test('malformed facets reject API requests while a bad shared field cannot erase independent valid filters',()=>{
 for(const input of [{clothingSize:'l'},{ageRange:['all']},{audience:[null]},{productType:['shirts',{}]}])assert.throws(()=>canonicalShoppingFilters(input));
 for(const params of ['ageRange=18m','clothingSize=s&clothingSize=l','audience=','productType=unknown'])assert.throws(()=>engine.queryFromParams(new URLSearchParams(params)));
 assert.deepEqual(shoppingFiltersFromParams(new URLSearchParams('ageRange=bad&clothingSize=s'),false),{clothingSize:['s']});
});
test('a cursor cannot be reused under another query-bound snapshot; facets suppress home-only personalization',()=>{
 const rows=[deal(1,"Men's Shirt Size L"),deal(2,"Men's Shirt Size XL")],s=snapshot(rows),first=page(s);
 const prepared=engine.prepareCatalog({deals:rows,sources:[],updatedAt:new Date(now).toISOString(),scanning:false},{revision:'test',asOf:now});
 const filtered=engine.createQuerySnapshot(prepared,{clothingSize:['l']},{id:'shopping-filtered'});
 assert.equal(engine.page(filtered,{limit:1,now,cursor:first.nextCursor!}).ok,false);
 assert.equal(engine.normalizeQuery({clothingSize:['l'],preferredStores:[]}).preferredStores,undefined);
});
