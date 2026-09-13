import {load} from "cheerio";
import {sourceProductIdentity} from './product-identity.js';
import {normalize,classify,SourceError} from "./retailer-core";

const scalarId=value=>typeof value==='string'||typeof value==='number'&&Number.isSafeInteger(value);
const numericId=value=>scalarId(value)&&/^[1-9]\d{0,19}$/.test(String(value));
const reiId=value=>scalarId(value)&&/^(?:[1-9]\d{0,19}|C\d{1,19})$/.test(String(value));
const plain=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const promotionTextKeys=['badgeTitle','message','expiryDateMessage','limitMessage','specialMessage'];
const validMessages=value=>value==null||Array.isArray(value)&&value.every(m=>plain(m)&&promotionTextKeys.every(key=>m[key]==null||typeof m[key]==='string'));
const money=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<1000000&&Math.abs(Math.round(value*100)-value*100)<0.000001;
const dollars=value=>{const match=typeof value==='string'&&value.trim().match(/^\$\s*((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?)$/);const n=match?Number(match[1].replaceAll(',','')):NaN;return money(n)?n:null;};
function productUrl(value,origin,pathPattern,id){
 if(typeof value!=='string'||value.length>2048||/[\\\u0000-\u0020]/.test(value))return null;
 try{const url=new URL(value,origin);if(url.origin!==origin||url.username||url.password||url.port||url.pathname.match(pathPattern)?.[1]!==String(id))return null;url.search='';url.hash='';return url.href;}catch{return null;}
}
function groupProducts(items,idField,validId=numericId){const groups=new Map();for(const p of items){if(!plain(p)||!validId(p[idField]))continue;const id=String(p[idField]);groups.set(id,[...(groups.get(id)||[]),p]);}return groups;}
function pageNumber(value){if(!scalarId(value))return null;const text=String(value);return /^[1-9]\d{0,3}$/.test(text)&&Number(text)<=1000?Number(text):null;}
export function requireRequestedPage(requested,observed,source){if(!Number.isInteger(requested)||requested<1||requested>1000||pageNumber(observed)!==requested)throw new SourceError(`${source} did not confirm the requested listing page`,30000);}

export function parseSams(html,expectedPage){
 const $=load(html),raw=$('#__NEXT_DATA__').text();if(!raw)throw new Error('No Sam’s Club page data');
 const state=JSON.parse(raw).props?.pageProps?.initialData,search=state?.searchResult;
 // Sam's archived diagnostics are null. Do not relax unseen error envelopes speculatively.
 if(!Array.isArray(search?.itemStacks)||search.errorResponse||search.itemStacks.some(s=>!Array.isArray(s?.items)||s.meta?.isPartialResult===true))throw new Error('No complete Sam’s Club result');
 const page=pageNumber(search.paginationV2?.pageProperties?.page),maxPage=pageNumber(search.paginationV2?.maxPage);
 if(!page||!maxPage||maxPage<page)throw new Error('Sam’s Club pagination is incomplete');
 if(expectedPage!==undefined)requireRequestedPage(expectedPage,page,'Sam’s Club');
 const stacks=search.itemStacks.filter(s=>s.meta?.stackType==='DEFAULT'&&s.meta?.isSponsored===false);
 if(!stacks.length)throw new Error('Sam’s Club primary product stack is missing');
 const sourceProducts=stacks.flatMap(s=>s.items).filter(p=>p?.__typename==='Product');
 const products=[],withdraw=[],discoveredIds=[];
 const location=state.pageMetadata?.location||{};
 const sourceLocation={...(typeof location.postalCode==='string'&&/^\d{5}(?:-\d{4})?$/.test(location.postalCode)?{postalCode:location.postalCode}:{}),...(typeof location.city==='string'?{city:location.city.slice(0,100)}:{}),...(typeof location.stateOrProvinceCode==='string'?{stateOrProvinceCode:location.stateOrProvinceCode.slice(0,50)}:{}),...(numericId(location.storeId||search.paginationV2?.pageProperties?.stores)?{storeId:String(location.storeId||search.paginationV2.pageProperties.stores)}:{})};
 for(const [id,group] of groupProducts(sourceProducts,'usItemId')){
  const rows=group.map(p=>{
   const price=dollars(p.priceInfo?.linePrice),was=dollars(p.priceInfo?.wasPrice);
   const hidden=!!(p.priceInfo?.priceRangeString||p.priceInfo?.finalCostByWeight||p.priceInfo?.priceDisplayCondition||p.specialCtaType==='SIGN_IN_TO_SEE_PRICE'||p.buyBoxSuppression||p.priceInfo?.submapType&&!['MEMBER'].includes(p.priceInfo.submapType));
   const url=productUrl(p.canonicalUrl,'https://www.samsclub.com',/^\/ip\/(?:[^/]+\/)?([1-9]\d{0,19})\/?$/,id);
   const signature=JSON.stringify([p.name??null,p.sellerId??null,p.sellerName??null,p.offerId??null,p.variantId??null,p.variantCriteria??null,p.classType??null,p.isPreowned??null,price,was,hidden,p.isOutOfStock??null,p.availabilityStatusV2?.value??null,p.promotionMessages??null,p.promoDiscount??null]);
   return {p,price,was,hidden,url,signature};
  });
  if(rows.some(r=>!r.url)||new Set(rows.map(r=>r.signature)).size!==1)continue;
  discoveredIds.push(id);const {p,price,was,hidden,url}=rows[0];
  if(price===null||hidden||typeof p.name!=='string'||!p.name.trim())continue;
  const messages=p.promotionMessages;
  if(!validMessages(messages)||p.promoDiscount!=null&&!plain(p.promoDiscount))continue;
  if(p.isOutOfStock===true&&p.availabilityStatusV2?.value==='IN_STOCK'||p.isOutOfStock===false&&p.availabilityStatusV2?.value==='OUT_OF_STOCK')continue;
  if(p.isOutOfStock===true||p.availabilityStatusV2?.value==='OUT_OF_STOCK'){withdraw.push('samsclub-'+id);continue;}
  const promotions=(messages||[]).flatMap(m=>m&&typeof m==='object'?[m.badgeTitle,m.message,m.expiryDateMessage,m.limitMessage,m.specialMessage]:[]).filter(x=>typeof x==='string'&&x.trim());
  if(was!==null&&was<=price&&!(messages?.length)&&p.promoDiscount==null)withdraw.push('samsclub-'+id);
  products.push({id:'samsclub-'+id,source:'samsclub',retailer:'Sam’s Club',retailerId:'samsclub',title:p.name,price,originalPrice:was>price?was:null,currency:'USD',image:p.imageInfo?.thumbnailUrl||p.image||'',url,availability:'unknown',condition:p.isPreowned?'used':'new',coupon:null,reference:'Sam’s Club listed prior price (major appliances may use supplier MSRP)',note:['Membership required. Public page prices and fulfillment depend on the selected club, shipping address, and variant.',...promotions,'Displayed instant savings are already included; do not subtract them again.'].join(' '),membershipRequired:true,productIdentity:sourceProductIdentity(p,id),sourceLocation});
 }
 return {products,deals:products.filter(p=>p.originalPrice!==null),withdraw,discoveredIds,page,maxPage,selectedStore:search.paginationV2.pageProperties.stores,partial:false,snapshot:false};
}

export function parseRei(html,expectedPage){
 const $=load(html),raw=$('#initial-props').text();if(!raw)throw new Error('REI product data is unavailable');
 const result=JSON.parse(raw).ProductSearch?.products?.searchResults;
 if(!Array.isArray(result?.results))throw new Error('REI returned an incomplete listing');
 if(result.searchStatus!=null&&(!plain(result.searchStatus)||result.searchStatus.responseCode!==200))throw new Error('REI returned an unsuccessful listing status');
 const page=pageNumber(result.searchRequest?.page),totalPages=pageNumber(result.pagination?.totalPages);
 if(!page||!totalPages||page>totalPages)throw new Error('REI pagination is incomplete');
 if(expectedPage!==undefined)requireRequestedPage(expectedPage,page,'REI');
 const deals=[],withdraw=[];
 for(const [id,group] of groupProducts(result.results,'prodId',reiId)){
  const rows=group.map(p=>{
   const price=p.displayPrice;
   const exact=plain(price)&&money(price.min)&&money(price.max)&&price.min===price.max;
   const hidden=!!(price?.isMinAdvertisedPriceActive||price?.cartMin!=null||price?.cartMax!=null||/RANGE|CART|MAP/.test(price?.priceDisplay?.priceDisplayType||'')||price?.advertisedMin!=null&&price.advertisedMin!==price.min||price?.advertisedMax!=null&&price.advertisedMax!==price.max);
   const url=productUrl(p.link,'https://www.rei.com',/^\/product\/([1-9]\d{0,19}|C\d{1,19})(?:\/[^/]+)?\/?$/,id);
   const signature=JSON.stringify([price?.min??null,price?.max??null,price?.compareAt??null,p.available??null,exact,hidden,p.brand??null,p.title??null,p.sellerId??null,p.sellerName??null,p.variantId??null,p.offerId??null,p.skus??null,p.skuSizes??null,p.availableColors??null,p.colorName??null,p.couponEligibility??null]);
   return {p,price,exact,hidden,url,signature};
  });
  if(rows.some(r=>!r.url)||new Set(rows.map(r=>r.signature)).size!==1)continue;
  const {p,price,exact,hidden,url}=rows[0];
  if(!exact||hidden||typeof p.title!=='string'||!p.title.trim())continue;
  if(p.couponEligibility!=null&&!plain(p.couponEligibility))continue;
  if(p.available===false){withdraw.push('rei-'+id);continue;}
  if(p.available!==true||!money(price.compareAt))continue;
  if(price.min>=price.compareAt){
   // A supplied conditional coupon is not evidence the former deal ended.
   if(p.couponEligibility==null||(typeof p.couponEligibility==='object'&&!Array.isArray(p.couponEligibility)&&Object.keys(p.couponEligibility).length===0))withdraw.push('rei-'+id);
   continue;
  }
  const title=`${typeof p.brand==='string'?p.brand+' ':''}${p.title}`,category=classify(title);
  deals.push(normalize({id:'rei-'+id,source:'rei',retailer:'REI',retailerId:'rei',title,category:category==='electronics'?'sports':category,price:price.min,originalPrice:price.compareAt,url,image:p.thumbnailImageLink,productIdentity:sourceProductIdentity(p,id),availability:'unknown',note:'Price shown for the listed product. Size and color availability varies. REI membership offers are separate.'}));
 }
 const nextQuery=result.pagination.nextPage?.queryString;
 if(nextQuery!=null&&typeof nextQuery!=='string')throw new Error('REI continuation query is malformed');
 const nextParams=nextQuery?new URLSearchParams(nextQuery):null;
 const next=nextParams?.get('page')??null;
 if(nextParams&&(nextParams.getAll('page').length!==1||pageNumber(next)!==page+1||Number(next)>totalPages))throw new Error('REI continuation page is invalid');
 return {deals,withdraw,snapshot:false,cursor:JSON.stringify({page:next?Number(next):1}),message:`Sale, clearance and outlet · page ${page} of ${totalPages} · ${result.results.length} products observed`};
}

export const NEWEGG_PAGES=['https://www.newegg.com/todays-deals','https://www.newegg.com/Newegg-Deals/EventSaleStore/ID-9447','https://www.newegg.com/Clearance-Store/EventSaleStore/ID-697'];
export async function collectNeweggPages({request,parse,urls=NEWEGG_PAGES}){
 const all=[],failures=[];let succeeded=0;
 for(const url of urls){
  try{all.push(...parse(await(await request(url)).text()));succeeded++;}
  catch(error){
   // Preserve the exact source error so scanner cooldown and status survive.
   const status=error?.status;
   if(error instanceof SourceError&&(error.retryAfterMs>0||[401,403,408,412,425,429].includes(status)||status>=500)||['AbortError','TimeoutError'].includes(error?.name)||[408,413].includes(status))throw error;
   failures.push(error);
  }
 }
 if(!succeeded)throw failures[0]||new Error('No Newegg pages configured');
 return {deals:[...new Map(all.map(d=>[d.id,d])).values()],snapshot:!failures.length,...(failures.length?{message:'Partial source response · one or more listing pages could not be parsed'}:{})};
}
