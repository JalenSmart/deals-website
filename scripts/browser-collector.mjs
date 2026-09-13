import {chromium} from "playwright";
import {setTimeout as delay} from "node:timers/promises";
const base=process.env.SCAN_BASE_URL||"http://localhost:5173";
const token=process.env.SCANNER_TOKEN;
if(!token||token.length<24)throw new Error("Configure SCANNER_TOKEN before starting the collector.");
const targets=["https://www.carters.com/c/clearance","https://www.carters.com/c/deals","https://www.carters.com/b/carters/ni","https://www.carters.com/b/oshkosh","https://www.carters.com/b/littleplanet"];
let stopped=false;process.on("SIGINT",()=>{stopped=true;});process.on("SIGTERM",()=>{stopped=true;});
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||"msedge",headless:true});
const context=await browser.newContext({locale:"en-US"});
await context.route("**/*",route=>["image","media","font"].includes(route.request().resourceType())?route.abort():route.continue());
const page=await context.newPage();page.setDefaultTimeout(12000);
async function call(data){const r=await fetch(`${base}/api/collectors`,{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify(data),signal:AbortSignal.timeout(20000)});if(!r.ok)throw new Error(`Collector service HTTP ${r.status}`);return r.json();}
let targetIndex=0;
try{while(!stopped){
  let lease;
  try{
    const claimed=await call({action:"claim"});if(!claimed.claimed){if(process.argv.includes("--once"))break;await delay(Math.max(1000,Math.min(30000,claimed.nextCheck-Date.now())));continue;}lease=claimed.lease;
    const url=targets[targetIndex++%targets.length];const response=await page.goto(url,{waitUntil:"domcontentloaded",timeout:45000});
    if(response&&response.status()>=400)throw new Error(`Retailer HTTP ${response.status()}`);
    await page.locator(".product-tile-title").first().waitFor({state:"attached",timeout:30000});
    // Follow the site's actual pagination control, keeping each collection within the lease.
    for(let i=0;i<3;i++){
      const more=page.getByRole("button",{name:"Load More",exact:true});if(!await more.count()||!await more.isVisible())break;
      const count=await page.locator(".product-tile-title").count();await more.click();
      await page.waitForFunction(n=>document.querySelectorAll(".product-tile-title").length>n,count,{timeout:10000}).catch(()=>{});
      if(await page.locator(".product-tile-title").count()===count)break;
    }
    const items=await page.locator('a[href*="/p/"]').evaluateAll(links=>links.map(a=>{
      const title=a.querySelector(".product-tile-title")?.textContent?.trim()||"";
      const prices=a.querySelector(".product-tile-price");
      const price=Number(prices?.querySelector("p")?.textContent?.match(/\$([\d,.]+)/)?.[1]?.replaceAll(",", ""));
      const originalPrice=Number(prices?.querySelector(".product-tile-msrp")?.textContent?.match(/\$([\d,.]+)/)?.[1]?.replaceAll(",", ""));
      return {title,url:a.href,image:a.querySelector("img")?.getAttribute("src")||"",price,originalPrice:originalPrice||null,coupon:null};
    }).filter(p=>p.title&&Number.isFinite(p.price)&&p.price>=0));
    const result=await call({action:"publish",lease,items:items.slice(0,500),scope:new URL(url).pathname});
    console.log(JSON.stringify({source:"carters",state:"live",count:result.count,scope:new URL(url).pathname,at:new Date().toISOString()}));
  }catch(error){console.error(JSON.stringify({source:"carters",state:"error",message:error instanceof Error?error.message:"Collector failed"}));if(lease)await call({action:"fail",lease}).catch(()=>{});}
  if(process.argv.includes("--once"))break;
  await delay(30000);
}}finally{await context.close();await browser.close();}
