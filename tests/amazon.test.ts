import {test} from "node:test";

test("a changed category page cannot trap every later Amazon scan",async()=>{
 const original=globalThis.fetch,calls:string[]=[];globalThis.fetch=async input=>{calls.push(String(input));return new Response(calls.length===1?"<html>Category no longer exists</html>":html());};
 try{const s=amazonState();s.tick=2;s.targets.push({key:"broken",kind:"bubble",label:"Broken",url:"https://www.amazon.com/deals?bubble-id=broken"});
 const first=await amazonPublic(JSON.stringify(s));assert.match(first.message!,/changed/);assert.ok(amazonState(first.cursor).targets[1].retryAt!>Date.now());
 await amazonPublic(first.cursor);assert.notEqual(calls[0],calls[1]);
 }finally{globalThis.fetch=original;}
});
test("missing Amazon comparison prices do not withdraw an AVAILABLE observation",async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>new Response(html([{...p,price:{priceToPay:{price:"79.99"}}}]));
 try{const batch=await amazonPublic();assert.deepEqual(batch.withdraw,[]);assert.equal(batch.deals.length,0);}finally{globalThis.fetch=original;}
});
test("explicit expiration overrides a contradictory Amazon featured card",async()=>{
 const featured='<div class="dcl-product-wrapper" data-csa-c-item-id="amzn1.asin.B012345678"><a class="dcl-product-link" href="/dp/B012345678"><span class="dcl-product-label">Kitchen mixer</span></a><div class="dcl-product-price-new"><span class="a-offscreen">$79.99</span></div><div class="dcl-product-price-old"><span class="a-offscreen">$99.99</span></div></div>';
 const page=featured+html([{...p,dealDetails:{state:"EXPIRED"}}]);assert.equal(parseAmazon(page).length,0);
 const original=globalThis.fetch;globalThis.fetch=async()=>new Response(page);try{const batch=await amazonPublic();assert.deepEqual(batch.withdraw,["amazon-B012345678"]);assert.equal(batch.deals.length,0);}finally{globalThis.fetch=original;}
});
test("Amazon access checks and Retry-After pause the shared source without extra requests",async()=>{
 const original=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;return new Response("Busy",{status:429,headers:{"Retry-After":"120"}});};
 try{await assert.rejects(amazonPublic(),(e:any)=>e.status===429&&e.retryAfterMs===120000);assert.equal(calls,1);
 globalThis.fetch=async()=>new Response("<html>Robot Check</html>");await assert.rejects(amazonPublic(),(e:any)=>e.retryAfterMs>=900000);
 }finally{globalThis.fetch=original;}
});
import assert from "node:assert/strict";
import {amazonState,chooseAmazonTarget,parseAmazon,amazonPublic} from "../lib/amazon-public";
import {parseAmazonGridPage,discoverAmazonTargets} from "../lib/amazon-grid.js";
import {bestCouponPlan} from "../lib/coupons";
import {classify,retailCategory} from "../lib/retailer-core";
import {categoryIds} from "../lib/catalog";
import {buildQuery} from "../lib/location.js";
const p={asin:"B012345678",title:"Kitchen mixer",link:"/dp/B012345678",price:{priceToPay:{price:"79.99"},basisPrice:{price:"99.99",label:"List Price"}},dealDetails:{state:"AVAILABLE"},image:{hiRes:{baseUrl:"https://m.media-amazon.com/images/I/test",extension:"jpg"}}};
function html(products:any[]=[p],extra:Record<string,unknown>={}){
return `<script>assets.mountWidget('slot-1',${JSON.stringify({currencyIsoCode:"USD",site:"amazon.com",promotionsSearchPageSize:30,productSearchResponse:{startIndex:0,nextIndex:30,products},...extra})})</script>`;
}
test("new departments stay filterable and unfamiliar products remain visible as Other",()=>{
  assert.equal(classify("Pokemon TCG Scarlet Violet booster bundle"),"collectibles");
  assert.equal(classify("LEGO building toy set"),"toys");assert.equal(classify("Women's running shoes"),"shoes");
  assert.equal(classify("Special edition mystery object"),"other");
  assert.equal(retailCategory({source:"walmart",url:"https://www.walmart.com/ip/1",title:"mystery object",category:"electronics"}),"other");
  for(const category of categoryIds)assert.ok(buildQuery({lat:40,lon:-73,category}).includes("out center tags"));
});
test("Amazon grid merges sale and coupon-only offers without inventing a list price",()=>{
  const coupon={...p,price:{priceToPay:{price:"79.99"}},coupon:{label:{fragments:[{text:"You pay "},{money:{currencyCode:"USD",amount:"55.99"}}]},messaging:{text:"with coupon"}}};
  const [deal]=parseAmazon(html([coupon]));assert.equal(deal.originalPrice,null);assert.equal(deal.price,79.99);
  const plan=bestCouponPlan(deal)!;assert.equal(plan.price,55.99);assert.deepEqual(plan.promotions[0].stackWith,[]);assert.equal(plan.promotions[0].code,null);assert.ok(plan.requirements.some(r=>/Clip/.test(r)));
});
test("Amazon rejects non-USD, expired and external offers and nonadvancing cursors",()=>{
  assert.equal(parseAmazonGridPage(html([p],{currencyIsoCode:"EUR"})).deals.length,0);
  assert.equal(parseAmazon(html([{...p,dealDetails:{state:"EXPIRED"}}])).length,0);
  assert.equal(parseAmazonGridPage(html([{...p,link:"https://evil.example/dp/"+p.asin}])).deals.length,0);
  assert.equal(parseAmazonGridPage(html(), "https://www.amazon.com/deals?promotionsSearchStartIndex=30").cursor,null);
  assert.equal(parseAmazonGridPage(html(), "https://www.amazon.com:8443/deals").cursor,null);
  const exp={...p,dealBadge:{messaging:{content:{fragments:[{countdownTimer:{targetTime:"2020-01-01T00:00:00Z"}}]}}}};
  assert.equal(parseAmazon(html([exp])).length,0);
});
test("category discovery follows every advertised department and canonicalizes duplicate links",()=>{
 const h=html([p],{symphonyConfig:{bubbles:[{id:"beauty",label:"Beauty",type:"filter"}]},productSearchResponse:{products:[p],startIndex:0,nextIndex:30,refinements:[{id:"departments",options:[{value:"16310161",label:[{text:"Industrial"}]},{value:"123",isDisabled:true,label:[{text:"Disabled"}]}]}]}})+'<a href="/deals?bubble-id=beauty">Beauty</a>';
 const targets=discoverAmazonTargets(h);assert.equal(targets.filter(t=>new URL(t.url).searchParams.get("bubble-id")==="beauty").length,1);
 assert.ok(targets.some(t=>t.departmentId==="16310161"));assert.ok(!targets.some(t=>t.departmentId==="123"));
});
test("Amazon category heads and deep cursors both progress while the main feed is revisited",()=>{
 const s=amazonState();for(let i=0;i<72;i++)s.targets.push({key:"cat-"+i,label:"Category "+i,kind:"bubble",url:"https://www.amazon.com/deals?bubble-id="+i,next:"https://www.amazon.com/deals?bubble-id="+i+"&promotionsSearchStartIndex=30"});
 const heads=new Set(),depths=new Set();let all=0;
 for(let n=1;n<=400;n++){const chosen=chooseAmazonTarget(s);if(chosen.target.key==="all")all++;else if(chosen.depth){depths.add(chosen.target.key);chosen.target.depthAt=n;}else{heads.add(chosen.target.key);chosen.target.headAt=n;}s.tick++;}
 assert.equal(heads.size,72);assert.equal(depths.size,72);assert.ok(all>=80);
 assert.equal(amazonState(JSON.stringify({version:1,tick:0,targets:[{key:"all",label:"Bad",url:"https://evil.example"}]})).targets[0].url,"https://www.amazon.com/deals");
});
test("Amazon performs one shared-source request per run and does not rewind depth on a head refresh",async()=>{
 const original=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;return new Response(html(),{headers:{"Content-Type":"text/html"}});};
 try{const batch=await amazonPublic();assert.equal(calls,1);assert.equal(batch.snapshot,false);const s=amazonState(batch.cursor);assert.equal(new URL(s.targets[0].next!).searchParams.get("promotionsSearchStartIndex"),"30");
 s.tick=0;s.targets[0].next="https://www.amazon.com/deals?promotionsSearchStartIndex=90";
 const head=await amazonPublic(JSON.stringify(s));assert.equal(amazonState(head.cursor).targets[0].next,s.targets[0].next);
 }finally{globalThis.fetch=original;}
});
test("ignored Amazon category filters are not counted as successful category observations",async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>new Response(html());
 try{const s=amazonState();s.tick=2;s.targets.push({key:"bubble:beauty",kind:"bubble",label:"Beauty",url:"https://www.amazon.com/deals?bubble-id=beauty"});
 const result=await amazonPublic(JSON.stringify(s));assert.equal(result.deals.length,0);assert.match(result.message!,/did not confirm/);
 }finally{globalThis.fetch=original;}
});
