import test from 'node:test';
import assert from 'node:assert/strict';
import type { Deal } from '../lib/catalog';
import { buildCouponCatalog, projectCouponCandidates, pageCouponCatalog, MAX_COUPON_CATALOG_DEALS, type NormalizedCouponCandidate } from '../lib/coupon-catalog';

const NOW = Date.parse('2026-09-13T06:00:00Z');
const iso = (offset = 0) => new Date(NOW + offset).toISOString();
type TestDeal = Deal & { couponCandidates?: NormalizedCouponCandidate[] };
const offer = (override = {}) => ({ id:'SAVE10', code:'SAVE10', label:'Extra 10% off with code SAVE10', type:'percent' as const, value:10, requirements:['Code eligibility must be confirmed.'], stackWith:[], ...override });
const deal = (override: Partial<TestDeal> = {}): TestDeal => ({ id:'newegg-123', source:'newegg', retailerId:'newegg', retailer:'Newegg', title:'Example monitor', category:'computers', price:100, originalPrice:120, currency:'USD', discount:17, image:'', url:'https://www.newegg.com/p/123', condition:'new', availability:'in-stock', firstSeen:iso(-1000), lastChecked:iso(-1000), availableAt:null, endsAt:null, coupon:null, note:null, reference:'Store Was', validUntil:NOW+60_000, promotions:[offer()], ...override });
const project = (deals: TestDeal[], opts = {}) => projectCouponCandidates(deals,{now:NOW,...opts});

test('structured promotion preserves product identity with mandatory verification',()=>{
  const [row]=project([deal()]);
  assert.equal(row.dealId,'newegg-123'); assert.equal(row.code,'SAVE10'); assert.equal(row.price,100);
  assert.equal(row.evidence,'needs-verification'); assert.equal(row.scope,'deal');
  assert.equal(row.value,10); assert.equal(row.offerType,'percent');
  assert.match(row.requirements[0],/only to this listed product/);
  assert.match(row.requirements[0],/stacking is not verified/);
  assert.equal('url' in row,false); assert.equal('stackWith' in row,false);
});
test('source candidates are observed metadata without invented percent or cart-wide effect',()=>{
  const rows=project([deal({source:'walmart',retailerId:'walmart',retailer:'Walmart',promotions:undefined,couponCandidates:[{id:'wm-1',title:'Estimated extra saving',code:null,requirements:['Exact seller required'],additionalSavingCents:135,expiresAt:iso(30_000),sourceLabel:'Walmart estimated offer'}]})]);
  assert.equal(rows.length,1);assert.equal(rows[0].origin,'source-candidate');assert.equal(rows[0].additionalSavingCents,135);assert.equal(rows[0].value,null);assert.equal(rows[0].validUntil,NOW+30_000);
});
test('same promo code on different products yields separate rows',()=>{
  const rows=project([deal(),deal({id:'newegg-456'})]);assert.equal(rows.length,2);assert.notEqual(rows[0].id,rows[1].id);
});
test('no coupon or vague Walmart note never invents a candidate',()=>{
  assert.deepEqual(project([deal({source:'walmart',promotions:undefined,note:'Conditional promotion metadata is present; save extra.',coupon:null})]),[]);
});
test('old Navy recognized text gets code via existing discovery rules',()=>{
  const [row]=project([deal({source:'oldnavy',promotions:undefined,coupon:'Extra 20% off with code SAVE20'})]);assert.equal(row.code,'SAVE20');assert.equal(row.value,20);assert.equal(row.origin,'coupon-text');
});
test('unknown text offer is descriptive without invented discount or code',()=>{
  const [row]=project([deal({source:'ulta',promotions:undefined,coupon:'Get $5 Walmart Cash after qualifying purchase'})]);assert.equal(row.value,null);assert.equal(row.code,null);assert.equal(row.offerType,'text');
});
for(const coupon of ['New','Limited time','None','No coupon available','Coupon expired'])test(`non-offer text excluded: ${coupon}`,()=>assert.equal(project([deal({promotions:undefined,coupon})]).length,0));
test('empty authoritative promotions prevent fallback text resurrection',()=>assert.equal(project([deal({promotions:[],coupon:'Extra 20% off with code OLD20'})]).length,0));
test('expired authoritative promotions prevent fallback text resurrection',()=>assert.equal(project([deal({promotions:[offer({expiresAt:iso(-1)})],coupon:'Extra 20% off with code OLD20'})]).length,0));
test('empty normalized candidate array prevents fallback text resurrection',()=>assert.equal(project([deal({promotions:undefined,couponCandidates:[],coupon:'Extra 20% off with code OLD20'})]).length,0));

for(const [name,override]of Object.entries({stock:{availability:'out-of-stock'},expiry:{endsAt:iso()},storage:{validUntil:NOW},future:{lastChecked:iso(1)},invalidDate:{lastChecked:'bad'},futureAvailability:{availableAt:iso(10)},invalidExpiry:{endsAt:'bad'}}))test(`reject ${name}`,()=>assert.equal(project([deal(override as Partial<TestDeal>)]).length,0));
test('storage deadline mandatory; no guessed TTL',()=>assert.equal(project([deal({validUntil:undefined})]).length,0));
test('supplied storage map is authoritative and absence fails closed',()=>assert.equal(project([deal()],{storageExpiresAt:new Map()}).length,0));
test('map and embedded expiry take minimum',()=>{
  const [row]=project([deal()],{storageExpiresAt:new Map([['newegg-123',NOW+20_000]])});assert.equal(row.validUntil,NOW+20_000);
});
test('stale storage map cannot be rescued by later embedded expiry',()=>assert.equal(project([deal()],{storageExpiresAt:new Map([['newegg-123',NOW-1]])}).length,0));
test('all five deadlines use earliest and preserve source expiry separately',()=>{
  const [row]=project([deal({lastChecked:iso(-1_000),validUntil:NOW+90_000,endsAt:iso(60_000),promotions:[offer({expiresAt:iso(40_000)})]})],{storageExpiresAt:new Map([['newegg-123',NOW+30_000]]),maxAgeMs:20_000});
  assert.equal(row.validUntil,NOW+19_000);assert.equal(row.expiresAt,iso(40_000));assert.equal(row.checkedAt,iso(-1000));
});
test('age limit enforced even when corrupt long storage TTL remains',()=>assert.equal(project([deal({lastChecked:iso(-13*3600_000)})]).length,0));
test('bad or expired promotion expiry excluded',()=>{
  for(const expiresAt of ['garbage',iso(),iso(-1)])assert.equal(project([deal({promotions:[offer({expiresAt})]})]).length,0);
});
test('no source expiry remains null while storage deadline exists',()=>assert.equal(project([deal()])[0].expiresAt,null));
test('newest OOS/deleted coupon observation suppresses older coupons regardless input order',()=>{
  const old=deal(),recent=deal({lastChecked:iso(),promotions:[]});
  assert.equal(project([old,recent]).length,0);assert.equal(project([recent,old]).length,0);
});
test('equal-time conflicting duplicate deal IDs fail closed',()=>assert.equal(project([deal(),deal({price:90})]).length,0));
test('duplicate source candidate identity fails closed instead of arbitrary choice',()=>assert.equal(project([deal({promotions:[offer(),offer({value:20})]})]).length,0));
test('oversized requirements are not silently truncated',()=>assert.equal(project([deal({promotions:[offer({requirements:['x'.repeat(401)]})]})]).length,0));
test('malicious control codes rejected without truncating identity',()=>assert.equal(project([deal({promotions:[offer({code:'OK\nBAD'})]})]).length,0));
test('overlong IDs and titles rejected',()=>{
  assert.equal(project([deal({id:'x'.repeat(201)})]).length,0);assert.equal(project([deal({title:'x'.repeat(1001)})]).length,0);
});
test('malformed Unicode identity excluded instead of crashing projection',()=>assert.equal(project([deal({id:'broken-\ud800'})]).length,0));
test('malformed cached rows fail closed without unbounded query joining',()=>{
  const row=project([deal()])[0];
  for(const corrupt of [null,{...row,requirements:null},{...row,label:'x'.repeat(501)},{...row,evidence:'verified'},{...row,code:'x\n'}])assert.equal(pageCouponCatalog([corrupt] as any,{now:NOW}).total,0);
});
test('bad values and NaN placeholders excluded',()=>{
  for(const value of [NaN,Infinity,-1,0,100])assert.equal(project([deal({promotions:[offer({value})]})]).length,0);
});
test('source candidate cents must be bounded integer',()=>assert.equal(project([deal({promotions:undefined,couponCandidates:[{id:'x',title:'Extra saving',code:null,requirements:[],additionalSavingCents:1.2}]})]).length,0));
test('per-deal candidate bound rejects over-cap source without partial output',()=>assert.equal(project([deal({promotions:Array.from({length:11},(_,i)=>offer({id:String(i)}))})]).length,0));
test('input bound is explicit error, never a fabricated complete count',()=>assert.throws(()=>projectCouponCandidates(Array(MAX_COUPON_CATALOG_DEALS+1),{now:NOW}),RangeError));

test('projection order is independent of input ordering',()=>{
  const input=[deal({id:'b',title:'B'}),deal({id:'a',title:'A'}),deal({id:'c',title:'C',lastChecked:iso()})];
  assert.deepEqual(project(input),project([...input].reverse()));
});
test('query+retailer counts and pagination describe all matches, not just24',()=>{
  const input=Array.from({length:60},(_,i)=>deal({id:`item-${i}`,title:`Monitor ${String(i).padStart(3,'0')}`,source:i<30?'newegg':'oldnavy',retailerId:i<30?'newegg':'oldnavy',retailer:i<30?'Newegg':'Old Navy'}));
  const rows=project(input),result=pageCouponCatalog(rows,{now:NOW,query:'MONITOR save10',retailer:'newegg',page:1});
  assert.equal(result.total,30);assert.equal(result.queryTotal,60);assert.equal(result.rows.length,24);assert.equal(result.totalPages,2);assert.equal(result.nextPage,2);assert.deepEqual(result.retailers.map(r=>r.count),[30,30]);
  const page2=pageCouponCatalog(rows,{now:NOW,retailer:'newegg',page:2});assert.equal(page2.rows.length,6);assert.equal(page2.nextPage,null);assert.ok(page2.rows.every(r=>!result.rows.some(first=>first.id===r.id)));
});
test('paging cached projection rechecks time, preventing stale coupon resurrection',()=>{
  const rows=JSON.parse(JSON.stringify(project([deal({promotions:[offer({expiresAt:iso(1)})]})])));
  const result=pageCouponCatalog(rows,{now:NOW+1});assert.equal(result.total,0);assert.equal(result.retailers.length,0);assert.equal(result.validUntil,null);
});
test('paging order remains deterministic if stored rows arrive reordered',()=>{
  const rows=project([deal({id:'a'}),deal({id:'b'})]);assert.deepEqual(pageCouponCatalog(rows,{now:NOW}),pageCouponCatalog([...rows].reverse(),{now:NOW}));
});
test('no matches has actual zero counts and bounded page',()=>{
  const result=buildCouponCatalog([deal()],{now:NOW,query:'unfindable',page:999});assert.equal(result.total,0);assert.equal(result.totalPages,0);assert.equal(result.page,1);assert.deepEqual(result.rows,[]);
});
test('invalid paging inputs rejected',()=>{
  for(const options of [{page:0},{page:1.5},{query:'x'.repeat(121)},{retailer:'../../x'}])assert.throws(()=>pageCouponCatalog([],{now:NOW,...options}),RangeError);
});
test('does not mutate source or cached rows',()=>{
  const input=[deal()],before=JSON.stringify(input);const rows=project(input),prepared=JSON.stringify(rows);pageCouponCatalog(rows,{now:NOW});assert.equal(JSON.stringify(input),before);assert.equal(JSON.stringify(rows),prepared);
});
test('10000 real-shaped rows project, paginate, and preserve exact totals',()=>{
  const input=Array.from({length:10_000},(_,i)=>deal({id:`sku-${i}`,title:`Monitor ${i}`}));
  const started=performance.now();const rows=project(input);const result=pageCouponCatalog(rows,{now:NOW});
  assert.equal(result.total,10_000);assert.equal(result.rows.length,24);console.log(JSON.stringify({rows:rows.length,bytes:Buffer.byteLength(JSON.stringify(rows)),projectAndPageMs:Math.round(performance.now()-started)}));
});
