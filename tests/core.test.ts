import {test} from "node:test";
import assert from "node:assert/strict";
import {matchesEtag} from "../lib/http";
import {readBoundedText,BodyError,safeDiscordWebhook,authorize} from "../lib/security";
import {outbound} from "../lib/affiliate";
import {bestCouponPlan,discoverPromotions,type Promotion} from "../lib/coupons";
import {normalize,validDeal,parseAmazon,parseOldNavy,bestbuy,bestbuyRefresh,amazon,newegg} from "../lib/providers";
const encoder=new TextEncoder();
test("CDN weak ETags and validator lists preserve conditional GETs",()=>{
  assert.equal(matchesEtag('W/"revision"','"revision"'),true);
  assert.equal(matchesEtag('"old", W/"revision"','"revision"'),true);
  assert.equal(matchesEtag("*",'"revision"'),true);
  assert.equal(matchesEtag('W/"other"','"revision"'),false);
  assert.equal(matchesEtag(null,'"revision"'),false);
});
function stream(chunks:Uint8Array[]){return new ReadableStream<Uint8Array>({start(c){for(const chunk of chunks)c.enqueue(chunk);c.close();}});}
test("body reader enforces byte boundaries and decodes split UTF-8",async()=>{
  assert.equal((await readBoundedText(stream([new Uint8Array(4096)]))).length,4096);
  await assert.rejects(readBoundedText(stream([new Uint8Array(4097)])),(e:unknown)=>e instanceof BodyError&&e.status===413);
  const bytes=encoder.encode("hello € world");assert.equal(await readBoundedText(stream([bytes.slice(0,7),bytes.slice(7)])),"hello € world");
});
test("stalled and partial bodies time out without partial success",async()=>{
  for(const partial of [false,true]){
    let cancelled=false;const body=new ReadableStream<Uint8Array>({start(c){if(partial)c.enqueue(encoder.encode("partial"));},cancel(){cancelled=true;}});
    await assert.rejects(readBoundedText(body,4096,15),(e:unknown)=>e instanceof BodyError&&e.status===408);assert.equal(cancelled,true);
  }
});
test("scanner auth and webhook host restrictions",async()=>{
  const secret="a-long-test-token-with-32-characters";
  assert.equal(await authorize(new Request("https://example.com",{headers:{Authorization:`Bearer ${secret}`}}),secret),true);
  assert.equal(await authorize(new Request("https://example.com"),secret),false);
  const webhook=`https://discord.com/api/webhooks/123456789012345678/${"a".repeat(60)}`;
  assert.equal(safeDiscordWebhook(webhook),webhook);
  for(const bad of [webhook.replace("discord.com","discord.com.evil.test"),webhook.replace("https:","http:"),webhook.replace("discord.com","u:p@discord.com"),webhook+"?redirect=x",webhook.replace("discord.com","discord.com:8443")])assert.equal(safeDiscordWebhook(bad),null);
});
const deal=normalize({id:"amazon-B00005UP2K",source:"amazon",retailer:"Amazon",retailerId:"amazon",title:"Kitchen mixer",price:100,originalPrice:150,url:"https://www.amazon.com/dp/B00005UP2K"});
test("invalid affiliate configurations fall back without breaking shopping links",()=>{
  for(const config of [undefined,"broken","null","[]","5",'{"amazon":123}','{"amazon":{"x":1}}'])assert.equal(outbound(deal,config),deal.url);
  assert.equal(outbound({...deal,url:"https://evil.test/item"},undefined),null);
  assert.equal(outbound({...deal,url:"https://user:password@amazon.com/item"},undefined),null);
  assert.equal(outbound({...deal,url:"https://www.amazon.com:8443/item"},undefined),null);
  const bb={...deal,source:"bestbuy",retailerId:"bestbuy",url:"https://api.bestbuy.com/click/-/123/pdp"};assert.equal(outbound(bb,undefined),bb.url);
  assert.equal(outbound({...bb,url:"https://api.bestbuy.com/anything"},undefined),null);
});
test("expired offers and unsupported destination hosts are rejected",()=>{
  assert.equal(validDeal({...deal,endsAt:"2020-01-01T00:00:00Z"}),false);
  assert.equal(validDeal({...deal,url:"https://example.com"}),false);
  assert.equal(validDeal(deal),true);
});
test("coupon totals retain eligibility and use currency cents",()=>{
  const p=bestCouponPlan({...deal,source:"oldnavy",price:29.99,coupon:"Card Perk! Extra 20% Off with Code: VIP"});assert.equal(p?.price,23.99);assert.ok(p?.requirements.some(r=>r.includes("cardholder")));
  for(const text of ["Extra 20% off, no code needed","Extra 20% off orders $100+ with code SAVE20","Extra 20% off, maximum discount $5 with code SAVE20","Extra 20% off, expires tomorrow with code SAVE20"])assert.deepEqual(discoverPromotions("oldnavy",text),[]);
  assert.equal(bestCouponPlan({...deal,source:"ulta",coupon:"Free gift with purchase"}),null);
});
test("stacking requires mutual permission and a defined application order",()=>{
  const amount:Promotion={id:"a",code:"TEN",label:"$10 off",type:"amount",value:10,requirements:[],stackWith:["b"],applicationOrder:2};
  const percent:Promotion={id:"b",code:"PERCENT",label:"10% off",type:"percent",value:10,requirements:[],stackWith:["a"],applicationOrder:1};
  assert.equal(bestCouponPlan({...deal,promotions:[amount,percent]})?.price,80);
  assert.equal(bestCouponPlan({...deal,promotions:[percent,amount]})?.price,80);
  assert.equal(bestCouponPlan({...deal,promotions:[amount,{...percent,stackWith:[]}]})?.price,90);
  assert.equal(bestCouponPlan({...deal,promotions:[{...amount,applicationOrder:undefined},percent]})?.price,90);
  assert.equal(bestCouponPlan({...deal,promotions:[{...amount,value:500}]})?.price,0);
  assert.equal(bestCouponPlan({...deal,promotions:[{...amount,expiresAt:"2020-01-01"}]}),null);
});
test("Amazon parser distinguishes reference prices from historical prices",()=>{
  const html='<div class="dcl-product-wrapper" data-csa-c-item-id="amzn1.asin.B00005UP2K"><a class="dcl-product-link" href="/dp/B00005UP2K"><span class="dcl-product-label">Kitchen mixer</span></a><div class="dcl-product-price-new"><span class="a-offscreen">$399.99</span></div><div class="dcl-product-price-old"><span class="a-offscreen">$499.99</span></div><span class="dcl-product-old-price-label">List</span></div>';
  const [p]=parseAmazon(html);assert.equal(p.price,399.99);assert.equal(p.originalPrice,499.99);assert.equal(p.reference,"List");assert.equal(p.category,"appliances");
  assert.throws(()=>parseAmazon("<html>Access denied</html>"));
});
test("Old Navy coupon-only offers are discoverable without a base markdown",()=>{
  const html='<div data-testid="plp_product-card"><a data-testid="plp_product-info" href="/browse/product.do?pid=123"><span data-testid="plp_product-name">Cotton Shirt</span></a><span aria-label="Current price: $30.00"></span><span aria-label="Original price: $30.00"></span><span data-testid="plp_product-marketing-flag">Card Perk! Extra 20% Off with Code: VIP</span></div>';
  const [p]=parseOldNavy(html);assert.equal(p.originalPrice,null);assert.equal(bestCouponPlan(p)?.price,24);
});
test("Best Buy advances catalog cursors and withdraws observed full-price products",async()=>{
  const original=globalThis.fetch;const urls:string[]=[];
  globalThis.fetch=async(input)=>{urls.push(String(input));return Response.json({products:[{sku:1,name:"Monitor",salePrice:50,regularPrice:100,url:"https://api.bestbuy.com/click/-/1/pdp",condition:"Open Box",active:true,onlineAvailability:true},{sku:2,name:"Keyboard",salePrice:25,regularPrice:25,active:true,onlineAvailability:true}],nextCursorMark:urls.length===1?"next-token":"next-token"});};
  try{const first=await bestbuy("test-key");assert.equal(first.deals[0].condition,"open-box");assert.deepEqual(first.withdraw,["bestbuy-2"]);assert.equal(JSON.parse(first.cursor!).mark,"next-token");const second=await bestbuy("test-key",first.cursor);assert.equal(JSON.parse(second.cursor!).mark,"*");assert.ok(JSON.parse(second.cursor!).watermark);assert.ok(new URL(urls[1]).searchParams.get("cursorMark")==="next-token");}finally{globalThis.fetch=original;}
});
test("Best Buy rejects partial batches, never invents free prices, and refreshes missing SKUs",async()=>{
  const original=globalThis.fetch;let partial=false;
  globalThis.fetch=async()=>Response.json({partial,products:[{sku:1,name:"Null price",salePrice:null,regularPrice:100,active:true,onlineAvailability:true},{sku:2,name:"Monitor",salePrice:50,regularPrice:100,active:true,onlineAvailability:true,url:"https://www.bestbuy.com/site/monitor/2.p"}],nextCursorMark:"next",totalPages:1});
  try{
    const batch=await bestbuy("test-key");assert.equal(batch.deals.length,1);assert.deepEqual(batch.withdraw,["bestbuy-1"]);
    const refresh=await bestbuyRefresh("test-key",["1","2","3"]);assert.equal(refresh.deals.length,1);assert.deepEqual(refresh.withdraw,["bestbuy-1","bestbuy-3"]);
    partial=true;await assert.rejects(bestbuy("test-key"),/incomplete/);await assert.rejects(bestbuyRefresh("test-key",["2"]),/incomplete/);
  }finally{globalThis.fetch=original;}
});
test("Keepa maintains offer types, original observation times and token-aware pagination",async()=>{
  const original=globalThis.fetch;const queries:any[]=[];const observed=Math.floor(Date.now()/60000)-21564000-360;
  globalThis.fetch=async(_input,init)=>{
    queries.push(JSON.parse(String(init?.body)));const priceType=queries.at(-1).priceTypes[0];
    const current=Array(34).fill(-1);current[priceType]=5000;const avg=Array.from({length:4},()=>Array(34).fill(10000));
    return Response.json({tokensLeft:0,refillIn:12000,refillRate:2,deals:{dr:[{asin:"B00005UP2K",title:"Example monitor",current,avg,lastUpdate:observed,warehouseConditionComment:"Scratched packaging"}]}});
  };
  try{
    const first=await amazon("test-key");assert.deepEqual(queries[0].priceTypes,[0]);assert.equal(first.deals[0].price,50);assert.equal(first.deals[0].originalPrice,100);assert.ok(!first.deals[0].note?.includes("Scratched"));assert.equal(Date.parse(first.deals[0].lastChecked),(observed+21564000)*60000);assert.equal(first.intervalMs,132000);
    const used=await amazon("test-key",JSON.stringify({page:0,typeIndex:3}));assert.deepEqual(queries[1].priceTypes,[9]);assert.equal(used.deals[0].condition,"used");assert.ok(used.deals[0].note?.includes("Scratched"));assert.equal(JSON.parse(used.cursor!).typeIndex,4);
  }finally{globalThis.fetch=original;}
});
test("partial Newegg page failures cannot masquerade as complete snapshots",async()=>{
  const original=globalThis.fetch;let requestCount=0;
  globalThis.fetch=async()=>++requestCount===1?new Response("missing page",{status:404}):new Response('<script>window.__initialState__={"ProductDeals":[]}</script>');
  try{const batch=await newegg();assert.equal(batch.snapshot,false);assert.deepEqual(batch.deals,[]);}finally{globalThis.fetch=original;}
});

 test("Newegg capacity errors preserve backoff and stop additional requests",async()=>{
  const original=globalThis.fetch;let requestCount=0;
  globalThis.fetch=async()=>{requestCount++;return new Response("unavailable",{status:503,headers:{"retry-after":"120"}});};
  try{await assert.rejects(newegg(),(error:any)=>error.status===503&&error.retryAfterMs===120000);assert.equal(requestCount,1);}finally{globalThis.fetch=original;}
});
