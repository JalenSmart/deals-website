import {load} from "cheerio";
import {request,normalize,classify,SourceError} from "./retailer-core";
import type {CollectionBatch,Provider} from "./providers";
import {parseWalmart,parseHomeDepot,parseIkea,parseSams,parseCostcoWarehouse} from "./retail-parsers.js";
import type {Deal} from "./catalog";
import {woot} from "./woot";
import {fixedIkea,fixedCostco} from "./retail-validity.js";
import {walmartDiscoveryRequest,walmartDiscoveryCursor} from './walmart-discovery.js';
export {parseWalmart,parseHomeDepot,parseIkea,parseSams,parseCostcoWarehouse} from "./retail-parsers.js";
function finish(row:any):Deal {
  return normalize({...row,category:row.category||classify(row.title),priceContext:row.priceContext||(["walmart","homedepot","samsclub"].includes(row.source)?"source-location":undefined),sourceLocation:row.sourceLocation?{postalCode:String(row.sourceLocation.postalCode||""),city:row.sourceLocation.city,state:row.sourceLocation.stateOrProvinceCode,storeId:String(row.sourceLocation.storeId||row.sourceLocation.pickupStore||"")}:row.sourceStoreId?{storeId:row.sourceStoreId}:undefined});
}
function cursorState(cursor?:string){try{return JSON.parse(cursor||"{}");}catch{return {};}}
export async function walmart(cursor?:string):Promise<CollectionBatch>{
  const plan=walmartDiscoveryRequest(cursor);const batch=parseWalmart(await(await request(plan.url)).text());
  if(plan.page>1&&Number(batch.page)!==plan.page)throw new SourceError('Walmart did not confirm the requested listing page',30000,undefined,walmartDiscoveryCursor(plan,batch));
  const deals=batch.deals.map(finish);const present=new Set(deals.map((d:Deal)=>d.id));
  return {deals,withdraw:batch.observedIds.filter((id:string)=>!present.has(id)),snapshot:false,cursor:walmartDiscoveryCursor(plan,batch),message:`Clearance, savings and Extra Savings · page ${batch.page||1} · ${batch.productCount} listings observed · source location shown on each offer`};
}
export async function homedepot():Promise<CollectionBatch>{const batch=parseHomeDepot(await(await request("https://www.homedepot.com/daily-deals")).text());return {deals:batch.deals.map(finish),snapshot:false,message:"Featured Daily Deals · source-store pricing; local stock unverified"};}
export async function ikea(cursor?:string):Promise<CollectionBatch>{
  const urls=["https://www.ikea.com/us/en/offers/","https://www.ikea.com/us/en/offers/family-offers/","https://www.ikea.com/us/en/cat/last-chance/"];
  const index=Number(cursorState(cursor).index)||0;const batch=fixedIkea(await(await request(urls[index%urls.length])).text(),{timeZone:"America/New_York"});const deals=batch.deals.map(finish);
  return {deals,snapshot:false,withdraw:batch.withdraw,cursor:JSON.stringify({index:(index+1)%urls.length}),message:`Offers, Family prices and Last Chance · ${batch.products.length} products observed`};
}
export async function samsclub(cursor?:string):Promise<CollectionBatch>{
  const state=cursorState(cursor);const index=Number(state.index)||0;const page=Math.max(1,Math.min(1000,Number(state.page)||1));
  const paths=["https://www.samsclub.com/browse/clearance/1150109","https://www.samsclub.com/browse/savings-center/16050279"];
  const batch=parseSams(await(await request(paths[index%2]+"?page="+page)).text());
  if(batch.partial)throw new Error("Sam’s Club returned a partial listing");
  const deals=batch.deals.map(finish);const present=new Set(deals.map((d:Deal)=>d.id));const more=page<Number(batch.maxPage);
  return {deals,snapshot:false,withdraw:batch.discoveredIds.filter(Boolean).map((id:string)=>"samsclub-"+id).filter((id:string)=>!present.has(id)),cursor:JSON.stringify(more?{index,page:page+1}:{index:(index+1)%2,page:1}),message:`Member clearance and savings · page ${page} of ${batch.maxPage||1} · club availability varies`};
}
export async function costco():Promise<CollectionBatch>{const batch=fixedCostco(await(await request("https://www.costco.com/o/-/warehouse-savings")).text(),{timeZone:"America/New_York"});return {deals:batch.deals.map(finish),withdraw:batch.withdraw,snapshot:false,message:"Warehouse and online advertisements · membership required; local stock unverified"};}
export function parseRei(html:string):CollectionBatch{
  const $=load(html);const text=$("#initial-props").text();if(!text)throw new Error("REI product data is unavailable");
  const result=JSON.parse(text).ProductSearch?.products?.searchResults;
  if(!Array.isArray(result?.results))throw new Error("REI returned an incomplete listing");
  const deals=result.results.filter((p:any)=>p.available&&Number.isFinite(p.displayPrice?.min)&&p.displayPrice.min===p.displayPrice.max&&p.displayPrice.min<p.displayPrice.compareAt).map((p:any)=>{
    const title=`${p.brand} ${p.title}`;const category=classify(title);
    return normalize({id:`rei-${p.prodId}`,source:"rei",retailer:"REI",retailerId:"rei",title,category:category==="electronics"?"sports":category,price:p.displayPrice.min,originalPrice:p.displayPrice.compareAt,url:new URL(p.link,"https://www.rei.com").href,image:p.thumbnailImageLink,availability:"unknown",note:"Price shown for the listed product. Size and color availability varies. REI membership offers are separate."});
  });
  const ids=new Set(deals.map((d:{id:string})=>d.id));
  const query=result.pagination?.nextPage?.queryString;const next=query?new URLSearchParams(query).get("page"):null;
  return {deals,withdraw:result.results.map((p:any)=>"rei-"+p.prodId).filter((id:string)=>!ids.has(id)),cursor:JSON.stringify({page:next?Number(next):1}),message:`Sale, clearance and outlet · page ${result.searchRequest.page} of ${result.pagination.totalPages} · ${result.results.length} products observed`};
}
export async function rei(cursor?:string){
  let page=1;try{const saved=JSON.parse(cursor||"{}");if(Number.isInteger(saved.page)&&saved.page>=1&&saved.page<=1000)page=saved.page;}catch{}
  return parseRei(await(await request(`https://www.rei.com/f/scd-deals?page=${page}`)).text());
}
export function additionalProviders():Provider[]{return [
  {id:"woot",name:"Woot",configured:true,intervalMs:30000,ttlMs:7200000,run:woot},
  {id:"walmart",name:"Walmart",configured:true,intervalMs:30000,ttlMs:3600000,run:walmart},
  {id:"homedepot",name:"The Home Depot",configured:true,intervalMs:120000,run:homedepot},
  {id:"ikea",name:"IKEA",configured:true,intervalMs:60000,ttlMs:1800000,run:ikea},
  {id:"samsclub",name:"Sam’s Club",configured:true,intervalMs:30000,ttlMs:3600000,run:samsclub},
  {id:"costco",name:"Costco",configured:true,intervalMs:1800000,ttlMs:7200000,run:costco},
  {id:"rei",name:"REI",configured:true,intervalMs:15000,ttlMs:7200000,run:rei},
  ...[
    ["lowes","Lowe’s","Partner product/price feed required; public listings rejected collection"],
    ["microcenter","Micro Center","Retailer connection required; automated requests received a verification page"],
    ["target","Target","Approved-affiliate product feed required; public page has no usable product prices"],
    ["bhphoto","B&H Photo","Retailer feed connection required; public deal page rejected collection"],
    ["adorama","Adorama","Retailer feed connection required; public deal page rejected collection"],
  ].map(([id,name,setup])=>({id,name,setup,configured:false,intervalMs:300000,run:async()=>[]})),
];}
