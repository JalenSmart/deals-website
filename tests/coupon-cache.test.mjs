import {runFeedModule} from './feed-module-harness.mjs';
import test from 'node:test';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setTimeout as pause} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import vm from 'node:vm';
const site=process.env.COUPON_TEST_SITE||fileURLToPath(new URL('../',import.meta.url));
const productIdentity=await import(pathToFileURL(site+'/lib/product-identity.js').href);
const cartIdentity=await import(pathToFileURL(site+'/lib/cart-identity.ts').href);
const security=await import(pathToFileURL(site+'/lib/security.ts').href);
const {readCouponPage}=await import(pathToFileURL(site+'/lib/coupon-request.ts').href);
const {cartOfferFromCandidate}=await import(pathToFileURL(site+'/lib/cart-offers.ts').href);
const {evaluateCart}=await import(pathToFileURL(site+'/lib/cart-engine.ts').href);
const require=createRequire(site+'/package.json'),ts=require('typescript');
const compiled={};for(const name of ['coupons','coupon-catalog','coupon-feed'])compiled[name]=ts.transpileModule(await readFile(name==='coupon-feed'&&(process.env.COUPON_FEED_MODULE)?process.env.COUPON_FEED_MODULE:`${site}/lib/${name}.ts`,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const epoch=Date.parse('2026-09-13T18:00:01.000Z');
const deal=(id='walmart-123',extra={})=>({id,source:'walmart',retailer:'Walmart',retailerId:'walmart',title:'Example product '+id,category:'electronics',price:20,originalPrice:30,currency:'USD',discount:33,image:'',url:'https://www.walmart.com/ip/123',condition:'unknown',availability:'unknown',firstSeen:new Date(epoch-1000).toISOString(),lastChecked:new Date(epoch-1000).toISOString(),availableAt:null,endsAt:null,coupon:null,note:null,reference:'Source',validUntil:epoch+120000,couponCandidates:[{id:'offer-'+id,title:'Extra saving',code:null,requirements:['Check terms'],additionalSavingCents:100}],...extra});
function shared(){return {clock:epoch,rev:'revision-a',deals:[deal()],records:new Map(),locks:new Map(),counts:{read:0,get:0,put:0,claim:0,release:0,encode:0,decode:0,revision:0},reads:[],writes:[],readError:null,beforeRead:null,onGet:null,onDecode:null,activeTimers:new Map(),timerDelays:[],clearedTimers:[],projections:0};}
function isolate(s){
 const modules={};class Clock extends Date{static now(){return s.clock;}}
 const globals={Date:Clock,URLSearchParams,crypto,console,Error,TypeError,RangeError,
 setTimeout:(fn,ms)=>{const handle=setTimeout(()=>{s.activeTimers.delete(handle);fn();},ms);s.activeTimers.set(handle,ms);s.timerDelays.push(ms);return handle;},
 clearTimeout:handle=>{assert.notEqual(handle,undefined);if(s.activeTimers.has(handle)){s.clearedTimers.push(s.activeTimers.get(handle));s.activeTimers.delete(handle);}clearTimeout(handle);}};
 const run=(name,deps)=>{const exports={};runFeedModule(compiled[name],{...globals,exports,require:key=>{if(key==='cloudflare:workers')return {waitUntil:()=>{}};if(!(key in deps))throw Error(key);return deps[key];}});return exports;};
 modules.coupons=run('coupons',{});modules.catalog=run('coupon-catalog',{'./coupons':modules.coupons,'./product-identity.js':productIdentity,'./cart-identity':cartIdentity});
 const storage={
  readDeals:async()=>{s.counts.read++;await s.beforeRead?.();if(s.readError)throw s.readError;return structuredClone(s.deals);},
  getRecord:async key=>{s.counts.get++;s.reads.push(key);const hook=await s.onGet?.(key);if(hook?.override)return hook.value;const record=s.records.get(key);return record&&record.expiresAt>s.clock?structuredClone(record.value):null;},
  putRecord:async(key,kind,value,expiresAt)=>{s.counts.put++;s.writes.push({key,kind,expiresAt});s.records.set(key,{value:structuredClone(value),expiresAt});},
  claim:async(key,owner,ttl)=>{s.counts.claim++;const lock=s.locks.get(key);if(lock&&lock.until>s.clock)return false;s.locks.set(key,{owner,until:s.clock+ttl});return true;},
  release:async(key,owner)=>{s.counts.release++;if(s.locks.get(key)?.owner===owner)s.locks.delete(key);},
 };
 const codec={encodeSnapshot:async rows=>{s.counts.encode++;return {encoding:'test-json',data:JSON.stringify(rows)};},decodeSnapshot:async record=>{s.counts.decode++;return s.onDecode?await s.onDecode(record):JSON.parse(record.data);}};
 const exports=run('coupon-feed',{'./storage':storage,'./feed-codec':codec,'./security':{...security,digest:async value=>{await s.onDigest?.(value);return security.digest(value);}},'./coupon-catalog':{...modules.catalog,projectCouponCandidates:(...args)=>{s.projections++;return modules.catalog.projectCouponCandidates(...args);}},'./scanner':{revision:async()=>{s.counts.revision++;return s.rev;}}});
 return params=>exports.couponFeed(new URLSearchParams(params));
}

test('Same bucket and revision reuse one full projection across query/page/ID filters',async()=>{
 const s=shared();s.deals=[deal(),deal('walmart-456')];const feed=isolate(s);
 assert.equal((await feed('')).total,2);assert.equal((await feed('q=walmart-123')).total,1);assert.equal((await feed('dealIds=walmart-456&retailer=walmart')).rows[0].dealId,'walmart-456');await feed('page=9999');
 assert.equal(s.counts.read,1);assert.equal(s.counts.put,1);assert.equal(s.counts.encode,1);assert.equal(s.counts.decode,0);assert.equal(s.locks.size,0);
 assert.ok(s.writes.every(entry=>!entry.key.includes('q=')&&!entry.key.includes('walmart-123')));
});
test('New isolate reuses shared encoded catalog without reading products',async()=>{
 const s=shared(),a=isolate(s);const expected=await a('');const b=isolate(s),actual=await b('');
 assert.equal(JSON.stringify(actual),JSON.stringify(expected));assert.equal(s.counts.read,1);assert.equal(s.counts.put,1);assert.equal(s.counts.decode,1);
});

test('long source identities survive shared projection, browser validation and conditional cart calculation',async()=>{
 for(const candidateId of ['a'.repeat(262),'a'.repeat(300),'雪'.repeat(300),['a'.repeat(80),'b'.repeat(80),'c'.repeat(80)].join(':')]){
  const s=shared(),itemId='12345678901234567890';
  s.deals=[deal('walmart-'+itemId,{productIdentity:{itemId,sellerId:'seller-A',variantId:'blue',offerId:'listing-A'},couponCandidates:[{id:candidateId,title:'Conditional extra saving',code:null,requirements:['Check exact account eligibility'],additionalSavingCents:135}]})];
  const feed=isolate(s),page=await feed('retailer=walmart&dealIds=walmart-'+itemId);
  const browser=await readCouponPage('retailer=walmart',new AbortController().signal,{fetcher:async()=>new Response(JSON.stringify(page))});
  assert.equal(browser.rows.length,1);const row=browser.rows[0];
  assert.equal(row.candidateId,candidateId);assert.equal(row.dealId,'walmart-'+itemId);assert(row.id.length<=290);
  const offer=cartOfferFromCandidate(row,s.clock);assert(offer);assert.equal(offer.sellerId,'seller-A');assert.equal(offer.variantId,'blue');assert.equal(offer.listingOfferId,'listing-A');
  const input={items:[{key:'item',title:'Synthetic exact item',itemId,sellerId:'seller-A',variantId:'blue',listingOfferId:'listing-A',quantity:1,unitPriceCents:2000}],offers:[offer],shopper:{channel:'shipping',beforeCharges:{shippingCents:null,taxCents:null,feesCents:null}},now:new Date(s.clock).toISOString()};
  const result=evaluateCart(input);assert.equal(result.offerAssessments[0].status,'needs_verification');assert.equal(result.offerAssessments[0].potentialSavingCents,135);assert.equal(result.bestVerifiedPlan.discountCents,0);
  input.items[0].sellerId='different';assert.equal(evaluateCart(input).offerAssessments[0].status,'ineligible');
  const cold=await isolate(s)('retailer=walmart');assert.equal(cold.rows[0].id,row.id);assert.equal(s.counts.read,1);
  s.rev='revision-b';s.deals[0].couponCandidates[0].additionalSavingCents=175;
  const updated=await feed('retailer=walmart');assert.equal(updated.rows[0].id,row.id);assert.equal(updated.rows[0].additionalSavingCents,175);
 }
});

test('compacted IDs stay distinct across candidates and items without reusing the old cache format',async()=>{
 const s=shared(),ids=['x'.repeat(299)+'a','x'.repeat(299)+'b'];
 const candidates=ids.map(id=>({id,title:'Conditional saving',code:null,requirements:[],additionalSavingCents:100}));
 s.deals=[deal('walmart-123',{couponCandidates:candidates}),deal('walmart-456',{couponCandidates:candidates})];
 s.records.set(`coupon-feed-v2:${Math.floor(epoch/30000)}:revision-a`,{expiresAt:epoch+120000,value:{encoding:'test-json',data:'[]'}});
 const page=await isolate(s)('');assert.equal(page.rows.length,4);assert.equal(new Set(page.rows.map(row=>row.id)).size,4);
 for(const row of page.rows){assert.match(row.id,/^coupon-v1:[a-f0-9]{64}$/);assert(ids.includes(row.candidateId));}
 assert.equal(s.counts.read,1);assert(s.writes.every(write=>write.key.startsWith('coupon-feed-v3:')));
});
test('Catalog revision changes within one 30-second bucket immediately reflect withdrawal',async()=>{
 const s=shared(),feed=isolate(s);assert.equal((await feed('')).total,1);
 s.rev='revision-b';s.deals=[];s.clock+=1000;const withdrawn=await feed('');assert.equal(withdrawn.total,0);assert.equal(withdrawn.rows.length,0);assert.equal(s.counts.read,2);
 assert.equal(new Set(s.writes.map(write=>write.key.split(':')[1])).size,1);assert.notEqual(s.writes[0].key,s.writes[1].key);
 assert.equal((await isolate(s)('')).total,0);assert.equal(s.counts.read,2);
});
test('Expired storage TTL and coupon deadlines are filtered on memo hit without catalog rebuild',async()=>{
 const s=shared();s.deals=[deal('walmart-123',{validUntil:epoch+3000}),deal('walmart-456',{couponCandidates:[{id:'limited',title:'Extra saving',code:null,requirements:[],additionalSavingCents:100,expiresAt:new Date(epoch+4000).toISOString()}]})];const feed=isolate(s);
 assert.equal((await feed('')).total,2);s.clock=epoch+3000;assert.equal((await feed('')).total,1);s.clock=epoch+4000;const page=await feed('');assert.equal(page.total,0);assert.equal(page.rows.length,0);assert.equal(page.validUntil,null);assert.equal(s.counts.read,1);
});
test('A shared cache hit also removes rows that expired after serialization',async()=>{
 const s=shared();s.deals=[deal('walmart-123',{validUntil:epoch+3000})];await isolate(s)('');s.clock=epoch+3000;
 assert.equal((await isolate(s)('')).total,0);assert.equal(s.counts.read,1);assert.equal(s.counts.decode,1);
});
test('New bucket refreshes and shared records retain bounded 120-second storage TTL',async()=>{
 const s=shared(),feed=isolate(s);await feed('');assert.equal(s.writes[0].expiresAt,epoch+120000);
 s.clock=epoch+30000;await feed('');assert.equal(s.counts.read,2);assert.equal(s.writes[1].expiresAt,s.clock+120000);assert.notEqual(s.writes[0].key,s.writes[1].key);
});
test('Malformed input fails before revision or storage IO, including forbidden controls',async()=>{
 for(const query of ['other=x','q=a&q=b','page=0','page=-1','page=1.5','page=10001','retailer=https%3A%2F%2Fevil.test','q='+('x'.repeat(121)),'q=%00','q=%01','q=%7f','dealIds=','dealIds=amazon-123','dealIds=walmart-0','dealIds=walmart-001','dealIds='+Array.from({length:51},(_,i)=>'walmart-'+(i+1)).join(',')]){
  const s=shared(),feed=isolate(s);await assert.rejects(feed(query),undefined,query);assert.equal(s.counts.read,0,query);assert.equal(s.counts.get,0,query);assert.equal(s.counts.revision,0,query);
 }
});
test('Contended build does not duplicate catalog work or release another owner lock',async()=>{
 const s=shared();const key=`coupon-feed-v3:${Math.floor(epoch/30000)}:revision-a:build`;s.locks.set(key,{owner:'other',until:epoch+20000});
 await assert.rejects(isolate(s)(''),/refreshing/);assert.equal(s.counts.read,0);assert.equal(s.counts.release,0);assert.equal(s.locks.get(key).owner,'other');
});
test('Failed read releases its lease, does not cache failure, and can recover',async()=>{
 const s=shared(),feed=isolate(s);s.readError=Error('database unavailable');await assert.rejects(feed(''),/database unavailable/);assert.equal(s.locks.size,0);assert.equal(s.counts.put,0);
 s.readError=null;assert.equal((await feed('')).total,1);assert.equal(s.counts.read,2);assert.equal(s.counts.release,2);
});
test('Empty catalogs are cached and do not rebuild on each filter change',async()=>{
 const s=shared();s.deals=[];const feed=isolate(s);await feed('');await feed('q=example');await feed('retailer=walmart');assert.equal(s.counts.read,1);assert.equal(s.counts.put,1);
});

const gate=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const cacheKey=s=>`coupon-feed-v3:${Math.floor(s.clock/30000)}:${s.rev}`;
const publish=(s,rows)=>s.records.set(cacheKey(s),{expiresAt:s.clock+120000,value:{encoding:'test-json',data:JSON.stringify(rows)}});
const projected=(id='walmart-123',validUntil=epoch+60000)=>({id:'coupon-'+id,candidateId:'coupon',dealId:id,source:'walmart',retailerId:'walmart',retailer:'Walmart',title:'Shared example '+id,category:'home',price:20,currency:'USD',checkedAt:new Date(epoch-1000).toISOString(),expiresAt:null,validUntil,code:null,label:'Conditional',requirements:[],scope:'deal',evidence:'needs-verification',origin:'source-candidate',offerType:'text',value:null,additionalSavingCents:100,sourceLabel:'Listing'});

test('Two cold queries in one isolate share one product read, projection and lease',async()=>{
 const s=shared(),started=gate(),finish=gate(),feed=isolate(s);s.deals=[deal(),deal('walmart-456')];s.beforeRead=async()=>{started.resolve();await finish.promise;};
 const first=feed('');await started.promise;const second=feed('dealIds=walmart-456&retailer=walmart');await pause(0);assert.equal(s.counts.read,1);assert.equal(s.counts.claim,1);finish.resolve();
 const [all,basket]=await Promise.all([first,second]);assert.equal(all.total,2);assert.equal(basket.total,1);assert.equal(basket.rows[0].dealId,'walmart-456');assert.equal(s.projections,1);assert.equal(s.counts.encode,1);assert.equal(s.counts.put,1);assert.equal(s.counts.release,1);
});
test('Two cold isolates wait for one shared projection instead of returning immediate busy',async()=>{
 const s=shared(),started=gate(),finish=gate(),a=isolate(s),b=isolate(s);s.beforeRead=async()=>{started.resolve();await finish.promise;};
 const first=a('');await started.promise;const second=b('dealIds=walmart-123');await pause(20);assert.equal(s.counts.read,1);finish.resolve();
 const [all,basket]=await Promise.all([first,second]);assert.equal(all.total,1);assert.equal(basket.total,1);assert.equal(s.projections,1);assert.equal(s.counts.release,1);assert.equal(s.activeTimers.size,0);
});
test('A failed shared product read rejects both callers then permits a clean retry',async()=>{
 const s=shared(),feed=isolate(s);s.readError=Error('database unavailable');const outcomes=await Promise.allSettled([feed(''),feed('q=other')]);assert.ok(outcomes.every(out=>out.status==='rejected'));assert.equal(s.counts.read,1);assert.equal(s.projections,0);assert.equal(s.locks.size,0);assert.equal(s.counts.put,0);
 s.readError=null;assert.equal((await feed('')).total,1);assert.equal(s.counts.read,2);assert.equal(s.counts.put,1);assert.equal(s.counts.release,2);
});
test('Contended wait is bounded, does not reclaim or release foreign lease, and cleans timers',async()=>{
 const s=shared(),feed=isolate(s);s.locks.set(cacheKey(s)+':build',{owner:'other',until:s.clock+20000});const began=performance.now();await assert.rejects(feed(''),/refreshing/);const duration=performance.now()-began;
 assert(duration>=2400&&duration<3600,`duration ${duration}`);assert.equal(s.counts.claim,1);assert.equal(s.counts.read,0);assert.equal(s.projections,0);assert.equal(s.counts.release,0);assert.equal(s.locks.get(cacheKey(s)+':build').owner,'other');assert(s.counts.get<=7);assert.equal(s.activeTimers.size,0);
 s.locks.clear();assert.equal((await feed('')).total,1);assert.equal(s.projections,1);
});
test('A late valid shared record after timeout never starts decode or poisons the next request',async()=>{
 const s=shared(),feed=isolate(s),late=gate();s.locks.set(cacheKey(s)+':build',{owner:'other',until:s.clock+20000});let seen=0;s.onGet=async()=>++seen===2?{override:true,value:await late.promise}:null;
 await assert.rejects(feed(''),/refreshing/);const count=s.counts.get;late.resolve({encoding:'test-json',data:JSON.stringify([projected()])});await pause(10);assert.equal(s.counts.decode,0);assert.equal(s.counts.get,count);assert.equal(s.activeTimers.size,0);
 s.onGet=null;publish(s,[projected('walmart-456')]);const next=await feed('');assert.equal(next.rows[0].dealId,'walmart-456');assert.equal(s.counts.decode,1);
});
test('A late decode is ignored after timeout and cannot populate memo',async()=>{
 const s=shared(),feed=isolate(s),late=gate();s.locks.set(cacheKey(s)+':build',{owner:'other',until:s.clock+20000});let seen=0;s.onGet=async()=>++seen===2?{override:true,value:{encoding:'test-json',data:'[]'}}:null;s.onDecode=()=>late.promise;
 await assert.rejects(feed(''),/refreshing/);late.resolve([projected()]);await pause(10);assert.equal(s.activeTimers.size,0);s.onDecode=null;s.onGet=null;publish(s,[projected('walmart-456')]);assert.equal((await feed('')).rows[0].dealId,'walmart-456');assert.equal(s.counts.decode,2);
});
test('Claim/read publication race reuses completed shared rows without projecting',async()=>{
 const s=shared(),feed=isolate(s);let seen=0;s.onGet=async()=>{if(++seen===1){publish(s,[projected()]);return {override:true,value:null};}return null;};assert.equal((await feed('')).total,1);assert.equal(s.counts.read,0);assert.equal(s.projections,0);assert.equal(s.counts.claim,1);assert.equal(s.counts.release,1);
});
test('Empty shared catalog terminates waiter as success instead of waiting for nonempty results',async()=>{
 const s=shared(),feed=isolate(s);s.locks.set(cacheKey(s)+':build',{owner:'other',until:s.clock+20000});let seen=0;s.onGet=async()=>{if(++seen===2)publish(s,[]);return null;};assert.equal((await feed('')).total,0);assert.equal(s.counts.read,0);assert.equal(s.activeTimers.size,0);
});
test('Different revisions and time buckets never join an old-key in-flight build',async()=>{
 const s=shared(),feed=isolate(s),finish=gate();s.clock+=28000;s.beforeRead=()=>finish.promise;const first=feed('');await pause(0);s.rev='revision-b';const second=feed('');await pause(0);s.clock+=2000;const third=feed('');await pause(0);assert.equal(s.counts.read,3);finish.resolve();await Promise.all([first,second,third]);assert.equal(new Set(s.writes.map(x=>x.key)).size,3);
});
test('Local in-flight key count is capped while callers for an existing key can still join',async()=>{
 const s=shared(),feed=isolate(s),finish=gate();s.beforeRead=()=>finish.promise;const pending=[];for(let i=0;i<4;i++){s.rev='revision-'+i;pending.push(feed(''));await pause(0);}assert.equal(s.counts.read,4);pending.push(feed('q=private-contact-looking-text'));s.rev='fifth';await assert.rejects(feed(''),/refreshing/);assert.equal(s.counts.read,4);finish.resolve();await Promise.all(pending);assert.ok(!JSON.stringify([...s.records]).includes('private-contact-looking-text'));assert.ok(!JSON.stringify(s.writes).includes('q='));
});
test('Late row expiration is still enforced after waiting for shared publication',async()=>{
 const s=shared(),feed=isolate(s);s.locks.set(cacheKey(s)+':build',{owner:'other',until:s.clock+20000});let seen=0;const key=cacheKey(s);s.onGet=async()=>{if(++seen===2){s.clock+=1000;s.records.set(key,{expiresAt:s.clock+120000,value:{encoding:'test-json',data:JSON.stringify([projected('walmart-123',epoch+1000)])}});}return null;};assert.equal((await feed('')).total,0);assert.equal(s.counts.read,0);
});
test('Projection and decoded internal-data failures are server errors, not user-query errors',async()=>{
 const s=shared(),feed=isolate(s);s.deals=Array(100001).fill(deal());await assert.rejects(feed(''),error=>error instanceof Error&&!(error instanceof TypeError)&&!(error instanceof RangeError));assert.equal(s.locks.size,0);s.deals=[deal()];assert.equal((await feed('')).total,1);
 const t=shared();t.records.set(cacheKey(t),{expiresAt:t.clock+120000,value:{data:'{}'}});await assert.rejects(isolate(t)(''),error=>error instanceof Error&&!(error instanceof TypeError));assert.equal(t.counts.claim,0);
});
test('Owner read completing after lease expiry never starts a late projection and next request recovers',async()=>{
 const s=shared(),feed=isolate(s);s.beforeRead=()=>{s.clock+=20001;};await assert.rejects(feed(''),/refreshing/);assert.equal(s.projections,0);assert.equal(s.counts.encode,0);assert.equal(s.counts.put,0);assert.equal(s.locks.size,0);s.beforeRead=null;assert.equal((await feed('')).total,1);assert.equal(s.projections,1);
});
test('Late original owner cannot delete a replacement lease',async()=>{
 const s=shared(),feed=isolate(s),lock=cacheKey(s)+':build';s.beforeRead=()=>{s.clock+=20001;s.locks.set(lock,{owner:'replacement',until:s.clock+20000});};await assert.rejects(feed(''),/refreshing/);assert.equal(s.projections,0);assert.equal(s.counts.put,0);assert.equal(s.locks.get(lock).owner,'replacement');
});

test('lease expiring during digest batch cannot encode or publish partially compacted rows',async()=>{
 const s=shared();s.deals=Array.from({length:40},(_,i)=>deal('walmart-'+(i+1),{couponCandidates:[{id:'x'.repeat(300),title:'Conditional source saving',code:null,requirements:[],additionalSavingCents:100}]}));let hashes=0;s.onDigest=()=>{if(++hashes===1)s.clock+=20001;};
 const feed=isolate(s);await assert.rejects(feed(''),/refreshing/);assert.equal(hashes,32);assert.equal(s.counts.encode,0);assert.equal(s.counts.put,0);assert.equal(s.locks.size,0);
});
test('digest failure does not publish or poison memo, and a subsequent retry succeeds',async()=>{
 const s=shared();s.deals=[deal('walmart-123',{couponCandidates:[{id:'z'.repeat(300),title:'Conditional source saving',code:null,requirements:[],additionalSavingCents:100}]})];let failed=false;s.onDigest=()=>{if(!failed){failed=true;throw Error('Synthetic digest failure');}};
 const feed=isolate(s);await assert.rejects(feed(''),/digest failure/);assert.equal(s.counts.encode,0);assert.equal(s.counts.put,0);assert.equal(s.locks.size,0);s.onDigest=null;const good=await feed('');assert.equal(good.rows.length,1);assert.match(good.rows[0].id,/^coupon-v1:[a-f0-9]{64}$/);assert.equal(s.counts.read,2);assert.equal(s.counts.put,1);
});
test('short scoped IDs remain unchanged while long IDs have canonical SHA256 namespaced identity',async()=>{
 const s=shared(),short='coupon-v1:'+('f'.repeat(64)),long='雪'.repeat(300);s.deals=[deal('walmart-123',{couponCandidates:[short,long].map(id=>({id,title:'Conditional source saving',code:null,requirements:[],additionalSavingCents:100}))})];
 const rows=(await isolate(s)('')).rows;assert.equal(rows.length,2);const shortRow=rows.find(r=>r.candidateId===short),longRow=rows.find(r=>r.candidateId===long);assert.equal(shortRow.id,'walmart-123:source-candidate:'+encodeURIComponent(short));assert.equal(longRow.id,'coupon-v1:'+await security.digest('walmart-123:source-candidate:'+encodeURIComponent(long)));assert.notEqual(shortRow.id,longRow.id);assert.equal(longRow.candidateId,long);assert.equal(longRow.dealId,'walmart-123');
});
