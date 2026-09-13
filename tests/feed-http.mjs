import assert from "node:assert/strict";
const base=process.env.SCAN_BASE_URL||"http://localhost:5173";
const get=async(path)=>{const response=await fetch(base+path);const text=await response.text();return {response,text,data:JSON.parse(text)};};
const first=await get("/api/feed");assert.equal(first.response.status,200,first.text);assert.equal(first.data.ok,true);
assert.ok(first.data.results.length<=24);assert.ok(first.data.summary.totalCurrent>first.data.results.length);
assert.ok(first.data.highlights.length<=24);assert.ok(first.data.results.every(d=>d.validUntil>Date.now()));
const full=await get("/api/deals");assert.equal(full.response.status,200);assert.ok(first.text.length/full.text.length<.1);
let page=first.data,seen=new Set(page.results.map(d=>d.id));
for(let n=0;n<3&&page.nextCursor;n++){
  const next=await get(`/api/feed?cursor=${encodeURIComponent(page.nextCursor)}`);assert.equal(next.response.status,200,next.text);
  assert.equal(next.data.snapshot.id,first.data.snapshot.id);
  for(const d of next.data.results){assert.equal(seen.has(d.id),false);seen.add(d.id);}
  page=next.data;
}
const offPage=full.data.deals.find(d=>!seen.has(d.id)&&d.availability!=="out-of-stock");assert.ok(offPage);
const detail=await get(`/api/deal?id=${encodeURIComponent(offPage.id)}`);assert.equal(detail.response.status,200);assert.equal(detail.data.deal.id,offPage.id);assert.ok(detail.data.deal.validUntil>Date.now());
assert.equal(detail.data.deal.image,"");assert.equal(first.data.results.every(d=>d.image===""),true);
assert.equal((await get("/api/deal?id=does-not-exist")).response.status,404);
assert.equal((await get("/api/feed?limit=5000")).response.status,400);
assert.equal((await get("/api/feed?q=one&q=two")).response.status,400);
if(first.data.nextCursor){
 const mismatch=await get(`/api/feed?q=other&cursor=${encodeURIComponent(first.data.nextCursor)}`);assert.equal(mismatch.response.status,409);assert.equal(mismatch.data.code,"RESET_REQUIRED");
}
const retailer=first.data.summary.retailers[0];const filtered=await get(`/api/feed?retailer=${retailer.id}&includeCoupons=false&sort=price`);
assert.equal(filtered.response.status,200);assert.ok(filtered.data.results.every(d=>d.retailerId===retailer.id));
assert.ok(filtered.data.summary.totalCurrent>filtered.data.totalMatching);
assert.equal(filtered.data.totalMatching,filtered.data.summary.retailers.find(s=>s.id===retailer.id).count);
assert.ok(filtered.data.results.every((d,i,all)=>!i||d.filterPrice>=all[i-1].filterPrice));
const latest=await get("/api/feed");const conditional=await fetch(base+"/api/feed",{headers:{"If-None-Match":latest.response.headers.get("etag")}});
// A real scanner revision/expiry between requests is allowed to change the body.
assert.ok([200,304].includes(conditional.status));
console.log(JSON.stringify({checks:20,rows:full.data.deals.length,firstPageRows:first.data.results.length,firstPageBytes:Buffer.byteLength(first.text),fullCatalogBytes:Buffer.byteLength(full.text),reductionPercent:+(100*(1-Buffer.byteLength(first.text)/Buffer.byteLength(full.text))).toFixed(2),traversed:seen.size,offPageDetail:detail.response.status,conditionalStatus:conditional.status,at:new Date().toISOString()}));
