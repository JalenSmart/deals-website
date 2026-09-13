import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {BEST_BUY_CLEARANCE,bestbuyPublic,parseBestBuyPublic} from "../lib/bestbuy-public";
import {bestbuy,getProviders,SourceError,validDeal} from "../lib/providers";

const first=readFileSync(new URL("./fixtures/bestbuy-clearance.html",import.meta.url),"utf8");
const second=readFileSync(new URL("./fixtures/bestbuy-clearance-p2.html",import.meta.url),"utf8");
test("public Best Buy markup yields real SKU prices without duplicate accessible amounts",()=>{
  const result=parseBestBuyPublic(first),charger=result.deals.find(d=>d.id==="bestbuy-6504662")!;
  assert.equal(result.deals.length,4);assert.equal(charger.price,8.49);assert.equal(charger.originalPrice,19.99);
  assert.equal(charger.reference,"Best Buy comparable value");assert.equal(charger.category,"electronics");
  assert(result.deals.every(d=>validDeal(d)&&d.condition==="unknown"&&d.availability==="unknown"&&d.priceContext==="source-location"&&d.availableAt===null&&d.endsAt===null&&!d.promotions?.length));
  assert.equal(new URL(result.next!).searchParams.get("cp"),"2");
});
test("nested links and streamed product cards work without executing retailer scripts",()=>{
  const result=parseBestBuyPublic(second,parseBestBuyPublic(first).next!);
  assert.equal(result.deals.length,3);assert(result.deals.some(d=>d.id==="bestbuy-6601511"));
  assert.equal(new URL(result.next!).searchParams.get("cp"),"3");
});
test("missing prices, malformed amounts and multiple reference prices never invent savings",()=>{
  for(const replacement of ["","$1,2,3","$8.4"]){const html=first.replaceAll('sr-only">$8.49','sr-only">'+replacement);assert(!parseBestBuyPublic(html).deals.some(d=>d.id==="bestbuy-6504662"));}
  const html=first.replaceAll("$19.99","$19.99 / $29.99");assert(!parseBestBuyPublic(html).deals.some(d=>d.id==="bestbuy-6504662"));
  assert(!parseBestBuyPublic(first.replaceAll("$19.99","$"+"9".repeat(400))).deals.some(d=>d.id==="bestbuy-6504662"));
  assert.throws(()=>parseBestBuyPublic("<title>Best Buy</title><div class='sku-block'></div>"),/no usable product prices/);
  assert.throws(()=>parseBestBuyPublic("<title>Just a moment...</title>"),/requires verification/);
});
test("only same-clearance, sequential, retailer-provided next links are accepted",()=>{
  for(const bad of ["https://example.com/next","https://www.bestbuy.com:8443/site/searchpage.jsp","https://name:password@www.bestbuy.com/site/searchpage.jsp",BEST_BUY_CLEARANCE+"&cp=2&redirect=https://example.com",BEST_BUY_CLEARANCE+"&cp=1",BEST_BUY_CLEARANCE+"&cp=2&cp=3"]){
    const html=first.replace(/(<a[^>]*aria-label="Next page"[^>]*href=")[^"]+/,"$1"+bad);
    // The original next link places href before aria-label in some releases.
    const changed=html===first?first.replace(/href="[^"]+"(?=[^>]*aria-label="Next page")/,'href="'+bad+'"'):html;
    assert.notEqual(changed,first);assert.equal(parseBestBuyPublic(changed).next,null);
  }
});
test("public pages share one request per run and retain deep progress across head rechecks",async()=>{
  const original=globalThis.fetch,seen:number[]=[];
  globalThis.fetch=async(input)=>{const page=Number(new URL(String(input)).searchParams.get("cp")||1);seen.push(page);const fixture=page===1?first:second.replaceAll("cp=3","cp="+(page+1));return new Response(fixture);};
  try{let cursor:string|undefined;for(let i=0;i<5;i++){const batch=await bestbuyPublic(cursor);assert.equal(batch.snapshot,false);assert.equal(batch.withdraw,undefined);cursor=batch.cursor;}assert.deepEqual(seen,[1,2,3,1,4]);}
  finally{globalThis.fetch=original;}
});
test("API and public cursors reset when the connection mode changes",async()=>{
  const original=globalThis.fetch,seen:URL[]=[];
  globalThis.fetch=async(input)=>{const url=new URL(String(input));seen.push(url);return url.hostname==="api.bestbuy.com"?Response.json({products:[],nextCursorMark:"*"}):new Response(first);};
  try{await bestbuyPublic(JSON.stringify({mark:"api-next",started:new Date().toISOString()}));assert.equal(seen[0].href,new URL(BEST_BUY_CLEARANCE).href);await bestbuy("test-key",JSON.stringify({kind:"public-v1",next:parseBestBuyPublic(first).next,turn:1}));assert.equal(seen[1].searchParams.get("cursorMark"),"*");}
  finally{globalThis.fetch=original;}
  const publicProvider=getProviders({}).find(p=>p.id==="bestbuy")!;assert.equal(publicProvider.configured,true);assert.match(publicProvider.name,/Public clearance/);assert.equal(publicProvider.ttlMs,10800000);
});
test("broken deep pages reset discovery without bypassing verification or throttling",async()=>{
  const original=globalThis.fetch,cursor=JSON.stringify({kind:"public-v1",next:parseBestBuyPublic(first).next,turn:1});
  try{
    for(const response of [new Response("missing",{status:404}),new Response("<title>Best Buy</title>")]){
      globalThis.fetch=async()=>response;
      await assert.rejects(bestbuyPublic(cursor),(error:unknown)=>error instanceof SourceError&&JSON.parse(error.nextCursor!).next===null);
    }
    for(const response of [new Response("denied",{status:403}),new Response("slow down",{status:429,headers:{"Retry-After":"600"}}),new Response("<title>Just a moment</title>")]){
      globalThis.fetch=async()=>response;
      await assert.rejects(bestbuyPublic(cursor),(error:unknown)=>error instanceof SourceError&&error.nextCursor===undefined);
    }
  }finally{globalThis.fetch=original;}
});
test("public fallback preserves HTTP retry signals and does not fan out on throttling",async()=>{
  const original=globalThis.fetch;let count=0;globalThis.fetch=async()=>{count++;return new Response("throttled",{status:429,headers:{"Retry-After":"240"}});};
  try{await assert.rejects(bestbuyPublic(),(error:unknown)=>error instanceof SourceError&&error.status===429&&error.retryAfterMs===240000);assert.equal(count,1);}finally{globalThis.fetch=original;}
});
