import {load} from "cheerio";
import {classify,normalize,request,SourceError} from "./retailer-core";
import type {Deal} from "./catalog";
import type {CollectionBatch} from "./providers";
import {bestBuyPrimaryImages} from "./bestbuy-images.js";

export const BEST_BUY_CLEARANCE="https://www.bestbuy.com/site/searchpage.jsp?browsedCategory=pcmcat748300666044&id=pcat17071&qp=percentdiscount_facet%3Dname~20%25+Off+or+More&st=pcmcat748300666044_categoryid%24cat00000";
const priceNumber=(text:string)=>/^\$(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{2})?$/.test(text.trim())?Number(text.trim().replace(/[$,]/g,"")):NaN;
function pageUrl(value:unknown):URL|null{
  if(typeof value!=="string")return null;
  try{
    const url=new URL(value,BEST_BUY_CLEARANCE),base=new URL(BEST_BUY_CLEARANCE);
    if(url.origin!==base.origin||url.username||url.password||url.hash||url.pathname!==base.pathname)return null;
    for(const [key,value] of base.searchParams)if(url.searchParams.getAll(key).length!==1||url.searchParams.get(key)!==value)return null;
    if([...url.searchParams.keys()].some(key=>key!=="cp"&&!base.searchParams.has(key))||url.searchParams.getAll("cp").length>1)return null;
    const page=url.searchParams.get("cp")||"1";
    return /^[1-9]\d{0,3}$/.test(page)?url:null;
  }catch{return null;}
}
export function parseBestBuyPublic(html:string,currentUrl=BEST_BUY_CLEARANCE){
  const $=load(html);
  if(/just a moment|access denied|robot check/i.test($("title").text()))throw new SourceError("Best Buy public page requires verification",30*60000);
  const deals=new Map<string,Deal>();let priced=0;
  $(".sku-block").each((_,element)=>{
    const card=$(element),link=card.find("a.product-list-item-link, .product-list-item-link a").first();
    const title=link.text().replace(/\s+/g," ").trim(),href=link.attr("href");if(!title||!href)return;
    let url:URL;try{url=new URL(href,BEST_BUY_CLEARANCE);}catch{return;}
    if(url.origin!=="https://www.bestbuy.com"||url.username||url.password)return;
    const sku=url.pathname.match(/\/sku\/(\d+)(?:\/|$)/)?.[1]||url.searchParams.get("skuId");if(!sku||!/^\d+$/.test(sku))return;
    const amounts=card.find('[data-testid="price-block-customer-price"] .sr-only');if(amounts.length!==1)return;
    const price=priceNumber(amounts.text());if(!Number.isFinite(price)||price<0)return;priced++;
    const reference=card.find('[data-testid="price-block-regular-price-message-text"]').first().text().trim();
    const matches=reference.match(/\$\d[\d,.]*/g);if(matches?.length!==1)return;
    const originalPrice=priceNumber(matches[0]);if(!Number.isFinite(originalPrice)||!(originalPrice>price))return;
    const id=`bestbuy-${sku}`;
    deals.set(id,normalize({id,source:"bestbuy",retailer:"Best Buy",retailerId:"bestbuy",title,category:classify(title),url:url.href,price,originalPrice,image:card.find("img").first().attr("src")||"",condition:"unknown",availability:"unknown",priceContext:"source-location",reference:/comp\.?\s*value|comparable value/i.test(reference)?"Best Buy comparable value":"Best Buy advertised reference price",note:"Public clearance advertisement. Shipping and pickup reflect the source page’s selected region; confirm your own location and seller at Best Buy. Comparable value is a retailer comparison, not verified price history."}));
  });
  if(!priced)throw new Error("Best Buy returned no usable product prices; advertised listings may be incomplete");
  const images=bestBuyPrimaryImages($,[...deals.keys()].map(id=>id.slice("bestbuy-".length)));
  for(const deal of deals.values()){const image=images.get(deal.id.slice("bestbuy-".length));if(image){deal.imageFallbacks=deal.image?[deal.image]:[];deal.image=image;}}
  const current=pageUrl(currentUrl),candidate=pageUrl($('a[aria-label="Next page"]').attr("href"));
  const next=current&&candidate&&Number(candidate.searchParams.get("cp")||1)===Number(current.searchParams.get("cp")||1)+1?candidate.href:null;
  return {deals:[...deals.values()],next,priced};
}
type PublicCursor={kind:"public-v1";next:string|null;turn:number};
export function validBestBuyPublicCursor(value:string):string|null{
  try{const saved=JSON.parse(value);if(!saved||Object.keys(saved).sort().join(",")!=="kind,next,turn"||saved.kind!=="public-v1"||![0,1,2].includes(saved.turn)||!(saved.next===null||typeof saved.next==="string"&&pageUrl(saved.next)))return null;
    return JSON.stringify({kind:"public-v1",next:saved.next===null?null:pageUrl(saved.next)!.href,turn:saved.turn});
  }catch{return null;}
}
export async function bestbuyPublic(cursor?:string):Promise<CollectionBatch>{
  let state:PublicCursor={kind:"public-v1",next:null,turn:0};
  try{const saved=JSON.parse(cursor||"{}");if(saved.kind==="public-v1")state={kind:"public-v1",next:pageUrl(saved.next)?.href||null,turn:Number.isSafeInteger(saved.turn)&&saved.turn>=0?saved.turn%3:0};}catch{}
  const head=state.turn===0||!state.next,url=head?BEST_BUY_CLEARANCE:state.next!;
  const reset=JSON.stringify({kind:"public-v1",next:null,turn:0});
  let html:string;
  try{html=await(await request(url)).text();}catch(error){
    if(!head&&error instanceof SourceError&&error.status===404)throw new SourceError("Best Buy clearance page no longer exists; restarting from the first page",error.retryAfterMs,404,reset);
    throw error;
  }
  let result:ReturnType<typeof parseBestBuyPublic>;
  try{result=parseBestBuyPublic(html,url);}catch(error){
    if(!head&&!(error instanceof SourceError))throw new SourceError("Best Buy clearance page has no usable prices; restarting from the first page",0,undefined,reset);
    throw error;
  }
  const next=head&&state.next?state.next:result.next;
  return {deals:result.deals,snapshot:false,cursor:JSON.stringify({kind:"public-v1",next,turn:(state.turn+1)%3}),message:`Public clearance · page ${new URL(url).searchParams.get("cp")||1} · ${result.priced} priced listings observed · partial advertisements; local stock unverified`};
}
