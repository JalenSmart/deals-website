// Parsers consume published retailer pages; collectors normalize and validate every offer.
import {load} from "cheerio";
import {walmartCandidate} from './walmart-discovery.js';
import {walmartResponseHasErrors} from './walmart-response-state.js';
const usd=text=>{const m=String(text??'').trim().match(/^\$((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?)$/);return m?Number(m[1].replaceAll(',','')):null;};
function jsonAssignment(text,marker){const start=text.indexOf(marker);if(start<0)throw new Error('Structured state not found');const begin=text.indexOf('{',start+marker.length);if(begin<0)throw new Error('Structured JSON missing');let depth=0,inString=false,escape=false;for(let i=begin;i<text.length;i++){const c=text[i];if(inString){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')inString=false;}else if(c==='"')inString=true;else if(c==='{'||c==='[')depth++;else if(c==='}'||c===']'){if(--depth===0)return JSON.parse(text.slice(begin,i+1));}}throw new Error('Structured JSON truncated');}
export function parseWalmart(html){
 const $=load(html);const script=$('#__NEXT_DATA__').text();if(!script)throw new Error('Walmart product state unavailable');
 const state=JSON.parse(script).props?.pageProps?.initialData;const result=state?.searchResult;
 if(!Array.isArray(result?.itemStacks))throw new Error('Walmart product collection missing');
 if(walmartResponseHasErrors(result.errorResponse)||result.itemStacks.some(stack=>!Array.isArray(stack?.items)||stack.meta?.isPartialResult===true))throw new Error('Walmart returned a partial listing');
 const location=state.pageMetadata?.location||{};const items=result.itemStacks.flatMap(s=>s.items).filter(p=>p?.__typename==='Product');
 const groups=new Map();const deals=[];const withdraw=[];const observedIds=[];
 for(const p of items){
  if(!/^[1-9]\d{0,19}$/.test(String(p.usItemId||'')))continue;
  const id=`walmart-${p.usItemId}`;const group=groups.get(id)||[];group.push(p);groups.set(id,group);
 }
 for(const [id,group] of groups){
  const rows=group.map(p=>{
   const priceInfo=p.priceInfo||{};let url=null;
   if(typeof p.canonicalUrl==='string'&&!/[\\\u0000-\u0020]/.test(p.canonicalUrl))try{
    const candidate=new URL(p.canonicalUrl,'https://www.walmart.com');
    const linkedId=candidate.pathname.match(/^\/ip\/(?:[^/]+\/)?([1-9]\d{0,19})\/?$/)?.[1];
    if(candidate.origin==='https://www.walmart.com'&&!candidate.username&&!candidate.password&&!candidate.port&&linkedId===String(p.usItemId)){
     candidate.search='';candidate.hash='';url=candidate.href;
    }
   }catch{}
   const current=usd(priceInfo.linePrice),was=usd(priceInfo.wasPrice);
   const price=typeof current==='number'&&Number.isFinite(current)&&current>=0&&current<1000000?current:null;
   const originalPrice=typeof was==='number'&&Number.isFinite(was)&&was>=0&&was<1000000?was:null;
   const hidden=!!(priceInfo.priceDisplayCondition||priceInfo.submapType||priceInfo.finalCostByWeight);
   // Different sellers/offers/variants cannot share one product-ID observation.
   const signature=JSON.stringify([p.sellerId??null,p.sellerName??null,p.offerId??null,p.variantId??null,
    price,originalPrice,p.availabilityStatusV2?.value??null,hidden,p.promoDiscount??null]);
   return {p,priceInfo,url,price,originalPrice,hidden,signature};
  });
  // A malformed duplicate must not silently be replaced by its more convenient counterpart.
  if(rows.some(row=>!row.url)||new Set(rows.map(row=>row.signature)).size!==1)continue;
  observedIds.push(id);
  const {p,priceInfo,url,price,originalPrice,hidden}=rows[0];
  if(price===null||hidden||typeof p.name!=='string'||!p.name.trim())continue;
  if(p.availabilityStatusV2?.value==='OUT_OF_STOCK'){withdraw.push(id);continue;}
  const couponCandidates=walmartCandidate(p,price);
  const hasPromotionMetadata=p.promoDiscount!==null&&p.promoDiscount!==undefined;
  if((originalPrice===null||originalPrice<=price)&&!couponCandidates.length){
   if(originalPrice!==null&&price>=originalPrice&&!hasPromotionMetadata)withdraw.push(id);
   continue;
  }
  const note=[`Listed seller: ${p.sellerName||'not supplied'}.`,`Source shipping context: ${location.city||'unknown city'}, ${location.stateOrProvinceCode||''} ${location.postalCode||''}; store ${location.storeId||location.pickupStore||'unknown'}.`,priceInfo.priceRangeString?`${priceInfo.priceRangeString}; the shown price belongs to the linked listing.`:'',hasPromotionMetadata?'Conditional promotion metadata is present; eligibility and stacking are not verified.':''].filter(Boolean).join(' ');
  deals.push({id,source:'walmart',retailer:'Walmart',retailerId:'walmart',title:p.name,price,originalPrice:originalPrice>price?originalPrice:null,currency:'USD',image:p.imageInfo?.thumbnailUrl||'',url,availability:p.availabilityStatusV2?.value==='IN_STOCK'?'in-stock':'unknown',condition:'unknown',reference:'Walmart listed Was price',coupon:couponCandidates.length?'Conditional extra savings; check exact product terms':null,note,couponCandidates,productIdentity:{itemId:String(p.usItemId),...(typeof p.sellerId==='string'&&/^[A-Za-z0-9-]{1,80}$/.test(p.sellerId)?{sellerId:p.sellerId}:{})},sourceLocation:location});
 }
 return {deals,withdraw,observedIds,snapshot:false,coverage:'This listing page only',page:result.paginationV2?.pageProperties?.page,maxPage:result.paginationV2?.maxPage,productCount:items.length};
}
export function parseHomeDepot(html){
 const state=jsonAssignment(html,'window.__APOLLO_STATE__=');const products=Object.values(state).filter(p=>p&&p.__typename==='BaseProduct'&&p.itemId);
 if(!products.length)throw new Error('Home Depot priced product state unavailable');const deals=[];
 for(const p of products){const pricingEntry=Object.entries(p).find(([k])=>k.startsWith('pricing('));if(!pricingEntry)continue;const [pricingKey,pricing]=pricingEntry;const price=pricing?.value,originalPrice=pricing?.original;
  if(typeof price!=='number'||!Number.isFinite(price)||price<0||typeof originalPrice!=='number'||!Number.isFinite(originalPrice)||originalPrice<=price||p.info?.hidePrice||pricing.mapDetail||p.availabilityType?.discontinued||!p.identifiers?.canonicalUrl)continue;
  const url=new URL(p.identifiers.canonicalUrl,'https://www.homedepot.com');if(url.hostname!=='www.homedepot.com'||!url.pathname.startsWith('/p/'))continue;
  const primary=p.media?.images?.find(i=>i.subType==='PRIMARY')||p.media?.images?.[0];const size=primary?.sizes?.includes('600')?'600':primary?.sizes?.[0];const image=primary?.url&&size?primary.url.replace('<SIZE>',size):'';
  const storeId=pricingKey.match(/"storeId":"([^"]+)"/)?.[1];
  deals.push({id:`homedepot-${p.itemId}`,source:'homedepot',retailer:'The Home Depot',retailerId:'homedepot',title:`${p.identifiers.brandName||''} ${p.identifiers.productLabel||''}`.trim(),price,originalPrice,currency:'USD',image,url:url.href,availability:p.availabilityType?.buyable===true?'in-stock':'unknown',condition:'unknown',reference:'Home Depot listed original price',coupon:null,note:`Featured daily-deal price for source store ${storeId||'unspecified'}. Purchase availability is unverified (source buyable: ${String(p.availabilityType?.buyable)}). ${p.info?.quantityLimit?`Limit ${p.info.quantityLimit} per order. `:''}Local pricing and stock may vary.`,sourceAvailability:p.availabilityType,sourceStoreId:storeId});
 }
 return {deals,snapshot:false,coverage:'Only products with full price state embedded on Daily Deals; other IDs are discovery hints',productCount:products.length};
}


const dollars=text=>{const m=String(text||'').trim().match(/^\$\s*((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?)$/);return m?Number(m[1].replaceAll(',','')):null;};

export function parseIkea(html){
  const $=load(html);const cards=$('[data-product-number][data-price]');
  if(!cards.length)throw new Error('No IKEA product cards found');
  const products=[];
  cards.each((_,element)=>{
    const c=$(element),id=c.attr('data-product-number'),price=Number(c.attr('data-price'));
    const link=c.find('h3 a[href*="/us/en/p/"]').first();
    const title=link.attr('aria-label')||c.find('h3').text().trim();
    const url=link.attr('href');
    const previousText=c.find('[class*="price__sr-text"]').toArray().map(e=>$(e).text().trim()).find(t=>/^(Regular|Previous|Old) price\b/.test(t));
    const originalPrice=dollars(previousText?.replace(/^(Regular|Previous|Old) price\s*/,'').split('/')[0]);
    const priceUnit=previousText?.match(/\/(.+)$/)?.[1];
    const family=/IKEA Family price/.test(c.text());
    const conditions=c.find('[class*="price-module__addon"] p').toArray().map(e=>$(e).text().trim());
    if(!id||!url||!title||!Number.isFinite(price)||price<0)return;
    products.push({id:`ikea-${id}`,source:'ikea',retailer:'IKEA',retailerId:'ikea',title,price,originalPrice:originalPrice>price?originalPrice:null,currency:c.attr('data-currency')||'USD',image:c.find('img').first().attr('src')||'',url,category:'home',availability:'unknown',condition:'new',coupon:null,reference:'IKEA listed regular price',note:[family?'IKEA Family membership price.':null,priceUnit?`Price per ${priceUnit}.`:null,'Confirm delivery, store stock, and location-specific availability.',...conditions].filter(Boolean).join(' '),membershipRequired:family,lastChance:/Last chance/.test(c.text())});
  });
  return {products,deals:products.filter(p=>p.originalPrice!==null),snapshot:false};
}

export function parseSams(html){
  const $=load(html);const raw=$('#__NEXT_DATA__').text();if(!raw)throw new Error('No Sam’s Club page data');
  const search=JSON.parse(raw).props?.pageProps?.initialData?.searchResult;
  if(!Array.isArray(search?.itemStacks)||search.errorResponse)throw new Error('No complete Sam’s Club result');
  const sourceProducts=search.itemStacks.filter(s=>s.meta?.stackType==='DEFAULT'&&!s.meta?.isSponsored).flatMap(s=>s.items||[]).filter(p=>p.__typename==='Product');
  const products=sourceProducts.flatMap(p=>{
    const price=dollars(p.priceInfo?.linePrice),originalPrice=dollars(p.priceInfo?.wasPrice);
    // Hidden/member-reveal, ranges, and weight-priced offers are retained as discovery IDs, not asserted as exact prices.
    if(price===null||p.priceInfo?.priceRangeString||p.priceInfo?.finalCostByWeight||p.specialCtaType==='SIGN_IN_TO_SEE_PRICE'||p.buyBoxSuppression)return [];
    if(!p.usItemId||!p.name||!p.canonicalUrl||p.isOutOfStock||p.availabilityStatusV2?.value==='OUT_OF_STOCK')return [];
    const promotions=(p.promotionMessages||[]).flatMap(m=>[m.badgeTitle,m.message,m.expiryDateMessage,m.limitMessage,m.specialMessage]).filter(Boolean);
    return [{id:`samsclub-${p.usItemId}`,source:'samsclub',retailer:'Sam’s Club',retailerId:'samsclub',title:p.name,price,originalPrice:originalPrice>price?originalPrice:null,currency:'USD',image:p.imageInfo?.thumbnailUrl||p.image||'',url:new URL(p.canonicalUrl,'https://www.samsclub.com').href,availability:'unknown',condition:p.isPreowned?'used':'new',coupon:null,reference:'Sam’s Club listed prior price (major appliances may use supplier MSRP)',note:['Membership required. Public page prices and fulfillment depend on the selected club, shipping address, and variant.',...promotions,'Displayed instant savings are already included; do not subtract them again.'].join(' '),membershipRequired:true,productType:p.type,fulfillment:p.fulfillmentSummary}];
  });
  return {products,deals:products.filter(p=>p.originalPrice!==null),discoveredIds:sourceProducts.map(p=>p.usItemId),page:search.paginationV2?.pageProperties?.page,maxPage:search.paginationV2?.maxPage,selectedStore:search.paginationV2?.pageProperties?.stores,partial:search.itemStacks.some(s=>s.meta?.isPartialResult),snapshot:false};
}

export function parseCostcoWarehouse(html){
  const $=load(html);const result=[];
  const validity=$('body').text().match(/Valid\s+(\d{1,2}\/\d{1,2}\/\d{2,4})\s*-\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/);
  $('[data-testid="Text_prices_and_percentages_prices"]').each((_,element)=>{
    const c=$(element).closest('[data-testid="Grid"]');
    if(c.find('[data-testid="Text_prices_and_percentages_prices"]').length!==1)return;
    const after=c.find('[data-testid="Text_prices_and_percentages_append_text"]').text().trim();
    const off=after.match(/^After\s+(\$[\d,.]+)\s+OFF$/i);
    // Many numeric blocks are only savings amounts, not item prices. Require explicit "After $x OFF".
    const price=dollars($(element).text()),saving=off?dollars(off[1]):null;
    const a=c.find('a[data-testid="Link"]').first();const url=a.attr('href');const title=a.text().trim();
    const id=url?.match(/\.product\.(\d+)\.html/)?.[1];
    if(price===null||saving===null||saving<=0||!id||!title)return;
    const conditions=c.find('[data-testid="Text"]').toArray().filter(e=>!$(e).children('[data-testid="Text"]').length).map(e=>$(e).text().trim()).filter(t=>/Limit |Warehouse|Online|Selection|valid|only|purchase/i.test(t));
    result.push({id:`costco-${id}`,source:'costco',retailer:'Costco',retailerId:'costco',title,price,originalPrice:Math.round((price+saving)*100)/100,currency:'USD',image:c.find('img').first().attr('src')||'',url,availability:'unknown',condition:'new',coupon:null,reference:'Pre-discount advertised price, calculated from listed price plus advertised savings',note:['Membership offer. The source labels these as warehouse prices; online prices and warehouse availability can differ.',validity?`Advertised period ${validity[1]}–${validity[2]}.`:null,...new Set(conditions)].filter(Boolean).join(' '),membershipRequired:true,priceContext:'warehouse-advertised'});
  });
  if(!$('[data-testid="Text_prices_and_percentages_prices"]').length)throw new Error('No Costco savings cards found');
  return {deals:[...new Map(result.map(p=>[p.id,p])).values()],snapshot:false};
}
