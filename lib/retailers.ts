import {parseRei} from "./retail-source-integrity.js";
export {parseRei} from "./retail-source-integrity.js";
import {request,normalize,classify,SourceError} from "./retailer-core";
import type {CollectionBatch,Provider} from "./providers";
import {parseWalmart,parseHomeDepot,parseIkea,parseSams,parseCostcoWarehouse} from "./retail-parsers.js";
import type {Deal} from "./catalog";
import {woot} from "./woot";
import {fixedIkea,fixedCostco} from "./retail-validity.js";
import {walmartDiscoveryRequest,walmartDiscoveryCursor} from './walmart-discovery.js';
import {createProductObservation,PRODUCT_BATCH_LIMIT} from './product-domain';
export {parseWalmart,parseHomeDepot,parseIkea,parseSams,parseCostcoWarehouse} from "./retail-parsers.js";
function finish(row:any):Deal {
  return normalize({...row,category:row.category||classify(row.title),priceContext:row.priceContext||(["walmart","homedepot","samsclub"].includes(row.source)?"source-location":undefined),sourceLocation:row.sourceLocation?{postalCode:String(row.sourceLocation.postalCode||""),city:row.sourceLocation.city,state:row.sourceLocation.stateOrProvinceCode,storeId:String(row.sourceLocation.storeId||row.sourceLocation.pickupStore||"")}:row.sourceStoreId?{storeId:row.sourceStoreId}:undefined});
}
function cursorState(cursor?:string){try{return JSON.parse(cursor||"{}");}catch{return {};}}
function walmartProductArea(raw:any):Deal['sourceLocation']{
  if(raw==null)return undefined;
  if(typeof raw!=='object'||Array.isArray(raw))throw new Error('Invalid Walmart source area');
  const fields={postalCode:raw.postalCode,city:raw.city,state:raw.state??raw.stateOrProvinceCode,storeId:raw.storeId??raw.pickupStore};
  const area:Record<string,string>={};
  for(const [key,value] of Object.entries(fields)){
    if(value===undefined||value===null||value==='')continue;
    if(typeof value!=='string'&&!(key==='storeId'&&Number.isSafeInteger(value)&&Number(value)>0))throw new Error('Invalid Walmart source area');
    area[key]=String(value);
  }
  return Object.keys(area).length?area:undefined;
}
export async function walmart(cursor?:string):Promise<CollectionBatch>{
  const plan=walmartDiscoveryRequest(cursor);const batch=parseWalmart(await(await request(plan.url)).text());
  if(plan.page>1&&Number(batch.page)!==plan.page)throw new SourceError('Walmart did not confirm the requested listing page',30000,undefined,walmartDiscoveryCursor(plan,batch));
  const deals=batch.deals.map(finish);
  if(batch.products.length+batch.productUnavailable.length>PRODUCT_BATCH_LIMIT)throw new Error('Walmart product page exceeds the accepted batch size');
  const now=Date.now(),observedAt=new Date(now).toISOString();
  const productObservations=await Promise.all([
    ...batch.products.map((row:any)=>{const {sourceLocation,...rest}=row,area=walmartProductArea(sourceLocation);return createProductObservation({state:'observed',product:normalize({...rest,category:classify(row.title),priceContext:'source-location',...(area?{sourceLocation:area}:{}),firstSeen:observedAt,lastChecked:observedAt})},{now});}),
    ...batch.productUnavailable.map((row:any)=>{const {sourceLocation,...identity}=row,area=walmartProductArea(sourceLocation);return createProductObservation({state:'out-of-stock',identity:{...identity,...(area?{sourceLocation:area}:{})},observedAt},{now});})
  ]);
  return {deals,productObservations,withdraw:batch.withdraw,snapshot:false,cursor:walmartDiscoveryCursor(plan,batch),message:`Clearance, savings and Extra Savings · page ${batch.page||1} · ${batch.productCount} listings observed · source location shown on each offer`};
}
export async function homedepot():Promise<CollectionBatch>{const batch=parseHomeDepot(await(await request("https://www.homedepot.com/daily-deals")).text());return {deals:batch.deals.map(finish),snapshot:false,message:"Featured Daily Deals · source-store pricing; local stock unverified"};}
export async function ikea(cursor?:string):Promise<CollectionBatch>{
  const urls=["https://www.ikea.com/us/en/offers/","https://www.ikea.com/us/en/offers/family-offers/","https://www.ikea.com/us/en/cat/last-chance/"];
  const index=Number(cursorState(cursor).index)||0;const batch=fixedIkea(await(await request(urls[index%urls.length])).text(),{timeZone:"America/New_York"});const deals=batch.deals.map(finish);
  return {deals,snapshot:false,withdraw:batch.withdraw,cursor:JSON.stringify({index:(index+1)%urls.length}),message:`Offers, Family prices and Last Chance · ${batch.products.length} products observed`};
}
export async function samsclub(cursor?:string):Promise<CollectionBatch>{
  const state=cursorState(cursor);const index=Number.isInteger(state?.index)&&state.index>=0&&state.index<2?state.index:0;const page=Number.isInteger(state?.page)&&state.page>=1&&state.page<=1000?state.page:1;
  const paths=["https://www.samsclub.com/browse/clearance/1150109","https://www.samsclub.com/browse/savings-center/16050279"];
  const batch=parseSams(await(await request(paths[index]+"?page="+page)).text(),page);
  if(batch.partial)throw new Error("Sam’s Club returned a partial listing");
  const deals=batch.deals.map(finish);const more=page<Number(batch.maxPage);
  return {deals,snapshot:false,withdraw:batch.withdraw,cursor:JSON.stringify(more?{index,page:page+1}:{index:(index+1)%2,page:1}),message:`Member clearance and savings · page ${page} of ${batch.maxPage||1} · club availability varies`};
}
export async function costco():Promise<CollectionBatch>{const batch=fixedCostco(await(await request("https://www.costco.com/o/-/warehouse-savings")).text(),{timeZone:"America/New_York"});return {deals:batch.deals.map(finish),withdraw:batch.withdraw,snapshot:false,message:"Warehouse and online advertisements · membership required; local stock unverified"};}
export async function rei(cursor?:string){
  let page=1;try{const saved=JSON.parse(cursor||"{}");if(Number.isInteger(saved.page)&&saved.page>=1&&saved.page<=1000)page=saved.page;}catch{}
  return parseRei(await(await request(`https://www.rei.com/f/scd-deals?page=${page}`)).text(),page);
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
