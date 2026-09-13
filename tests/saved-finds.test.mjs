import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL,fileURLToPath} from 'node:url';
import * as m from '../lib/saved-finds.ts';
const site=fileURLToPath(new URL('../',import.meta.url));
const {historySeriesKey}=await import(pathToFileURL(site+'/lib/price-history-key.mjs'));
const NOW=Date.parse('2026-09-13T09:00:00.000Z'),iso=x=>new Date(x).toISOString();
const get=r=>{assert.equal(r.ok,true,r.ok?'':JSON.stringify(r.error));return r.value;};
const fail=(r,code)=>{assert.equal(r.ok,false);if(code)assert.equal(r.error.code,code);return r;};
const deal=(patch={})=>({id:'walmart-123',source:'walmart',retailerId:'walmart',retailer:'Walmart',title:'SYNTHETIC saved product',price:12.5,originalPrice:20,currency:'USD',condition:'new',availability:'unknown',url:'https://www.walmart.com/ip/123',lastChecked:iso(NOW-1000),firstSeen:iso(NOW-10000),endsAt:null,validUntil:NOW+3600000,category:'home',coupon:null,note:null,reference:'Reference price',image:'https://example.com/image.jpg',productIdentity:{itemId:'123',sellerId:'seller1',variantId:'v1',offerId:'o1'},...patch});
const item=(patch={},options={})=>get(m.createSavedFind(deal(patch),{now:NOW,...options}));
const empty=()=>m.emptySavedFinds();
const save=(state,saved=item())=>get(m.reduceSavedFinds(state,{type:'save',item:saved},{now:NOW}));
const restored=state=>m.restoreSavedFinds(JSON.stringify(state),{now:NOW});
const check=(d=deal(),extra={})=>({status:'ok',deal:d,receivedAt:NOW,...extra});
function memory(raw=null){return {raw,writes:0,failRead:false,failWrite:false,getItem(key){assert.equal(key,m.SAVED_FINDS_KEY);if(this.failRead)throw Error('storage blocked');return this.raw;},setItem(key,value){assert.equal(key,m.SAVED_FINDS_KEY);if(this.failWrite)throw Error('quota');this.raw=value;this.writes++;}};}
function locks(){let tail=Promise.resolve();const calls=[];return {calls,request(name,options,callback){calls.push({name,options});const result=tail.then(callback);tail=result.then(()=>{},()=>{});return result;}};}
const storage=(port,lock=locks())=>m.createSavedFindsStorage(port,{locks:lock,now:()=>NOW});

test('saved identities match the actual source identity dimensions',()=>{
 for(const patch of [{},{membershipRequired:true},{sourceLocation:{postalCode:'10001',stateOrProvinceCode:' NY '}},{productIdentity:{itemId:'123'}},{condition:'unknown'}])assert.equal(item(patch).identityKey,historySeriesKey(deal(patch)));
});
test('snapshot stores only permitted fields, never images/promotions/contact data',()=>{
 const saved=item({coupon:'BIGCODE',image:'secret-image',email:'private@example.com',phone:'555',note:'private note',extra:{anything:true}});
 assert.deepEqual(Object.keys(saved).sort(),['id','identityKey','title','retailer','priceCents','currency','condition','observedAt','savedAt','target'].sort());
 assert.equal(saved.priceCents,1250);assert.equal(saved.observedAt,NOW-1000);assert.equal(saved.savedAt,NOW);
 assert.doesNotMatch(JSON.stringify(saved),/private|BIGCODE|secret-image/);
});
test('full detail is required; actual feed placeholder url cannot be saved',()=>{
 const explorer=readFileSync(site+'/app/deal-explorer.tsx','utf8');assert.match(explorer,/function listingDeal[\s\S]*?url:""/);
 fail(m.createSavedFind(deal({url:''}),{now:NOW}),'invalid_identity');
});
test('zero and maximum supported USD amounts remain exact',()=>{
 assert.equal(item({price:0}).priceCents,0);assert.equal(item({price:1000000}).priceCents,100000000);assert.equal(item({price:26.98}).priceCents,2698);
});
test('fractional cents, nonfinite/negative/oversized prices are rejected',()=>{
 for(const price of [1.005,NaN,Infinity,-1,1000001,'12.50',null])fail(m.createSavedFind(deal({price}),{now:NOW}),'invalid_price');
});
test('USD limitation is explicit and currency-mismatched targets are rejected',()=>{
 for(const currency of ['EUR','JPY','usd',''])fail(m.createSavedFind(deal({currency}),{now:NOW}),'unsupported_currency');
 fail(m.createSavedFind(deal(),{now:NOW,target:{currency:'EUR',priceCents:1000}}),'unsupported_currency');
});
test('promotion can end months out while current storage TTL is still bounded',()=>{
 assert.equal(item({endsAt:'2027-03-01T00:00:00.000Z'}).priceCents,1250);
 fail(m.createSavedFind(deal({endsAt:iso(NOW)}),{now:NOW}),'expired');
 fail(m.createSavedFind(deal({endsAt:'2027-02-30T00:00:00.000Z'}),{now:NOW}),'invalid_time');
});
test('unknown or expired storage validity cannot become a fresh save',()=>{
 for(const validUntil of [undefined,null,NaN,NOW,NOW-1,NOW+8*86400000])fail(m.createSavedFind(deal({validUntil}),{now:NOW}),'expired');
});
test('source time must be real, canonical, recent and plausible',()=>{
 for(const lastChecked of ['bad','2026-02-30T00:00:00Z',iso(NOW+300001),iso(NOW-8*86400000)])fail(m.createSavedFind(deal({lastChecked}),{now:NOW}));
 assert.equal(item({lastChecked:'2026-09-13T08:59:59Z'}).observedAt,NOW-1000);
});
test('restore null is empty; a saved record round trips immutably',()=>{
 assert.deepEqual(get(m.restoreSavedFinds(null,{now:NOW})),empty());const state=save(empty());assert.deepEqual(get(restored(state)),state);assert.ok(Object.isFrozen(state));assert.ok(Object.isFrozen(state.items));assert.ok(Object.isFrozen(state.items[0]));
});
test('malformed JSON, versions, extra fields and oversized raw storage fail wholly',()=>{
 fail(m.restoreSavedFinds('{broken',{now:NOW}),'invalid_json');fail(restored({...empty(),version:2}),'unsupported_version');fail(restored({...empty(),email:'secret'}),'unexpected_field');fail(m.restoreSavedFinds(' '.repeat(m.SAVED_FINDS.maxBytes+1),{now:NOW}),'storage_size');
});
test('tampered amount, currency, identity and time cannot pass restore',()=>{
 for(const patch of [{id:'other'},{currency:'EUR'},{condition:'used'},{priceCents:1.1},{priceCents:-1},{savedAt:NOW+300001},{observedAt:NOW+300001},{target:{currency:'USD',priceCents:Infinity}},{image:'image'}])fail(restored({version:1,revision:1,items:[{...item(),...patch}]}));
});
test('key validation rejects wrong tuple length/version/noncanonical encoding',()=>{
 const key=item().identityKey,t=JSON.parse(key);
 for(const value of ['{}','[1]',JSON.stringify([2,...t.slice(1)]),JSON.stringify([...t,null]),JSON.stringify(t,null,1),' '+key])fail(m.validateSavedIdentity(value));
});
test('ID and every tuple string reject lone surrogates before URL encoding',()=>{
 for(const broken of ['\ud800','\udfff','abc\ud800def']){
  fail(m.createSavedFind(deal({id:broken}),{now:NOW}));
  const t=JSON.parse(item().identityKey);t[3]=broken;fail(m.validateSavedIdentity(JSON.stringify(t)));
 }
 const saved=item({id:'test-\u{1f4e6}'});assert.doesNotThrow(()=>encodeURIComponent(saved.id));
});
test('credential URLs, ports, javascript and tuple control characters are rejected',()=>{
 for(const url of ['javascript:alert(1)','http://www.walmart.com/ip/123','https://name:pw@www.walmart.com/ip/123','https://www.walmart.com:8443/ip/123'])fail(m.createSavedFind(deal({url}),{now:NOW}),'invalid_identity');
 const t=JSON.parse(item().identityKey);t[10]='bad\nvalue';fail(m.validateSavedIdentity(JSON.stringify(t)));
});
test('no accessor, custom prototype, sparse array or polluted field executes during validation',()=>{
 let calls=0;const d=deal();Object.defineProperty(d,'title',{get(){calls++;return 'bad';}});fail(m.createSavedFind(d,{now:NOW}));assert.equal(calls,0);
 fail(restored(JSON.parse('{"version":1,"revision":0,"items":[],"__proto__":{}}')),'unexpected_field');
 fail(m.reduceSavedFinds({version:1,revision:0,items:new Array(1)},{type:'clear'},{now:NOW}),'invalid_list');
 fail(m.createSavedFind(Object.assign(Object.create({hidden:true}),deal()),{now:NOW}),'invalid_object');
});
test('exact duplicate saves are no-ops preserving original capture and target',()=>{
 const first=item({}, {target:{currency:'USD',priceCents:1000}}),state=save(empty(),first),again=save(state,item({price:9}));assert.deepEqual(again,state);assert.equal(again.revision,1);
});
test('same listing with a different identity is retained separately and never merged',()=>{
 let state=save(empty());state=save(state,item({productIdentity:{itemId:'123',sellerId:'seller2',variantId:'v1',offerId:'o1'}}));assert.equal(state.items.length,2);assert.equal(state.items[1].identityKey,item().identityKey);
});
test('restored duplicate identities fail rather than discard a conflicting record',()=>{
 fail(restored({version:1,revision:1,items:[item(),{...item(),priceCents:1}]}),'duplicate_identity');
});
test('50 unique finds persist and the 51st fails without dropping any saved item',()=>{
 let state=empty();for(let i=0;i<50;i++)state=save(state,item({id:'walmart-'+i}));assert.equal(get(restored(state)).items.length,50);
 fail(m.reduceSavedFinds(state,{type:'save',item:item({id:'walmart-extra'})},{now:NOW}),'item_limit');assert.equal(state.items.length,50);
});
test('target updates require exact saved key and explicit currency; zero is valid',()=>{
 const state=save(empty()),key=state.items[0].identityKey;
 const changed=get(m.reduceSavedFinds(state,{type:'target',identityKey:key,target:{currency:'USD',priceCents:0}},{now:NOW}));assert.equal(changed.items[0].target.priceCents,0);assert.equal(changed.revision,2);
 fail(m.reduceSavedFinds(state,{type:'target',identityKey:key,target:{currency:'EUR',priceCents:0}},{now:NOW}),'unsupported_currency');
 fail(m.reduceSavedFinds(empty(),{type:'target',identityKey:key,target:null},{now:NOW}),'not_saved');
});
test('remove and clear are explicit immutable actions',()=>{
 const state=save(empty());const removed=get(m.reduceSavedFinds(state,{type:'remove',identityKey:state.items[0].identityKey},{now:NOW}));assert.equal(removed.items.length,0);assert.equal(state.items.length,1);
 assert.equal(get(m.reduceSavedFinds(state,{type:'clear'},{now:NOW})).items.length,0);
});
test('unknown identity dimensions remain visible despite exact tuple matching',()=>{
 const saved=item({productIdentity:undefined,condition:'unknown'}),result=m.assessSavedFind(saved,undefined,NOW);
 for(const word of ['Seller','Variant','Listing offer','Condition','Store location'])assert.ok(result.identityWarnings.some(s=>s.includes(word)),word);assert.equal(result.targetMet,false);
});
test('current exact observed merchandise price can meet its target; quantities/fees are not implied',()=>{
 const saved=item({}, {target:{currency:'USD',priceCents:1250}}),result=m.assessSavedFind(saved,check(),NOW);
 assert.equal(result.status,'current');assert.equal(result.targetMet,true);assert.equal(result.currentPriceCents,1250);assert.equal(result.observedAt,NOW-1000);assert.ok(result.identityWarnings.some(s=>s.includes('stock')));
});
test('no target and above-target price never report target reached; exact zero does',()=>{
 assert.equal(m.assessSavedFind(item(),check(),NOW).targetMet,false);
 assert.equal(m.assessSavedFind(item({}, {target:{currency:'USD',priceCents:1200}}),check(),NOW).targetMet,false);
 assert.equal(m.assessSavedFind(item({price:0},{target:{currency:'USD',priceCents:0}}),check(deal({price:0})),NOW).targetMet,true);
});
test('coupon prices and future rewards never reduce the merchandise target comparison',()=>{
 const d=deal({coupon:'$10 off',couponCandidates:[{additionalSavingCents:1000}],promotions:[{amount:100}],futureCash:1000});
 assert.equal(m.assessSavedFind(item({}, {target:{currency:'USD',priceCents:250}}),check(d),NOW).targetMet,false);
});
test('unchecked/loading/error/404 states retain record but never meet target even with old deal',()=>{
 const saved=item({}, {target:{currency:'USD',priceCents:5000}});
 for(const status of ['loading','error','not-found']){const r=m.assessSavedFind(saved,check(deal(),{status}),NOW);assert.equal(r.targetMet,false);assert.equal(r.currentPriceCents,null);}
 assert.equal(m.assessSavedFind(saved,undefined,NOW).targetMet,false);assert.equal(saved.priceCents,1250);
});
test('expired storage or promotion and explicit stock withdrawal defeat target comparison',()=>{
 const saved=item({}, {target:{currency:'USD',priceCents:5000}});
 for(const patch of [{validUntil:NOW},{endsAt:iso(NOW)},{availability:'out-of-stock'}]){const r=m.assessSavedFind(saved,check(deal(patch)),NOW);assert.equal(r.targetMet,false);assert.equal(r.currentPriceCents,null);}
});
test('a failed source status prevents target reached, absent source state only describes saved data',()=>{
 const saved=item({}, {target:{currency:'USD',priceCents:5000}});assert.equal(m.assessSavedFind(saved,check(deal(),{sourceState:'error'}),NOW).targetMet,false);
 assert.match(m.assessSavedFind(saved,check(),NOW).message,/Observed merchandise/);
});
test('old/missing/implausibly future receipt cannot masquerade as a current check',()=>{
 const saved=item({}, {target:{currency:'USD',priceCents:5000}});
 for(const receivedAt of [undefined,NOW-60001,NOW+300001,NaN])assert.equal(m.assessSavedFind(saved,check(deal(),{receivedAt}),NOW).targetMet,false);
});
test('same ID but changed seller/variant/offer/condition/URL/location cannot hit old target',()=>{
 const saved=item({}, {target:{currency:'USD',priceCents:5000}});
 for(const patch of [{productIdentity:{itemId:'123',sellerId:'seller2'}},{productIdentity:{itemId:'123',sellerId:'seller1',variantId:'v2'}},{productIdentity:{itemId:'123',sellerId:'seller1',variantId:'v1',offerId:'o2'}},{condition:'used'},{url:'https://www.walmart.com/ip/123?different=1'},{sourceLocation:{storeId:'new-store'}},{membershipRequired:true}]){const r=m.assessSavedFind(saved,check(deal(patch)),NOW);assert.equal(r.status,'changed',JSON.stringify(patch));assert.equal(r.targetMet,false);}
});
test('response for another ID and observation older than original save are not target matches',()=>{
 const saved=item({}, {target:{currency:'USD',priceCents:5000}});
 assert.equal(m.assessSavedFind(saved,check(deal({id:'walmart-other'})),NOW).status,'changed');
 assert.equal(m.assessSavedFind(saved,check(deal({lastChecked:iso(NOW-2000),price:1})),NOW).status,'unchecked');
});
test('malformed saved record or current amount cannot produce target reached',()=>{
 assert.equal(m.assessSavedFind({...item(),priceCents:NaN},check(),NOW).status,'error');assert.equal(m.assessSavedFind(item(),check(deal({price:NaN})),NOW).targetMet,false);
});
test('atomic storage write commits one full state under the fixed exclusive lock',async()=>{
 const mem=memory(),lock=locks(),adapter=storage(mem,lock);assert.equal(adapter.read().status,'empty');
 const state=get(await adapter.mutate({type:'save',item:item()},0));assert.equal(state.items.length,1);assert.equal(mem.writes,1);assert.deepEqual(lock.calls,[{name:m.SAVED_FINDS.lockName,options:{mode:'exclusive'}}]);assert.deepEqual(adapter.read().state,state);
});
test('concurrent tabs cannot silently overwrite: second stale revision conflicts, retry preserves both',async()=>{
 const mem=memory(),lock=locks(),a=storage(mem,lock),b=storage(mem,lock),one=item(),two=item({id:'walmart-456'});
 const results=await Promise.all([a.mutate({type:'save',item:one},0),b.mutate({type:'save',item:two},0)]);get(results[0]);fail(results[1],'storage_conflict');
 get(await b.mutate({type:'save',item:two},b.read().state.revision));assert.equal(a.read().state.items.length,2);
});
test('corrupted persisted data survives mutation and usable in-tab changes',async()=>{
 const mem=memory('{broken'),adapter=storage(mem);assert.equal(adapter.read().status,'invalid');fail(await adapter.mutate({type:'save',item:item()},0),'invalid_json');assert.equal(mem.raw,'{broken');assert.equal(mem.writes,0);
 assert.equal(save(empty()).items.length,1);assert.equal(mem.raw,'{broken');
});
test('missing Web Locks preserves device data; pure in-tab model stays usable',async()=>{
 const mem=memory(JSON.stringify(save(empty()))),before=mem.raw,adapter=m.createSavedFindsStorage(mem,{now:()=>NOW});assert.equal(adapter.read().status,'restored');
 fail(await adapter.mutate({type:'clear'},1),'locking_unavailable');assert.equal(mem.raw,before);assert.equal(get(m.reduceSavedFinds(adapter.read().state,{type:'clear'},{now:NOW})).items.length,0);
});
test('read failure and quota failure are explicit without pretending persistence succeeded',async()=>{
 const mem=memory(),adapter=storage(mem);mem.failRead=true;assert.equal(adapter.read().status,'unavailable');mem.failRead=false;
 mem.failWrite=true;fail(await adapter.mutate({type:'save',item:item()},0),'storage_write_failed');assert.equal(mem.raw,null);
});
test('explicit guarded reset can clear invalid data but never a changed other-tab value',async()=>{
 const mem=memory('{broken'),adapter=storage(mem),raw=adapter.read().raw;mem.raw='{}';fail(await adapter.reset(raw),'storage_conflict');assert.equal(mem.raw,'{}');
 const reset=get(await adapter.reset('{}'));assert.equal(reset.items.length,0);assert.ok(reset.revision>0);
 fail(await adapter.mutate({type:'save',item:item()},0),'storage_conflict');
});
test('device adapter no-op save does not write or change revision',async()=>{
 const mem=memory(),adapter=storage(mem);const state=get(await adapter.mutate({type:'save',item:item()},0));const writes=mem.writes;
 assert.deepEqual(get(await adapter.mutate({type:'save',item:item()},state.revision)),state);assert.equal(mem.writes,writes);
});
test('helpers never invoke network or retailer collection',()=>{
 const source=readFileSync(new URL('../lib/saved-finds.ts',import.meta.url),'utf8');assert.doesNotMatch(source,/\bfetch\s*\(|XMLHttpRequest|api\/scan|setInterval\s*\(/);
 const route=readFileSync(site+'/app/api/deal/route.ts','utf8');assert.match(route,/readDeal\(id\)/);assert.doesNotMatch(route,/collectAll|requestScan|scanSources/);
});
