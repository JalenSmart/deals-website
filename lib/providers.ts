import type { Deal, SourceStatus } from "./catalog";
import { load } from "cheerio";
import {request,normalize,validDeal,classify,SourceError,USER_AGENT} from "./retailer-core";
export {request,normalize,validDeal,classify,SourceError,USER_AGENT} from "./retailer-core";
import {discoverPromotions} from "./coupons";
import {additionalProviders} from "./retailers";
import {collectNeweggPages} from "./retail-source-integrity.js";
import {amazonPublic} from "./amazon-public";
import {CHEAPSHARK,createCheapSharkCollector} from "./cheapshark-progressive";
import {bestbuyPublic} from "./bestbuy-public";
import {externallyCollected} from "./public-collector";
import {gamerpower} from './gamerpower';
import {createSteamCollector} from './steam-featured';
import {ULTA,createUltaCollector} from './ulta-progressive';
import {dealNewsProviders} from './dealnews';
import {GROCERY,groceryCollectors} from './grocery-sources';
import {SKECHERS_PROMOTIONS,collectSkechersPromotions} from './skechers-promotions';
import {WALGREENS_PROMOTIONS,collectWalgreensPromotions} from './walgreens-promotions';
import {JCPENNEY_PROMOTIONS,collectJCPenneyPromotions} from './jcpenney-promotions';
import {STAPLES_PROMOTIONS,collectStaplesPromotions} from './staples-promotions';
import {OFFICEDEPOT_PROMOTIONS,collectOfficeDepotPromotions} from './officedepot-promotions';
import {KOHLS_PROMOTIONS,collectKohlsPromotions} from './kohls-promotions';
import {HARBOR_COUPONS,collectHarborCoupons} from './harborfreight-coupons';
import {CVS_PHOTO_PROMOTIONS,collectCvsPhotoPromotions} from './cvs-photo-promotions';
export {gamerpower} from './gamerpower';
export {parseAmazon,amazonPublic} from "./amazon-public";
export const steam=createSteamCollector({request,normalize});
export const cheapshark=createCheapSharkCollector({request,normalize});
export function parseNewegg(html: string): Deal[] {
  const state = html.match(/window\.__initialState__\s*=\s*(\{.*?\})\s*;?\s*<\/script>/s);
  if (!state) throw new Error("Newegg's page format changed");
  const products = JSON.parse(state[1]).ProductDeals;
  if (!Array.isArray(products)) throw new Error("No Newegg product collection found");
  const $ = load(html); const anchors = $("a[href]").toArray().map(a => $(a).attr("href") || "");
  return products.flatMap(({ItemCell: p}: any) => {
    if (!p || !p.Instock || !p.FinalPrice || (p.FinalPrice >= p.UnitCost && !discoverPromotions("newegg",p.PromotionInfo?.DisplayPromotionText).length) || /gift card/i.test(p.Description?.Title || "")) return [];
    const sku = String(p.Item).replaceAll("-", "");
    const url = anchors.find(href => href.includes(`/p/`) && href.toUpperCase().includes(sku.toUpperCase()));
    if (!url) return [];
    const pattern = p.Image?.ImagePathPattern?.find((i: any) => i.Size === 1280)?.PathPattern;
    const image = pattern?.replace("{ImageName}", p.NewImage?.ImageName || p.Image?.Normal?.ImageName || "").replace("{Size}", "") || "";
    return [normalize({ id: `newegg-${p.Item}`, source: "newegg", retailer: "Newegg", retailerId: "newegg", category: classify(p.Description.Title), title: p.Description.Title, price: p.FinalPrice, originalPrice: p.UnitCost, image, url: new URL(url, "https://www.newegg.com").href, condition: p.Feature?.IsOpenBoxed ? "open-box" : p.Feature?.IsRefurbished ? "refurbished" : "new", coupon: p.PromotionInfo?.DisplayPromotionText ? `${p.PromotionInfo.DisplayPromotionText}${p.PromotionInfo.PCode ? ` · ${p.PromotionInfo.PCode}` : ""}` : null, note: p.Seller?.SellerName && p.Seller.SellerName !== "Newegg" ? `Marketplace seller: ${p.Seller.SellerName}` : null })];
  });
}
export async function newegg() { return collectNeweggPages({request,parse:parseNewegg}); }
export function parseNike(html: string,includeRegular=false): Deal[] {
  const text = html.match(/<script\b[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1]; if (!text) throw new Error("Nike's page format changed");
  const groups = JSON.parse(text).props?.pageProps?.initialState?.Wall?.productGroupings;
  if (!Array.isArray(groups)) throw new Error("No Nike products found");
  return groups.flatMap(g => g.products || []).filter(p => p.prices?.currentPrice >= 0 && (includeRegular || p.prices.currentPrice < p.prices.initialPrice)).map(p => normalize({ id: `nike-${p.productCode}`, source: "nike", retailer: "Nike", retailerId: "nike", category: /kids|boys|girls|baby|toddler/i.test(p.copy?.subTitle || "") ? "kids" : "clothing", title: `${p.copy.title} — ${p.copy.subTitle}`, price: p.prices.currentPrice, originalPrice: p.prices.initialPrice, currency: p.prices.currency || "USD", image: p.colorwayImages?.portraitURL || "", url: new URL(p.pdpUrl.url, "https://www.nike.com").href, availability: "unknown", note: p.displayColors?.colorDescription ? `Color: ${p.displayColors.colorDescription}. Size availability varies.` : "Size availability varies." }));
}
export async function nike():Promise<CollectionBatch> {
  const deals=new Map<string,Deal>();const observed=new Map<string,Deal>();
  for(const url of ["https://www.nike.com/w/sale-3yaep","https://www.nike.com/w/mens-shoes-nik1zy7ok","https://www.nike.com/w/womens-shoes-5e1x6zy7ok"]){
    const products=parseNike(await(await request(url)).text(),true);
    for(const p of products){observed.set(p.id,p);if(p.originalPrice!==null)deals.set(p.id,p);}
  }
  return {deals:[...deals.values()],withdraw:[...observed.values()].filter(d=>d.originalPrice===null&&!deals.has(d.id)).map(d=>d.id),message:`Sale and regular catalogs · ${observed.size} product variants checked`};
}
export function parseOldNavy(html: string): Deal[] {
  const $ = load(html); const images = new Map<string,string>();
  $('script[type="application/ld+json"]').each((_,script) => { try { const p = JSON.parse($(script).text()); if(p["@type"] === "Product") images.set(p.url, Array.isArray(p.image) ? p.image[0] : p.image); } catch {} });
  const deals: Deal[] = [];
  $('[data-testid="plp_product-card"]').each((_,element) => {
    const card = $(element); const title = card.find('[data-testid="plp_product-name"]').text().trim(); const path = card.find('a[data-testid="plp_product-info"]').attr("href");
    const price = Number((card.find('[aria-label^="Current price:"]').first().attr("aria-label") || "").replace(/[^\d.]/g,""));
    const originalPrice = Number((card.find('[aria-label^="Original price:"]').first().attr("aria-label") || "").replace(/[^\d.]/g,""));
    if (!path || !title || !price || (originalPrice <= price && !discoverPromotions("oldnavy",card.find('[data-testid="plp_product-marketing-flag"]').text()).length)) return;
    const url = new URL(path,"https://oldnavy.gap.com").href; const image = card.find("img").first().attr("src") || images.get(url) || "";
    deals.push(normalize({ id: `oldnavy-${new URL(url).searchParams.get("pid") || encodeURIComponent(path)}`, source: "oldnavy", retailer: "Old Navy", retailerId: "oldnavy", title, category: /kids|boys|girls|baby|toddler/i.test(title) ? "kids" : "clothing", price, originalPrice, image, url, availability: "unknown", coupon: card.find('[data-testid="plp_product-marketing-flag"]').text().trim() || null, note: "Size and color availability varies. Cardholder promotions are separate from the shown price." }));
  });
  if (!deals.length && !$("[data-testid='plp_product-card']").length) throw new Error("Old Navy's page format changed");
  return [...new Map(deals.map(d => [d.id,d])).values()];
}
export async function oldnavy() { return parseOldNavy(await (await request("https://oldnavy.gap.com/shop/clearance")).text()); }
type BestBuyCursor={mark:string;watermark?:string;started:string};
export async function bestbuy(key: string,cursor?:string): Promise<CollectionBatch> {
  let state:BestBuyCursor={mark:"*",started:new Date().toISOString()};
  try{if(cursor){const saved=JSON.parse(cursor);if(typeof saved.mark==="string"&&typeof saved.started==="string"&&Number.isFinite(Date.parse(saved.started))&&(!saved.watermark||Number.isFinite(Date.parse(saved.watermark))))state=saved;}}catch{}
  const filter=state.watermark?`itemUpdateDate>${state.watermark}&active=*`:"active=true";
  const endpoint=new URL(`https://api.bestbuy.com/v1/products(${filter})`);
  endpoint.search=new URLSearchParams({apiKey:key,format:"json",pageSize:"100",cursorMark:state.mark,show:"sku,name,salePrice,regularPrice,image,url,onlineAvailability,priceUpdateDate,condition,active"}).toString();
  const data=await(await request(endpoint.href)).json() as any;
  if(data.partial||!Array.isArray(data.products))throw new Error("Best Buy returned an incomplete product batch");
  const deals=data.products.filter((p:any)=>p.active!==false&&p.onlineAvailability&&typeof p.salePrice==="number"&&Number.isFinite(p.salePrice)&&p.salePrice>=0&&typeof p.regularPrice==="number"&&p.salePrice<p.regularPrice).map((p:any)=>normalize({id:`bestbuy-${p.sku}`,source:"bestbuy",retailer:"Best Buy",retailerId:"bestbuy",title:p.name,category:classify(p.name),price:p.salePrice,originalPrice:p.regularPrice,image:p.image,url:p.url,condition:/refurb/i.test(p.condition)?"refurbished":/open.?box/i.test(p.condition)?"open-box":/used/i.test(p.condition)?"used":/new/i.test(p.condition)?"new":"unknown",availableAt:p.priceUpdateDate&&Number.isFinite(Date.parse(p.priceUpdateDate))?new Date(p.priceUpdateDate).toISOString():null}));
  const ids=new Set(deals.map((d:Deal)=>d.id));
  const withdraw=data.products.map((p:any)=>`bestbuy-${p.sku}`).filter((id:string)=>!ids.has(id));
  const more=data.nextCursorMark&&data.nextCursorMark!==state.mark;
  const next:BestBuyCursor=more?{...state,mark:data.nextCursorMark}:{mark:"*",watermark:state.started,started:new Date().toISOString()};
  return {deals,withdraw,cursor:JSON.stringify(next),intervalMs:more?1000:5000,message:`Catalog ${state.watermark?"changes":"discovery"}: ${data.products.length} products checked in this batch`};
}
export async function bestbuyRefresh(key:string,skus:string[]):Promise<{deals:Deal[];withdraw:string[]}>{
  const safeSkus=[...new Set(skus.filter(s=>/^\d+$/.test(s)))].slice(0,100);
  if(!safeSkus.length)return {deals:[],withdraw:[]};
  const endpoint=new URL(`https://api.bestbuy.com/v1/products(sku in(${safeSkus.join(",")})&active=*)`);
  endpoint.search=new URLSearchParams({apiKey:key,format:"json",pageSize:"100",show:"sku,name,salePrice,regularPrice,image,url,onlineAvailability,priceUpdateDate,condition,active"}).toString();
  const data=await(await request(endpoint.href)).json() as any;
  if(data.partial||!Array.isArray(data.products)||Number(data.totalPages)>1)throw new Error("Best Buy refresh was incomplete");
  const deals=data.products.filter((p:any)=>p.active!==false&&p.onlineAvailability&&typeof p.salePrice==="number"&&Number.isFinite(p.salePrice)&&p.salePrice>=0&&typeof p.regularPrice==="number"&&p.salePrice<p.regularPrice).map((p:any)=>normalize({id:`bestbuy-${p.sku}`,source:"bestbuy",retailer:"Best Buy",retailerId:"bestbuy",title:p.name,category:classify(p.name),price:p.salePrice,originalPrice:p.regularPrice,image:p.image,url:p.url,condition:/refurb/i.test(p.condition)?"refurbished":/open.?box/i.test(p.condition)?"open-box":/used/i.test(p.condition)?"used":/new/i.test(p.condition)?"new":"unknown",availableAt:p.priceUpdateDate&&Number.isFinite(Date.parse(p.priceUpdateDate))?new Date(p.priceUpdateDate).toISOString():null}));
  const ids=new Set(deals.map((d:Deal)=>d.id));
  return {deals,withdraw:safeSkus.map(s=>"bestbuy-"+s).filter(id=>!ids.has(id))};
}
const amazonTypes=[0,1,8,9,19,33];
export async function amazon(key:string,cursor?:string):Promise<CollectionBatch>{
  let state={page:0,typeIndex:0};try{if(cursor)state=JSON.parse(cursor);}catch{}
  const priceType=amazonTypes[state.typeIndex]??0;
  const data=await(await request(`https://api.keepa.com/deal?key=${encodeURIComponent(key)}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({page:state.page,domainId:1,priceTypes:[priceType],dateRange:3,isRangeEnabled:true,currentRange:[100,2000000],deltaPercentRange:[15,100],sortType:1})})).json() as any;
  if(!Array.isArray(data.deals?.dr))throw new SourceError("Keepa did not return deals",Number(data.refillIn)||60000);
  const fromKeepa=(n:number)=>new Date((n+21564000)*60000).toISOString();
  const deals=data.deals.dr.filter((p:any)=>p.current?.[priceType]>0&&p.lastUpdate>0).map((p:any)=>normalize({id:`amazon-${p.asin}-${priceType}`,source:"amazon",retailer:"Amazon",retailerId:"amazon",title:p.title,category:classify(p.title),price:p.current[priceType]/100,originalPrice:p.avg?.[3]?.[priceType]>0?p.avg[3][priceType]/100:null,image:Array.isArray(p.image)?`https://images-na.ssl-images-amazon.com/images/I/${String.fromCharCode(...p.image.slice(0,300))}`:"",url:`https://www.amazon.com/dp/${p.asin}`,lastChecked:fromKeepa(p.lastUpdate),availableAt:p.currentSince?.[priceType]>0?fromKeepa(p.currentSince[priceType]):null,endsAt:priceType===8&&p.lightningEnd>0?fromKeepa(p.lightningEnd):null,condition:[9,19].includes(priceType)?"used":"new",reference:"90-day average for this offer type",availability:"unknown",note:`${priceType===33?"Prime membership required. ":priceType===9?"Amazon Warehouse offer. ":priceType===19?"Used — Like New offer. ":priceType===1?"Marketplace offer. ":""}${priceType===9?p.warehouseConditionComment||"":""} Prices and observation times supplied by Keepa; confirm seller and current availability at Amazon.`}));
  const more=data.deals.dr.length===150&&state.page<66;
  const next=more?{...state,page:state.page+1}:{page:0,typeIndex:(state.typeIndex+1)%amazonTypes.length};
  const intervalMs=Number(data.tokensLeft)>=5?1000:Math.max(1000,(Number(data.refillIn)||60000)+Math.max(0,Math.ceil((5-Number(data.tokensLeft||0))/Math.max(1,Number(data.refillRate)||1))-1)*60000);
  return {deals,cursor:JSON.stringify(next),intervalMs,message:`Price-change discovery · ${["Amazon","marketplace new","lightning","Warehouse","Like New","Prime"][state.typeIndex]} · page ${state.page+1} · observations up to 12h old`};
}
export function parseUlta(html:string):Deal[]{
  const match=html.match(/window\.__APOLLO_STATE__\s*=\s*(\{[^\r\n]*\})/);if(!match)throw new Error("Ulta's page format changed");
  const tree=JSON.parse(match[1]);const items:any[]=[];const stack=[tree];while(stack.length){const value=stack.pop();if(!value||typeof value!=="object")continue;if(value.productId&&value.productName&&value.salePrice)items.push(value);else for(const child of Object.values(value))if(child&&typeof child==="object")stack.push(child);}
  return [...new Map(items.filter(p=>!String(p.salePrice).includes(" - ")&&!String(p.listPrice).includes(" - ")).map(p=>{const price=Number(String(p.salePrice).replace(/[^\d.]/g,""));const originalPrice=Number(String(p.listPrice).replace(/[^\d.]/g,""));return normalize({id:`ulta-${p.productId}`,source:"ulta",retailer:"Ulta Beauty",retailerId:"ulta",title:`${p.brandName||""} ${p.productName}`.trim(),category:"beauty",price,originalPrice,image:p.image?.imageUrl||"",url:new URL(p.action.url,"https://www.ulta.com").href,availability:"unknown",coupon:p.promoText||null,note:"Shade and size availability varies."});}).filter(d=>d.originalPrice&&d.price<d.originalPrice).map(d=>[d.id,d])).values()];
}
export const ulta=createUltaCollector({request,parseDeals:parseUlta,failure:(message,retryAfterMs,status,nextCursor)=>new SourceError(message,retryAfterMs,status,nextCursor)});
export type CollectionBatch={deals:Deal[];discoveryFeeds?:import('./official-coupon-discoveries').OfficialDiscoveryFeed[];promotionFeed?:import('./retailer-promotions').RetailerPromotionFeed;publisherFeed?:import('./dealnews').PublisherFeed;productObservations?:import('./product-domain').ProductObservation[];withdraw?:string[];snapshot?:boolean;cursor?:string;message?:string;intervalMs?:number};
export type Provider = { id: string; name: string; intervalMs: number; ttlMs?:number; run: (cursor?:string) => Promise<Deal[]|CollectionBatch>; configured: boolean; setup?: string; external?:boolean; };
export function getProviders(config: Record<string,string|undefined> = {}): Provider[] { const result:Provider[]=[
  ...additionalProviders(),
  {id:'harborfreight',name:'Harbor Freight · Official coupons',configured:true,intervalMs:HARBOR_COUPONS.intervalMs,run:()=>collectHarborCoupons()},
  {id:'cvs',name:'CVS Photo · Official coupons',configured:true,intervalMs:CVS_PHOTO_PROMOTIONS.intervalMs,run:collectCvsPhotoPromotions},
  ...dealNewsProviders(),
  {id:'skechers',name:'Skechers · Official coupons',configured:true,intervalMs:SKECHERS_PROMOTIONS.intervalMs,run:collectSkechersPromotions},
  {id:'walgreens',name:'Walgreens · Official coupons',configured:true,intervalMs:WALGREENS_PROMOTIONS.intervalMs,run:collectWalgreensPromotions},
  {id:'jcpenney',name:'JCPenney · Official coupons',configured:true,intervalMs:JCPENNEY_PROMOTIONS.intervalMs,run:collectJCPenneyPromotions},
  {id:'staples',name:'Staples · Official coupons',configured:true,intervalMs:STAPLES_PROMOTIONS.intervalMs,run:collectStaplesPromotions},
  {id:'officedepot',name:'Office Depot · Official coupons',configured:true,intervalMs:OFFICEDEPOT_PROMOTIONS.intervalMs,run:collectOfficeDepotPromotions},
  {id:'kohls',name:"Kohl's · Official coupons",configured:true,intervalMs:KOHLS_PROMOTIONS.intervalMs,run:collectKohlsPromotions},
  {id:'aldi',name:'ALDI · Price Drops',configured:true,...GROCERY.aldi,run:groceryCollectors.aldi},
  {id:'lidl',name:'Lidl · Weekly Deals',configured:true,...GROCERY.lidl,run:groceryCollectors.lidl},
  {id:'ebay',name:'eBay',configured:config.EBAY_FEATURED_ACCESS_CONFIRMED==='true',intervalMs:600000,ttlMs:1800000,
    setup:'Featured deals importer ready; eBay data access is not connected',run:async()=> (await import('./ebay-collector')).ebayFeaturedSales()},
  { id: "steam", name: "Steam", intervalMs:300000, run: steam, configured:true },
  { id: "cheapshark", name: "CheapShark stores", intervalMs:CHEAPSHARK.intervalMs, ttlMs:CHEAPSHARK.ttlMs, run: cheapshark, configured:true },
  { id: "gamerpower", name: "GamerPower", intervalMs:600000, run: gamerpower, configured:true },
  { id:"newegg", name:"Newegg", intervalMs:60000, run:newegg, configured:true },
  { id:"nike", name:"Nike", intervalMs:120000, run:nike, configured:true },
  { id:"oldnavy", name:"Old Navy", intervalMs:120000, run:oldnavy, configured:true },
  { id:"amazon", name:config.KEEPA_API_KEY?"Amazon · Keepa":"Amazon · All departments", intervalMs:config.KEEPA_API_KEY?60000:30000, ttlMs:config.KEEPA_API_KEY?12*3600000:2*3600000, run:cursor=>config.KEEPA_API_KEY?amazon(config.KEEPA_API_KEY,cursor):amazonPublic(cursor), configured:true },
  { id:"ulta", name:"Ulta Beauty", intervalMs:ULTA.intervalMs, ttlMs:ULTA.ttlMs, run:ulta, configured:true },
  { id:"bestbuy", name:config.BESTBUY_API_KEY?"Best Buy · Catalog API":"Best Buy · Public clearance", intervalMs:config.BESTBUY_API_KEY?30000:60000, ttlMs:config.BESTBUY_API_KEY?3600000:10800000, run:cursor=>config.BESTBUY_API_KEY?bestbuy(config.BESTBUY_API_KEY,cursor):bestbuyPublic(cursor), configured:true },
  {id:"carters",name:"Carter’s",intervalMs:30000,run:async()=>[],configured:false,external:true,setup:"Approved product feed required; public clearance returned a verification challenge"},
];return result.map(p=>({...p,external:p.external||externallyCollected(p.id,config)})); }
export const providers = getProviders().filter(p=>p.configured);
export async function collectAll() {
  const settled = await Promise.all(providers.map(async p => {
    const started = Date.now();
    try { const output = await p.run(); const deals=(Array.isArray(output)?output:output.deals).filter(validDeal); return { deals, status: { id: p.id, name: p.name, state: "live", count: deals.length, checkedAt: new Date().toISOString(), message: "Source responding", durationMs: Date.now() - started } as SourceStatus }; }
    catch (error) { return { deals: [], status: { id: p.id, name: p.name, state: "error", count: 0, checkedAt: new Date().toISOString(), message: error instanceof Error ? error.message : "Source unavailable", durationMs: Date.now() - started } as SourceStatus }; }
  }));
  return { deals: settled.flatMap(p => p.deals), sources: settled.map(p => p.status) };
}
