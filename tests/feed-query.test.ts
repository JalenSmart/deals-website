import test from 'node:test';
import assert from 'node:assert/strict';
import {createFeedEngine,cursorSnapshotId,type Deal,type Catalog,type FeedQuery,type QuerySnapshot,type PageResult} from '../lib/feed-query';
import {bestCouponPlan} from '../lib/coupons';
import {categoryIds} from '../lib/catalog';
import {giveawayLabel} from '../lib/giveaway-labels';
import {encodeSnapshot,decodeSnapshot} from '../lib/feed-codec';
import type {PreparedCatalog} from '../lib/feed-query';
const engine=createFeedEngine({categoryIds,bestCouponPlan});
const now=Date.parse('2026-09-13T12:00:00Z');
const iso=(n:number)=>new Date(n).toISOString();
const conditions=['new','used','open-box','refurbished','unknown'] as const;
function deal(index:number,patch:Partial<Deal>={}):Deal{
  const price=(index%2500)/100,originalPrice=index%8===0?null:price+5+(index%30);
  return {id:'deal-'+String(index).padStart(5,'0'),source:index%3?'amazon':'bestbuy',retailer:index%3?'Amazon':'Best Buy',retailerId:index%3?'amazon':'bestbuy',
    title:`${index%2?'OLED monitor':'Running shoes'} ${index}`,category:categoryIds[index%categoryIds.length],price,originalPrice,currency:'USD',discount:originalPrice?Math.round((1-price/originalPrice)*100):null,
    image:`https://images.example.test/${index}.jpg`,imageFallbacks:['https://images.example.test/fallback-long.jpg'],url:`https://example.test/product/${index}`,condition:conditions[index%5],availability:'unknown',
    firstSeen:iso(now-(index%240)*60000),lastChecked:iso(now-30000),availableAt:null,endsAt:null,coupon:null,note:'Detailed offer instructions '.repeat(50),reference:'Store reference',
    ...(index%11===0?{sourceLocation:{postalCode:'10001',storeId:'123'}}:{}),...patch};
}
function catalog(deals:Deal[]):Catalog{return {deals,sources:[{id:'amazon',name:'Amazon',state:'live',count:999999,checkedAt:iso(now),lastSuccess:iso(now),message:'Responding'},{id:'bestbuy',name:'Best Buy',state:'error',count:999999,checkedAt:iso(now),lastSuccess:iso(now-3600000),message:'Retry pending'}],updatedAt:iso(now),scanning:true};}
function prepared(deals:Deal[],options:Record<string,unknown>={}){return engine.prepareCatalog(catalog(deals),{revision:'revision-a',asOf:now,...options});}
function snapshot(deals:Deal[],query:unknown={},options:Record<string,unknown>={}){return engine.createQuerySnapshot(prepared(deals),query,{id:'snapshot-a',...options});}
function page(s:QuerySnapshot,options:Record<string,unknown>={}){const result=engine.page(s,{now,...options});assert.equal(result.ok,true);return result as Extract<PageResult,{ok:true}>;}
const ids=(rows:{id:string}[])=>rows.map(x=>x.id);
function reference(deals:readonly Deal[],query:FeedQuery){
  const plans=new Map(deals.map(d=>[d.id,bestCouponPlan(d,now)]));
  const priced=new Map(deals.map(d=>{const price=query.includeCoupons?plans.get(d.id)?.price??d.price:d.price,ref=d.originalPrice??d.price;return [d.id,{...d,price,originalPrice:ref>price?ref:null,discount:ref>price?Math.round((1-price/ref)*100):d.discount}];}));
  const saving=(d:Deal)=>d.originalPrice===null?0:Math.max(0,d.originalPrice-d.price);
  const rank=(d:Deal)=>(d.discount??0)*.65+Math.min(25,saving(d)/10)+Math.max(0,10-(now-Date.parse(d.priceChangedAt||d.firstSeen))/3600000);
  const filtered=deals.filter(d=>d.availability!=='out-of-stock'&&(!d.endsAt||Date.parse(d.endsAt)>now)&&(query.category==='all'||d.category===query.category)&&(query.retailer==='all'||d.retailerId===query.retailer)&&(query.condition==='all'||d.condition===query.condition)&&(query.maxPrice===null||priced.get(d.id)!.price<=query.maxPrice)&&(!query.minDiscount||(priced.get(d.id)!.discount??0)>=query.minDiscount)&&`${d.title} ${d.retailer}`.toLowerCase().includes(query.query.toLowerCase()));
  filtered.sort((a,b)=>query.sort==='newest'?Date.parse(b.priceChangedAt||b.firstSeen)-Date.parse(a.priceChangedAt||a.firstSeen):query.sort==='discount'?(priced.get(b.id)!.discount??-1)-(priced.get(a.id)!.discount??-1):query.sort==='price'?priced.get(a.id)!.price-priced.get(b.id)!.price:query.sort==='savings'?saving(priced.get(b.id)!)-saving(priced.get(a.id)!):rank(priced.get(b.id)!)-rank(priced.get(a.id)!));
  const candidates=[...filtered].filter(d=>d.price>0&&d.originalPrice).sort((a,b)=>saving(b)-saving(a)),counts=new Map<string,number>(),highlights:Deal[]=[];
  for(const d of candidates){const count=counts.get(d.category)||0;if(count>=2)continue;highlights.push(d);counts.set(d.category,count+1);if(highlights.length===24)break;}
  if(highlights.length<24){const seen=new Set(ids(highlights));for(const d of candidates){if(!seen.has(d.id))highlights.push(d);if(highlights.length===24)break;}}
  highlights.sort((a,b)=>Date.parse(a.priceChangedAt||a.firstSeen)-Date.parse(b.priceChangedAt||b.firstSeen)||a.id.localeCompare(b.id));
  return {filtered,highlights,priced};
}
const tenThousand=Array.from({length:10000},(_,i)=>deal(i,i%19===0?{promotions:[{id:'coupon-'+i,code:'SAVE',label:'Extra',type:'amount',value:3,requirements:['Membership required.','Apply the code at checkout.'],stackWith:[]}]}:{}));

test('giveaway type and source deadline survive listing projection and stored snapshot roundtrip',async()=>{
 const input=(['game','loot','playtest'] as const).map((giveawayType,i)=>deal(i,{source:'gamerpower',retailerId:'giveaways',price:0,originalPrice:null,discount:null,giveawayType,giveawayEndsText:'2026-09-17 23:59:00'}));
 const restored=await decodeSnapshot(await encodeSnapshot(snapshot(input))) as QuerySnapshot;
 const result=page(restored);
 assert.deepEqual(result.results.map(giveawayLabel),['Game giveaway','DLC / in-game item','Playtest access']);
 for(const row of result.results){assert.equal(row.giveawayEndsText,'2026-09-17 23:59:00');assert.equal(row.originalPrice,null);assert.equal(row.discount,null);assert.equal(row.filterSavings,0);}
 const unrelated=page(snapshot([deal(4,{source:'walmart',giveawayType:'loot',giveawayEndsText:'wrong'})])).results[0];
 assert.equal(unrelated.giveawayType,undefined);assert.equal(unrelated.giveawayEndsText,undefined);
});

test('price context filters intersect source ZIP and coupons before ranking and pagination',()=>{
 const input=[deal(1,{priceContext:'online-advertised'}),deal(2,{priceContext:'warehouse-advertised'}),deal(3,{priceContext:'source-location',sourceLocation:{postalCode:'01001'}}),deal(4),deal(5,{priceContext:'source-location',sourceLocation:{postalCode:'01001'},price:40,originalPrice:70,promotions:[{id:'save',code:'SAVE',label:'Save',type:'amount',value:30,requirements:['Membership'],stackWith:[]}]}),deal(6,{priceContext:'source-location',sourceLocation:{postalCode:'90210'}})];
 for(const context of ['online-advertised','warehouse-advertised','source-location','unspecified']){
   const expected=input.filter(d=>(d.priceContext??'unspecified')===context),s=snapshot(input,{priceContext:context});
   const first=page(s,{limit:1}),second=first.nextCursor?page(s,{limit:1,cursor:first.nextCursor}):null;
   assert.equal(first.totalMatching,expected.length);assert.equal(first.summary.totalCurrent,input.length);
   assert([...first.results,...first.highlights,...(second?.results??[])].every(d=>(d.priceContext??'unspecified')===context));
 }
 assert.equal(page(snapshot(input,{priceContext:'source-location',sourceZip:'01001',maxPrice:15})).totalMatching,2);
 assert.equal(page(snapshot(input,{priceContext:'source-location',sourceZip:'01001',maxPrice:15,includeCoupons:false})).totalMatching,1);
 assert.equal(page(snapshot(input,{priceContext:'warehouse-advertised',sourceZip:'01001'})).totalMatching,0);
 assert.deepEqual(engine.normalizeQuery({priceContext:'all'}),engine.normalizeQuery({}));
 for(const value of ['in-stock','local','',false,{}])assert.throws(()=>engine.normalizeQuery({priceContext:value}));
 for(const query of ['priceContext=source-location&priceContext=online-advertised','priceContext=local'])assert.throws(()=>engine.queryFromParams(new URLSearchParams(query)));
 assert.equal(engine.queryFromParams(new URLSearchParams('priceContext=warehouse-advertised')).query.priceContext,'warehouse-advertised');
});

test('10,000 rows match every current explicit sort and combined filter exactly',()=>{
  const base=prepared(tenThousand);
  for(const sort of ['best','newest','discount','savings','price'])for(const filters of [{},{query:'OLED',retailer:'amazon'},{category:'electronics',condition:'new',maxPrice:20,minDiscount:50},{maxPrice:0},{query:'  monitor  '},{minDiscount:90,includeCoupons:false}]){
    const query=engine.normalizeQuery({...filters,sort}),expected=reference(tenThousand,query),s=engine.createQuerySnapshot(base,query,{id:'matrix-'+sort}),result=page(s,{limit:48});
    assert.equal(result.totalMatching,expected.filtered.length);assert.deepEqual(ids(result.results),ids(expected.filtered.slice(0,48)));assert.deepEqual(ids(result.highlights),ids(expected.highlights));
  }
});
test('default returns24 results and up to24 highlights; maximum page is48',()=>{
  const s=snapshot(tenThousand);assert.equal(page(s).results.length,24);assert.equal(page(s).highlights.length,24);assert.equal(page(s,{limit:48}).results.length,48);
  for(const limit of [0,49,1.5,NaN,Infinity])assert.throws(()=>page(s,{limit}));
});
test('ending soon orders reported expiries across pages, leaving unknown dates last',()=>{
  const input=[deal(1),deal(2,{endsAt:iso(now+100000)}),deal(3,{endsAt:iso(now+1000)}),deal(4),deal(5,{endsAt:iso(now)}),deal(6,{endsAt:'invalid'})];
  const s=snapshot(input,{sort:'ending-soon'}),first=page(s,{limit:2});
  assert.deepEqual(ids(first.results),[input[2].id,input[1].id]);
  assert.deepEqual(ids(page(s,{limit:2,cursor:first.nextCursor}).results),[input[0].id,input[3].id]);
  assert.deepEqual(ids(page(s,{now:now+2000,limit:4}).results),[input[1].id,input[0].id,input[3].id]);
  assert.equal(engine.queryFromParams(new URLSearchParams('sort=ending-soon')).query.sort,'ending-soon');
});
test('highest price respects eligible coupon prices and the coupon toggle',()=>{
  const input=[deal(1,{price:90,originalPrice:120}),deal(2,{price:100,originalPrice:120,promotions:[{id:'coupon',code:'SAVE30',label:'Thirty off',type:'amount',value:30,requirements:['Apply at checkout.'],stackWith:[]}]})];
  assert.deepEqual(ids(page(snapshot(input,{sort:'price-desc'})).results),[input[0].id,input[1].id]);
  assert.deepEqual(ids(page(snapshot(input,{sort:'price-desc',includeCoupons:false})).results),[input[1].id,input[0].id]);
  assert.equal(engine.queryFromParams(new URLSearchParams('sort=price-desc')).query.sort,'price-desc');
});
test('all-catalog category/store/source/ZIP counts ignore active filters',()=>{
  const input=[deal(1,{category:'electronics',sourceLocation:{postalCode:'10001'}}),deal(2,{category:'gaming',retailerId:'bestbuy',retailer:'Best Buy',source:'bestbuy',sourceLocation:{postalCode:'10001'}}),deal(3,{availability:'out-of-stock',sourceLocation:{postalCode:'10001'}}),deal(4,{endsAt:iso(now)}),deal(5,{category:'electronics',sourceLocation:{postalCode:'10002'}})];
  const result=page(snapshot(input,{category:'gaming'}));assert.equal(result.totalMatching,1);assert.equal(result.summary.totalCurrent,3);
  assert.deepEqual(result.summary.categories.filter(x=>x.count),[{id:'all',count:3},{id:'electronics',count:2},{id:'gaming',count:1}]);
  assert.deepEqual(result.summary.retailers,[{id:'amazon',name:'Amazon',count:2},{id:'bestbuy',name:'Best Buy',count:1}]);
  assert.deepEqual(result.summary.sources.map(s=>({id:s.id,count:s.count,state:s.state})),[{id:'amazon',count:2,state:'live'},{id:'bestbuy',count:1,state:'error'}]);
  assert.deepEqual(result.summary.localZipCounts,[{postalCode:'10001',count:2},{postalCode:'10002',count:1}]);
});
test('10,000-row traversal remains exact while latest live revision changes',()=>{
  const s=snapshot(tenThousand,{sort:'price'}),expected=ids(reference(tenThousand,engine.normalizeQuery({sort:'price'})).filtered),seen:string[]=[];
  let cursor:string|null=null;let pages=0;
  do{const result=page(s,{cursor,limit:48,latestRevision:'new-live-revision-'+pages});assert.equal(result.snapshot.hasNewerRevision,true);seen.push(...ids(result.results));cursor=result.nextCursor;pages++;}while(cursor);
  assert.deepEqual(seen,expected);assert.equal(new Set(seen).size,10000);assert.equal(pages,209);
});
test('a cursor cannot silently apply its offset to a replaced snapshot or revision',()=>{
  const old=snapshot(tenThousand),first=page(old),changed=engine.createQuerySnapshot(engine.prepareCatalog(catalog([deal(99999),...tenThousand.slice(1)]),{revision:'revision-b',asOf:now}),{},{id:'snapshot-b'});
  assert.equal(cursorSnapshotId(first.nextCursor!),'snapshot-a');
  assert.deepEqual(engine.page(changed,{cursor:first.nextCursor,now}),{ok:false,code:'RESET_REQUIRED',reason:'snapshot-changed',resetCursor:null});
  const changedFilters=engine.createQuerySnapshot(prepared(tenThousand),{query:'OLED'},{id:'different-query'});
  assert.equal(engine.page(changedFilters,{cursor:first.nextCursor,now}).ok,false);
});
test('expired snapshots require reset rather than partial pages',()=>{
  const s=snapshot([deal(1)]);assert.equal(engine.page(s,{now:s.expiresAt}).ok,false);assert.throws(()=>page(s,{now:now-1}));
});
test('per-row expiry advances original cursor positions without duplicate/omitted survivors',()=>{
  const input=Array.from({length:100},(_,i)=>deal(i,{price:i,endsAt:i%3===0?iso(now+1000):null,sourceLocation:{postalCode:'10001'}}));
  const s=snapshot(input,{sort:'price'}),first=page(s),second=page(s,{cursor:first.nextCursor,now:now+2000});
  const remaining:string[]=[];let cursor=first.nextCursor;
  do{const p=page(s,{cursor,now:now+2000});remaining.push(...ids(p.results));cursor=p.nextCursor;}while(cursor);
  assert.deepEqual(remaining,ids(input.slice(24).filter((_,i)=>(i+24)%3!==0)));assert.equal(new Set([...ids(first.results),...remaining]).size,24+remaining.length);
  assert.equal(second.totalMatching,66);assert.equal(second.summary.totalCurrent,66);assert.deepEqual(second.summary.localZipCounts,[{postalCode:'10001',count:66}]);
});
test('persisted storage TTL is enforced even when endsAt is null',()=>{
  const input=[deal(1),deal(2),deal(3)],base=prepared(input,{storageExpiresAt:new Map([[input[0].id,now-1],[input[1].id,now+1000],[input[2].id,now+120000]])}),s=engine.createQuerySnapshot(base,{},{id:'ttl-snapshot'});
  assert.equal(page(s).totalMatching,2);assert.deepEqual(ids(page(s,{now:now+1000}).results),[input[2].id]);
});
test('coupon projection preserves exact stacking totals and eligibility while excluding heavy data',()=>{
  const input=deal(10,{price:100,originalPrice:150,coupon:'Claim eligible offer',membershipRequired:true,priceContext:'source-location',promotions:[
    {id:'a',code:'A',label:'Extra20%',type:'percent',value:20,requirements:['Members only.'],stackWith:['b'],applicationOrder:1},
    {id:'b',code:'B',label:'Ten off',type:'amount',value:10,requirements:['Apply B.'],stackWith:['a'],applicationOrder:2},
  ]});
  const result=page(snapshot([input],{maxPrice:75,minDiscount:50}));assert.equal(result.totalMatching,1);const row=result.results[0];
  assert.equal(row.price,100);assert.equal(row.filterPrice,70);assert.equal(row.filterDiscount,53);assert.deepEqual(row.coupon,{price:70,savings:30,requiresEligibility:true,requirements:['Members only.','Apply B.']});
  for(const key of ['note','promotions','url','sourceLocation','reference','availableAt'])assert.equal(key in row,false);
  assert.deepEqual(row.imageFallbacks,input.imageFallbacks);assert.notEqual(row.imageFallbacks,input.imageFallbacks);
  assert.equal(row.membershipRequired,true);assert.equal(row.priceContext,'source-location');assert.equal(row.validUntil,now+120000);
});
test('disabling coupon filters preserves the coupon display but restores base filter prices',()=>{
  const d=deal(1,{price:50,originalPrice:null,source:'newegg',coupon:'Extra 20% off with code SAVE20'});
  const withCoupons=page(snapshot([d],{maxPrice:45})),withoutCoupons=page(snapshot([d],{maxPrice:45,includeCoupons:false}));
  assert.equal(withCoupons.results[0].filterPrice,40);assert.equal(withoutCoupons.totalMatching,0);
  assert.equal(page(snapshot([d],{includeCoupons:false})).results[0].coupon!.price,40);
});
test('photo fallbacks survive a stored snapshot without leaking mutable arrays between pages',async()=>{
  const input=deal(2,{imageFallbacks:['https://example.test/a.jpg','https://example.test/a.jpg','','https://example.test/b.jpg','https://example.test/c.jpg','https://example.test/d.jpg','https://example.test/e.jpg']});
  const prepared=engine.prepareCatalog(catalog([input]),{revision:'photos',asOf:now});
  const decoded=await decodeSnapshot(await encodeSnapshot(prepared)) as PreparedCatalog;
  const snap=engine.createQuerySnapshot(decoded,{}, {id:'photos'});
  const first=page(snap).results[0];
  assert.deepEqual(first.imageFallbacks,['https://example.test/a.jpg','https://example.test/b.jpg','https://example.test/c.jpg','https://example.test/d.jpg']);
  (first.imageFallbacks as string[]).push('https://example.test/mutated.jpg');
  input.imageFallbacks!.push('https://example.test/changed-source.jpg');
  assert.equal(page(snap).results[0].imageFallbacks!.length,4);
});
test('known coupon expiration updates plan without resetting unrelated pages',()=>{
  const d=deal(1,{price:100,originalPrice:150,promotions:[{id:'brief',code:null,label:'Soon ending',type:'amount',value:30,requirements:['Claim before end.'],stackWith:[],expiresAt:iso(now+1000)},{id:'long',code:null,label:'Longer offer',type:'amount',value:10,requirements:['Other eligibility.'],stackWith:[],expiresAt:iso(now+100000)}]});
  const s=snapshot([d]);assert.equal(page(s).results[0].coupon!.price,70);const later=page(s,{now:now+1000});assert.equal(later.results[0].coupon!.price,90);assert.equal(later.results[0].filterPrice,90);assert.equal(later.results[0].validUntil,now+100000);
  const constrained=snapshot([d],{maxPrice:80});assert.equal(page(constrained).totalMatching,1);assert.equal(page(constrained,{now:now+1000}).totalMatching,0);assert.equal(page(constrained,{now:now+1000}).summary.totalCurrent,1);
});
test('expired explicit coupon text is not presented as a live conditional offer',()=>{
  const d=deal(1,{coupon:'Old code',promotions:[{id:'old',code:'OLD',label:'Old code',type:'amount',value:1,requirements:[],stackWith:[],expiresAt:iso(now+1000)}]});
  const s=snapshot([d]);assert.equal(page(s).results[0].couponText,'Additional offer · review terms');assert.equal(page(s,{now:now+1000}).results[0].couponText,null);
});
test('full filtered personalization runs before pagination, with coupon-aware scoring',()=>{
  const input=Array.from({length:200},(_,i)=>deal(i,{category:i%2?'gaming':'electronics'}));let seen=0;
  const s=snapshot(input,{category:'electronics'},{personalize:(all:any[],context:any)=>{seen=all.length;assert.ok(all.every(d=>d.category==='electronics'));assert.equal(context.asOf,now);assert.ok(Number.isFinite(context.scoreDeal(all[0])));return [...all].reverse();}});
  assert.equal(seen,100);assert.equal(page(s).personalized,true);assert.deepEqual(ids(page(s).results),ids(reference(input,engine.normalizeQuery({category:'electronics'})).filtered.reverse().slice(0,24)));
  let calls=0;for(const sort of ['price','newest','discount','savings'])page(snapshot(input,{sort},{personalize:()=>{calls++;throw new Error('must not run');}}));assert.equal(calls,0);
});
test('personalization cannot inject, omit or duplicate filtered candidates',()=>{
  for(const personalize of [(all:any[])=>all.slice(1),(all:any[])=>[...all,all[0]],(all:any[])=>[...all.slice(1),{id:'foreign'}]])assert.throws(()=>snapshot([deal(1),deal(2)],{},{personalize}));
});
test('snapshot preparation and page reads do not mutate or retain mutable input objects',()=>{
  const input=catalog([deal(1,{promotions:[{id:'x',code:null,label:'x',type:'amount',value:.01,requirements:['Original requirement'],stackWith:[]}]})]),saved=structuredClone(input),base=engine.prepareCatalog(input,{revision:'r1',asOf:now}),s=engine.createQuerySnapshot(base,{},{id:'s1'});
  assert.deepEqual(input,saved);input.deals[0].title='Changed';input.sources[0].message='Changed';input.deals[0].promotions![0].requirements[0]='Changed';
  const first=page(s);assert.equal(first.results[0].title,saved.deals[0].title);assert.equal(first.results[0].coupon!.requirements[0],'Original requirement');assert.equal(first.summary.sources[0].message,'Responding');
  first.results[0].title='Changed response';first.summary.sources[0].message='Changed response';assert.notEqual(page(s).results[0].title,'Changed response');assert.notEqual(page(s).summary.sources[0].message,'Changed response');
});
test('query snapshots survive JSON persistence without infinity/null corruption',()=>{
  const original=snapshot(tenThousand.slice(0,100));const restored=JSON.parse(JSON.stringify(original));assert.deepEqual(page(restored),page(original));
});
test('one persisted PreparedCatalog reconstructs deterministic query cursors across requests',()=>{
  const original=prepared(tenThousand),restored=JSON.parse(JSON.stringify(original)),query={query:'OLED',sort:'discount',minDiscount:20},id='11111111-1111-4111-8111-111111111111.abcdef0123456789abcdef0123456789';
  const first=engine.createQuerySnapshot(original,query,{id}),rebuilt=engine.createQuerySnapshot(restored,query,{id});
  assert.deepEqual(page(first),page(rebuilt));const cursor=page(first).nextCursor;
  assert.deepEqual(page(first,{cursor,now:now+30000}),page(rebuilt,{cursor,now:now+30000}));
  assert.equal(JSON.stringify(original).includes('"query"'),false);
});
test('source health projection cannot leak private cursor/lease fields',()=>{
  const input=catalog([deal(1)]);Object.assign(input.sources[0],{cursor:'private-value',scopeIds:['private-id'],lease:'secret-token'});
  const result=page(engine.createQuerySnapshot(engine.prepareCatalog(input,{revision:'r1',asOf:now}),{},{id:'s1'}));const text=JSON.stringify(result);for(const secret of ['private-value','private-id','secret-token'])assert.equal(text.includes(secret),false);
});
test('10,000-item default response is bounded independently of catalog body size',()=>{
  const result=page(snapshot(tenThousand)),full=Buffer.byteLength(JSON.stringify(catalog(tenThousand))),projected=Buffer.byteLength(JSON.stringify(result));
  assert.ok(projected<100000,`projected ${projected} bytes`);assert.ok(projected/full<.02);console.log(JSON.stringify({fixtureRows:10000,fullBytes:full,pagedBytes:projected,reductionPercent:Number((100*(1-projected/full)).toFixed(2))}));
});
test('API parameter parsing rejects duplicates, unknowns and malformed numbers',()=>{
  const result=engine.queryFromParams(new URLSearchParams('q=OLED&category=electronics&retailer=cs-6&condition=unknown&maxPrice=0&minDiscount=20&sort=price&includeCoupons=false&limit=48'));
  assert.equal(result.query.maxPrice,0);assert.equal(result.query.includeCoupons,false);assert.equal(result.limit,48);
  for(const text of ['limit=49','limit=0','limit=1.5','limit=1e2','maxPrice=-1','maxPrice=Infinity','maxPrice=0x10','minDiscount=101','includeCoupons=0','q=a&q=b','oops=1','condition=broken','category=invalid','retailer=../x','sort=random','q='+('x'.repeat(161)),'q=%00','cursor=abc'])assert.throws(()=>engine.queryFromParams(new URLSearchParams(text)),text);
});
test('cursor malformation and inconsistent continuation sizes fail without unbounded output',()=>{
  const s=snapshot(tenThousand),first=page(s);
  for(const cursor of ['bad','p1.----','p1.'+'x'.repeat(1100)])assert.throws(()=>page(s,{cursor}));assert.throws(()=>page(s,{cursor:first.nextCursor,limit:48}));
  const forged='p1.'+btoa(JSON.stringify({v:1,s:s.id,r:s.revision,o:999999999,l:24})).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');assert.throws(()=>page(s,{cursor:forged}));
});
test('empty results and catalogs return usable zero summaries',()=>{
  const empty=page(snapshot([]));assert.equal(empty.totalMatching,0);assert.equal(empty.summary.totalCurrent,0);assert.equal(empty.summary.categories.length,categoryIds.length+1);assert.equal(empty.nextCursor,null);assert.deepEqual(empty.results,[]);assert.deepEqual(empty.highlights,[]);
  assert.equal(page(snapshot([deal(1)],{retailer:'unconnected-store'})).totalMatching,0);
});
test('un-normalized catalog identities and ranking timestamps are rejected',()=>{
  assert.throws(()=>prepared([deal(1),deal(1)]));assert.throws(()=>prepared([deal(1,{price:NaN})]));assert.throws(()=>prepared([deal(1,{priceChangedAt:'invalid'})]));assert.throws(()=>prepared([deal(1)],{storageExpiresAt:new Map([['deal-00001',NaN]])}));
  assert.throws(()=>prepared([deal(1),deal(2)],{storageExpiresAt:new Map([['deal-00001',now+10000]])}));
});
