import {createSourceFreshness,type SourceFreshness} from './source-freshness';
import {productSearchKeys,productSearchNeedle} from './product-search';
import {additionalCouponTerms} from './coupons';
import {extractShoppingFacets} from './shopping-facets';
import {shoppingFilterKeys,canonicalShoppingFilters,shoppingFiltersFromParams,hasShoppingFilters,type ShoppingFilters} from './shopping-filters';
export type Sort = 'best' | 'newest' | 'discount' | 'savings' | 'price' | 'price-desc' | 'ending-soon';
export type Condition = 'new' | 'used' | 'open-box' | 'refurbished' | 'unknown';
export type Promotion = {id:string;code:string|null;label:string;type:'percent'|'amount';value:number;requirements:string[];stackWith:string[];expiresAt?:string;applicationOrder?:number};
export type Deal = {
  id:string;source:string;retailer:string;retailerId:string;title:string;category:string;
  price:number;originalPrice:number|null;currency:string;discount:number|null;image:string;url:string;
  condition:Condition;availability:'in-stock'|'unknown'|'out-of-stock';firstSeen:string;lastChecked:string;
  availableAt:string|null;endsAt:string|null;coupon:string|null;note:string|null;reference:string;
  priceChangedAt?:string;imageFallbacks?:string[];membershipRequired?:boolean;priceUnit?:string;
  giveawayType?:'game'|'loot'|'playtest';giveawayEndsText?:string;
  priceContext?:'source-location'|'warehouse-advertised'|'online-advertised';
  sourceLocation?:{postalCode?:string;city?:string;state?:string;storeId?:string};
  promotions?:Promotion[];couponCandidates?:import('./catalog').Deal['couponCandidates'];productIdentity?:{itemId:string;sellerId?:string;variantId?:string;offerId?:string};
};
export type SourceStatus = {reportCount?:number;id:string;name:string;state:'live'|'error'|'needs-key'|'pending';count:number;checkedAt:string|null;lastSuccess?:string;message:string;durationMs?:number;freshness?:SourceFreshness};
export type Catalog = {deals:readonly Deal[];sources:readonly SourceStatus[];updatedAt:string;scanning:boolean;storage?:string};
export type CouponPlan = {price:number;savings:number;requirements:string[];promotions:Promotion[]};
export type PriceContextFilter='all'|'online-advertised'|'warehouse-advertised'|'source-location'|'unspecified';
export type FeedQuery = {query:string;category:string;retailer:string;condition:Condition|'all';maxPrice:number|null;minDiscount:number;sort:Sort;includeCoupons:boolean;sourceZip:string|null;priceContext?:PriceContextFilter;preferredStores?:readonly string[]} & ShoppingFilters;
export type CouponSummary = {price:number;savings:number;requiresEligibility:true;requirements:readonly string[]};
export type ListingDeal = Pick<Deal,'id'|'source'|'retailer'|'retailerId'|'title'|'category'|'price'|'originalPrice'|'currency'|'discount'|'image'|'condition'|'availability'|'firstSeen'|'lastChecked'|'endsAt'|'priceChangedAt'|'membershipRequired'|'priceUnit'|'priceContext'|'giveawayType'|'giveawayEndsText'> & {imageFallbacks?:readonly string[]};
export type ListingRow = ListingDeal & {
  coupon:CouponSummary|null;couponText:string|null;
  filterPrice:number;filterDiscount:number|null;filterOriginalPrice:number|null;filterSavings:number;
  validUntil:number;
};
export type FeedSummary = {
  totalCurrent:number;categories:readonly {id:string;count:number}[];
  retailers:readonly {id:string;name:string;count:number}[];
  localZipCounts:readonly {postalCode:string;count:number}[];
  sources:readonly SourceStatus[];updatedAt:string;scanning:boolean;
};
type CouponStage = {from:number;coupon:Readonly<CouponSummary>|null};
type PreparedRow = {deal:Readonly<ListingDeal>;shopping?:ShoppingFilters;searchKeys?:readonly string[];coupon:Readonly<CouponSummary>|null;couponStages:readonly CouponStage[];couponText:string|null;couponTextUntil:number;postalCode:string|null;validUntil:number;index:number};
export type PreparedCatalog = {
  revision:string;asOf:number;expiresAt:number;rows:readonly PreparedRow[];summary:Readonly<FeedSummary>;
};
type ScoredRow = {row:PreparedRow;priced:Readonly<ListingDeal>;score:number;coupon:Readonly<CouponSummary>|null;couponUntil:number};
export type PersonalizeContext = {query:Readonly<FeedQuery>;asOf:number;scoreDeal:(deal:ListingDeal)=>number};
export type Personalize = (allFiltered:readonly ListingDeal[],context:PersonalizeContext)=>readonly ListingDeal[];
export type QuerySnapshot = {
  id:string;revision:string;asOf:number;expiresAt:number;query:Readonly<FeedQuery>;
  rows:readonly ScoredRow[];highlights:readonly ScoredRow[];summary:Readonly<FeedSummary>;personalized:boolean;
  catalogRows:readonly PreparedRow[];
};
export type PageResult = {
  ok:true;snapshot:{id:string;revision:string;asOf:number;expiresAt:number;hasNewerRevision:boolean};
  totalMatching:number;summary:FeedSummary;highlights:ListingRow[];results:ListingRow[];
  offset:number;nextCursor:string|null;personalized:boolean;
} | {ok:false;code:'RESET_REQUIRED';reason:'snapshot-expired'|'snapshot-changed';resetCursor:null};
type Dependencies = {categoryIds:readonly string[];storeIds?:readonly string[];bestCouponPlan:(deal:Deal,now:number)=>CouponPlan|null};
const sorts = new Set(['best','newest','discount','savings','price','price-desc','ending-soon']);
const conditions = new Set(['all','new','used','open-box','refurbished','unknown']);
const fail=(message:string):never=>{throw new TypeError(message);};
const validTime=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
const tokenId=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(value);
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const observed=(deal:ListingDeal)=>Date.parse(deal.priceChangedAt||deal.firstSeen);
const offerEnd=(deal:ListingDeal)=>{const end=Date.parse(deal.endsAt||'');return Number.isFinite(end)?end:Number.MAX_SAFE_INTEGER;};
const saving=(deal:Pick<ListingDeal,'price'|'originalPrice'>)=>deal.originalPrice===null?0:Math.max(0,deal.originalPrice-deal.price);
export function canonicalPreferredStores(value:unknown,allowedStores?:ReadonlySet<string>):readonly string[]{
  if(value===undefined)return Object.freeze([]);
  if(!Array.isArray(value)||value.length>30||value.some(id=>typeof id!=='string'||!/^[a-z][a-z0-9-]{0,63}$/.test(id)||allowedStores&&!allowedStores.has(id)))return fail('Invalid preferred stores');
  return Object.freeze([...new Set(value as string[])].sort());
}
export function preferenceEligible(query:Pick<FeedQuery,'query'|'category'|'retailer'|'sort'> & ShoppingFilters){return query.sort==='best'&&query.query===''&&query.category==='all'&&query.retailer==='all'&&!hasShoppingFilters(query);}
function rankPreferredStores(rows:readonly ScoredRow[],preferred:ReadonlySet<string>):ScoredRow[]{
  const weighted=rows.map((row,index)=>({row,index,score:row.score+(preferred.has(row.row.deal.retailerId)?18:0)})).sort((a,b)=>b.score-a.score||a.index-b.index);
  const discovery=rows.filter(row=>!preferred.has(row.row.deal.retailerId)),seen=new Set<string>(),ranked:ScoredRow[]=[];let main=0,outside=0;
  while(ranked.length<rows.length){
    while(main<weighted.length&&seen.has(weighted[main].row.row.deal.id))main++;
    while(outside<discovery.length&&seen.has(discovery[outside].row.deal.id))outside++;
    const next=(ranked.length+1)%5===0&&outside<discovery.length?discovery[outside++]:weighted[main++].row;
    seen.add(next.row.deal.id);ranked.push(next);
  }
  return ranked;
}
function baseRank(deal:ListingDeal,now:number){return (deal.discount??0)*.65+Math.min(25,saving(deal)/10)+Math.max(0,10-(now-observed(deal))/3600000);}
function copySummary(summary:Readonly<FeedSummary>):FeedSummary{
  return {...summary,categories:summary.categories.map(x=>({...x})),retailers:summary.retailers.map(x=>({...x})),localZipCounts:summary.localZipCounts.map(x=>({...x})),sources:summary.sources.map(x=>({...x}))};
}
function project(row:ScoredRow,now:number,snapshotEnd:number):ListingRow{
  const coupon=row.coupon;
  return {...row.row.deal,...(row.row.deal.imageFallbacks?{imageFallbacks:[...row.row.deal.imageFallbacks]}:{}),coupon:coupon?{...coupon,requirements:[...coupon.requirements]}:null,couponText:now<row.row.couponTextUntil?row.row.couponText:null,
    filterPrice:row.priced.price,filterDiscount:row.priced.discount,filterOriginalPrice:row.priced.originalPrice,filterSavings:saving(row.priced),validUntil:Math.min(snapshotEnd,row.row.validUntil,row.couponUntil)};
}
function couponAt(row:PreparedRow,now:number){let selected=row.couponStages[0],until=row.validUntil;for(let i=1;i<row.couponStages.length;i++){const stage=row.couponStages[i];if(stage.from>now){until=Math.min(until,stage.from);break;}selected=stage;}return {coupon:selected.coupon,until};}
function pricedRow(row:PreparedRow,query:Readonly<FeedQuery>,now:number,rankAt:number):ScoredRow{
  const d=row.deal,{coupon,until}=couponAt(row,now),price=query.includeCoupons?coupon?.price??d.price:d.price,reference=d.originalPrice??d.price;
  const priced=Object.freeze({...d,price,originalPrice:reference>price?reference:null,discount:reference>price?Math.round((1-price/reference)*100):d.discount});
  return Object.freeze({row,priced,score:baseRank(priced,rankAt),coupon,couponUntil:until});
}
function priceMatches(row:ScoredRow,query:Readonly<FeedQuery>){return (query.maxPrice===null||row.priced.price<=query.maxPrice)&&(row.priced.discount??0)>=query.minDiscount;}
function remainingRow(row:ScoredRow,query:Readonly<FeedQuery>,now:number,rankAt:number):ScoredRow|null{
  if(row.row.validUntil<=now)return null;
  const current=now<row.couponUntil?row:pricedRow(row.row,query,now,rankAt);
  return priceMatches(current,query)?current:null;
}
type Cursor = {v:1;s:string;r:string;o:number;l:number};
function encodeCursor(cursor:Cursor){return 'p1.'+btoa(JSON.stringify(cursor)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');}
function decodeCursor(value:string):Cursor{
  if(typeof value!=='string'||value.length>1024||!/^p1\.[A-Za-z0-9_-]+$/.test(value))return fail('Invalid feed cursor');
  let parsed:unknown;
  try{const raw=value.slice(3).replaceAll('-','+').replaceAll('_','/');parsed=JSON.parse(atob(raw+'='.repeat((4-raw.length%4)%4)));}catch{return fail('Invalid feed cursor');}
  if(!record(parsed)||Object.keys(parsed).sort().join(',')!=='l,o,r,s,v'||parsed.v!==1||!tokenId(parsed.s)||!tokenId(parsed.r)
    ||!Number.isSafeInteger(parsed.o)||typeof parsed.o!=='number'||parsed.o<0||parsed.o>100000
    ||!Number.isInteger(parsed.l)||typeof parsed.l!=='number'||parsed.l<1||parsed.l>48)return fail('Invalid feed cursor');
  return parsed as Cursor;
}

/** The route uses this ID to find the retained snapshot, then still checks ownership. */
export function cursorSnapshotId(cursor:string):string{return decodeCursor(cursor).s;}

export function createFeedEngine({categoryIds,bestCouponPlan,storeIds=[]}:Dependencies){
  if(!Array.isArray(categoryIds)||categoryIds.length>100||new Set(categoryIds).size!==categoryIds.length||categoryIds.some(id=>!/^[-a-z0-9]{1,48}$/.test(id)||id==='all'))fail('Invalid category taxonomy');
  const categories=new Set(categoryIds);
  const preferredStoreIds=new Set(storeIds);
  function normalizeQuery(value:unknown={}):FeedQuery{
    if(!record(value)||Object.keys(value).some(key=>!['query','category','retailer','condition','maxPrice','minDiscount','sort','includeCoupons','sourceZip','priceContext','preferredStores',...shoppingFilterKeys].includes(key)))return fail('Invalid feed filters');
    const query=value.query??'',category=value.category??'all',retailer=value.retailer??'all',condition=value.condition??'all',maxPrice=value.maxPrice??null,minDiscount=value.minDiscount??0,sort=value.sort??'best',includeCoupons=value.includeCoupons??true,sourceZip=value.sourceZip??null;
    if(sourceZip!==null&&(typeof sourceZip!=='string'||!/^\d{5}$/.test(sourceZip)))return fail('Source ZIP must contain five digits');
    const priceContext=value.priceContext??'all';
    if(typeof priceContext!=='string'||!['all','online-advertised','warehouse-advertised','source-location','unspecified'].includes(priceContext))return fail('Invalid price context');
    if(typeof query!=='string'||query.length>160||/[\u0000-\u001f\u007f]/.test(query))return fail('Search must be at most160 characters');
    if(typeof category!=='string'||(category!=='all'&&!categories.has(category)))return fail('Unknown category');
    if(typeof retailer!=='string'||!/^[a-z][a-z0-9-]{0,63}$/.test(retailer))return fail('Invalid retailer');
    if(typeof condition!=='string'||!conditions.has(condition))return fail('Invalid condition');
    if(maxPrice!==null&&(!finite(maxPrice)||maxPrice<0||maxPrice>=1000000))return fail('Invalid maximum price');
    if(!finite(minDiscount)||minDiscount<0||minDiscount>100)return fail('Invalid minimum discount');
    if(typeof sort!=='string'||!sorts.has(sort)||typeof includeCoupons!=='boolean')return fail('Invalid sort or coupon toggle');
    // Search stays literal, matching current includes() behavior: no trim, regex or token rewriting.
    const shopping=canonicalShoppingFilters(value);
    const preferredStores=canonicalPreferredStores(value.preferredStores,preferredStoreIds);
    return {query,category,retailer,condition:condition as FeedQuery['condition'],maxPrice,minDiscount,sort:sort as Sort,includeCoupons,sourceZip,...shopping,...(priceContext==='all'?{}:{priceContext:priceContext as PriceContextFilter}),...(preferredStores.length&&preferenceEligible({query,category,retailer,sort:sort as Sort,...shopping})?{preferredStores}:{})};
  }
  function queryFromParams(params:URLSearchParams):{query:FeedQuery;limit:number;cursor:string|null}{
    const allowed=new Set(['q','category','retailer','condition','maxPrice','minDiscount','sort','includeCoupons','sourceZip','priceContext','preferredStores','limit','cursor',...shoppingFilterKeys]);
    for(const key of params.keys())if(!allowed.has(key)||params.getAll(key).length!==1)fail('Unknown or repeated feed parameter');
    const numberParam=(key:string,fallback:number|null)=>{const v=params.get(key);if(v===null||v==='')return fallback;if(!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(v))return fail('Invalid numeric filter');return Number(v);};
    const coupons=params.get('includeCoupons');if(coupons!==null&&!['true','false'].includes(coupons))fail('Invalid coupon toggle');
    const limit=numberParam('limit',24);if(!Number.isInteger(limit)||limit===null||limit<1||limit>48)fail('Page size must be1–48');
    const cursor=params.get('cursor');if(cursor!==null)decodeCursor(cursor);
    const preferred=params.get('preferredStores');
    if(preferred!==null&&(preferred.length>1949||preferred===''))fail('Invalid preferred stores');
    return {query:normalizeQuery({...shoppingFiltersFromParams(params),query:params.get('q')??'',category:params.get('category')??'all',retailer:params.get('retailer')??'all',condition:params.get('condition')??'all',maxPrice:numberParam('maxPrice',null),minDiscount:numberParam('minDiscount',0),sort:params.get('sort')??'best',includeCoupons:coupons!=='false',sourceZip:params.get('sourceZip'),priceContext:params.get('priceContext')??'all',...(preferred===null?{}:{preferredStores:preferred.split(',')})}),limit:limit as number,cursor};
  }

  /**
   * Prepare once per catalog revision, not once per query/page. Full promotion
   * objects are used for coupon calculation and discarded from this snapshot.
   * storageExpiresAt MUST contain the persisted row TTLs in production; the Deal
   * model alone currently carries endsAt but not every storage expiration.
   */
  function prepareCatalog(catalog:Catalog,{revision,asOf,maxAgeMs=120000,storageExpiresAt}:{revision:string;asOf:number;maxAgeMs?:number;storageExpiresAt?:ReadonlyMap<string,number>}):PreparedCatalog{
    if(!tokenId(revision)||!validTime(asOf)||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<1||maxAgeMs>300000)fail('Invalid snapshot bounds');
    if(!catalog||!Array.isArray(catalog.deals)||catalog.deals.length>100000||!Array.isArray(catalog.sources)||catalog.sources.length>100)fail('Invalid catalog bounds');
    const expiresAt=asOf+maxAgeMs;const rows:PreparedRow[]=[];const seen=new Set<string>();
    const counts=new Map(categoryIds.map(id=>[id,0]));const stores=new Map<string,{id:string;name:string;count:number}>();const sources=new Map<string,number>();
    const zips=new Map<string,number>();
    for(const deal of catalog.deals){
      if(!deal||typeof deal.id!=='string'||!deal.id||deal.id.length>600||seen.has(deal.id))fail('Distinct catalog IDs required');seen.add(deal.id);
      if(!categories.has(deal.category)||!finite(deal.price)||deal.price<0||!Number.isFinite(Date.parse(deal.firstSeen))||!Number.isFinite(Date.parse(deal.lastChecked))||(deal.priceChangedAt&&!Number.isFinite(Date.parse(deal.priceChangedAt))))fail('Normalized catalog rows required');
      if(storageExpiresAt&&!storageExpiresAt.has(deal.id))fail('Storage expiry map must cover every catalog row');
      const end=deal.endsAt?Date.parse(deal.endsAt):Infinity,storageEnd=storageExpiresAt?.get(deal.id)??Infinity;
      if(storageEnd!==Infinity&&!validTime(storageEnd))fail('Invalid storage expiry');
      if(deal.availability==='out-of-stock'||!(end>asOf)||!(storageEnd>asOf))continue;
      const couponSummary=(at:number)=>{const plan=bestCouponPlan(deal,at);
        if(plan&&(!finite(plan.price)||plan.price<0||plan.price>=deal.price||!finite(plan.savings)||plan.savings<0||!Array.isArray(plan.requirements)||plan.requirements.some(r=>typeof r!=='string')))fail('Invalid coupon plan from adapter');
        return plan?Object.freeze({price:plan.price,savings:plan.savings,requiresEligibility:true as const,requirements:Object.freeze([...plan.requirements])}):null;};
      const coupon=couponSummary(asOf);
      // Known expiry transitions are precomputed once, preserving the exact
      // bestCouponPlan semantics without retaining heavy promotion objects.
      const promotionEnds=(Array.isArray(deal.promotions)?deal.promotions:[]).map(p=>p?.expiresAt?Date.parse(p.expiresAt):Infinity).filter(Number.isFinite);
      const candidateEnds=(Array.isArray(deal.couponCandidates)?deal.couponCandidates:[]).map(p=>p?.expiresAt?Date.parse(p.expiresAt):Infinity).filter(Number.isFinite);
      const authoritative=deal.promotions!==undefined||deal.couponCandidates!==undefined;
      const couponText=authoritative?(additionalCouponTerms(deal,asOf).length?'Additional offer · review terms':null):deal.coupon;
      const boundaries=[...new Set(promotionEnds.filter(at=>at>asOf&&at<expiresAt))].sort((a,b)=>a-b);
      const couponStages=Object.freeze([{from:asOf,coupon},...boundaries.map(from=>({from,coupon:couponSummary(from)}))].map(s=>Object.freeze(s)));
      const d:ListingDeal={id:deal.id,source:deal.source,retailer:deal.retailer,retailerId:deal.retailerId,title:deal.title,category:deal.category,
        price:deal.price,originalPrice:deal.originalPrice,currency:deal.currency,discount:deal.discount,image:deal.image,condition:deal.condition,availability:deal.availability,
        firstSeen:deal.firstSeen,lastChecked:deal.lastChecked,endsAt:deal.endsAt,
        ...(deal.imageFallbacks?.length?{imageFallbacks:Object.freeze([...new Set(deal.imageFallbacks.filter(url=>typeof url==='string'&&url.length>0&&url.length<=2048&&url!==deal.image))].slice(0,4))}:{}),
        ...(typeof deal.priceUnit==='string'&&deal.priceUnit.length<=160?{priceUnit:deal.priceUnit}:{}),...(deal.priceChangedAt?{priceChangedAt:deal.priceChangedAt}:{}),...(deal.membershipRequired?{membershipRequired:true}:{}),...(deal.priceContext?{priceContext:deal.priceContext}:{}),
        ...(deal.source==='gamerpower'&&deal.giveawayType?{giveawayType:deal.giveawayType}:{}),...(deal.source==='gamerpower'&&deal.giveawayEndsText?{giveawayEndsText:deal.giveawayEndsText}:{})};
      const postalCode=/^\d{5}$/.test(deal.sourceLocation?.postalCode||'')?deal.sourceLocation!.postalCode!:null;
      const facets=extractShoppingFacets(deal);
      const shopping:ShoppingFilters={};
      for(const key of shoppingFilterKeys){const ids=facets[key].map(value=>value.id);if(ids.length)shopping[key]=Object.freeze(ids);}
      rows.push(Object.freeze({deal:Object.freeze(d),shopping:Object.freeze(shopping),searchKeys:productSearchKeys(deal),coupon,couponStages,couponText,couponTextUntil:Math.min(expiresAt,...[...promotionEnds,...candidateEnds].filter(at=>at>asOf)),postalCode,validUntil:Math.min(expiresAt,end,storageEnd),index:rows.length}));
      counts.set(deal.category,(counts.get(deal.category)||0)+1);sources.set(deal.source,(sources.get(deal.source)||0)+1);
      if(postalCode)zips.set(postalCode,(zips.get(postalCode)||0)+1);
      const store=stores.get(deal.retailerId);if(store)store.count++;else stores.set(deal.retailerId,{id:deal.retailerId,name:deal.retailer,count:1});
    }
    const publicSources=catalog.sources.map(s=>Object.freeze({id:s.id,name:s.name,state:s.state,count:sources.get(s.id)||0,...(Number.isSafeInteger(s.reportCount)&&s.reportCount!>=0?{reportCount:s.reportCount}:{}),checkedAt:s.checkedAt,message:s.message,
      ...(s.lastSuccess?{lastSuccess:s.lastSuccess}:{}),...(s.durationMs!==undefined?{durationMs:s.durationMs}:{})}));
    const summary=Object.freeze({totalCurrent:rows.length,categories:Object.freeze([{id:'all',count:rows.length},...counts].map(value=>Array.isArray(value)?Object.freeze({id:value[0] as string,count:value[1] as number}):Object.freeze(value))),
      retailers:Object.freeze([...stores.values()].sort((a,b)=>a.name.localeCompare(b.name)).map(s=>Object.freeze(s))),localZipCounts:Object.freeze([...zips].sort(([a],[b])=>a.localeCompare(b)).map(([postalCode,count])=>Object.freeze({postalCode,count}))),sources:Object.freeze(publicSources),updatedAt:catalog.updatedAt,scanning:catalog.scanning});
    return Object.freeze({revision,asOf,expiresAt,rows:Object.freeze(rows),summary});
  }

  function createQuerySnapshot(prepared:PreparedCatalog,rawQuery:unknown,{id,personalize}:{id:string;personalize?:Personalize}):QuerySnapshot{
    if(!tokenId(id))fail('A unique query snapshot ID is required');
    const query=Object.freeze(normalizeQuery(rawQuery));const needle=query.query.toLowerCase(),productNeedle=productSearchNeedle(query.query);
    const rows:ScoredRow[]=[];
    for(const row of prepared.rows){
      const d=row.deal;
      if(shoppingFilterKeys.some(key=>query[key]?.length&&!query[key]!.some(id=>row.shopping?.[key]?.includes(id))))continue;
      if(query.priceContext&&query.priceContext!=='all'&&(d.priceContext??'unspecified')!==query.priceContext)continue;
      if(query.sourceZip!==null&&row.postalCode!==query.sourceZip||query.category!=='all'&&d.category!==query.category||query.retailer!=='all'&&d.retailerId!==query.retailer||query.condition!=='all'&&d.condition!==query.condition||(!`${d.title} ${d.retailer}`.toLowerCase().includes(needle)&&!productNeedle.some(key=>row.searchKeys?.includes(key))))continue;
      const scored=pricedRow(row,query,prepared.asOf,prepared.asOf);if(!priceMatches(scored,query))continue;rows.push(scored);
    }
    rows.sort((a,b)=>query.sort==='newest'?observed(b.priced)-observed(a.priced):query.sort==='discount'?(b.priced.discount??-1)-(a.priced.discount??-1):query.sort==='price'?a.priced.price-b.priced.price:query.sort==='price-desc'?b.priced.price-a.priced.price:query.sort==='ending-soon'?offerEnd(a.priced)-offerEnd(b.priced):query.sort==='savings'?saving(b.priced)-saving(a.priced):b.score-a.score);
    let ranked=rows,personalized=false;
    if(!personalize&&query.preferredStores?.length&&rows.some(row=>query.preferredStores!.includes(row.row.deal.retailerId))){ranked=rankPreferredStores(rows,new Set(query.preferredStores));personalized=true;}
    if(personalize&&query.sort==='best'&&rows.length){
      const byId=new Map(rows.map(row=>[row.row.deal.id,row]));
      const reordered=personalize(Object.freeze(rows.map(row=>row.row.deal)),{query,asOf:prepared.asOf,scoreDeal:deal=>byId.get(deal.id)?.score??fail('Unrecognized ranking candidate')});
      if(!Array.isArray(reordered)||reordered.length!==rows.length||new Set(reordered.map(d=>d?.id)).size!==rows.length||reordered.some(d=>!byId.has(d?.id)))fail('Personalization must preserve the entire filtered candidate set');
      ranked=reordered.map(d=>byId.get(d.id)!);personalized=true;
    }
    const candidates=ranked.filter(r=>r.row.deal.price>0&&!!r.row.deal.originalPrice).sort((a,b)=>saving(b.row.deal)-saving(a.row.deal));
    const counts=new Map<string,number>(),highlights:ScoredRow[]=[];
    for(const row of candidates){const category=row.row.deal.category,count=counts.get(category)||0;if(count>=2)continue;highlights.push(row);counts.set(category,count+1);if(highlights.length===24)break;}
    if(highlights.length<24){const selected=new Set(highlights.map(row=>row.row.deal.id));for(const row of candidates){if(!selected.has(row.row.deal.id))highlights.push(row);if(highlights.length===24)break;}}
    highlights.sort((a,b)=>observed(a.row.deal)-observed(b.row.deal)||a.row.deal.id.localeCompare(b.row.deal.id));
    return Object.freeze({id,revision:prepared.revision,asOf:prepared.asOf,expiresAt:prepared.expiresAt,query,rows:Object.freeze(ranked),highlights:Object.freeze(highlights),summary:prepared.summary,catalogRows:prepared.rows,personalized});
  }

  function page(snapshot:QuerySnapshot,{cursor,limit=24,now,latestRevision}:{cursor?:string|null;limit?:number;now:number;latestRevision?:string}):PageResult{
    if(!validTime(now)||!Number.isInteger(limit)||limit<1||limit>48)fail('Invalid page size or time');
    const token=cursor?decodeCursor(cursor):null;
    if(token&&(token.s!==snapshot.id||token.r!==snapshot.revision))return {ok:false,code:'RESET_REQUIRED',reason:'snapshot-changed',resetCursor:null};
    if(now>=snapshot.expiresAt)return {ok:false,code:'RESET_REQUIRED',reason:'snapshot-expired',resetCursor:null};
    if(now<snapshot.asOf)fail('Page clock precedes snapshot');
    if(token&&token.l!==limit)fail('Keep the same page size while continuing');
    const offset=token?.o??0;if(offset>snapshot.rows.length)fail('Cursor is beyond this result set');
    const surviving=snapshot.rows.map(row=>remainingRow(row,snapshot.query,now,snapshot.asOf));
    const results:ListingRow[]=[];let end=offset;
    while(end<surviving.length&&results.length<limit){const row=surviving[end++];if(row)results.push(project(row,now,snapshot.expiresAt));}
    // Skip expired positions after the page, so nextCursor never promises an empty page.
    while(end<surviving.length&&!surviving[end])end++;
    const nextCursor=end<snapshot.rows.length?encodeCursor({v:1,s:snapshot.id,r:snapshot.revision,o:end,l:limit}):null;
    // Date the sample to its snapshot so unchanged polling preserves the ETag.
    // Expired rows still leave the sample at response time below.
    const freshness=createSourceFreshness(snapshot.asOf);
    const summary=copySummary(snapshot.summary),counts=new Map<string,number>(),stores=new Map<string,number>(),sources=new Map<string,number>(),zips=new Map<string,number>();
    for(const row of snapshot.catalogRows){if(row.validUntil<=now)continue;const d=row.deal;freshness.record(d.source,d.lastChecked);counts.set(d.category,(counts.get(d.category)||0)+1);stores.set(d.retailerId,(stores.get(d.retailerId)||0)+1);sources.set(d.source,(sources.get(d.source)||0)+1);if(row.postalCode)zips.set(row.postalCode,(zips.get(row.postalCode)||0)+1);}
    summary.totalCurrent=[...counts.values()].reduce((a,b)=>a+b,0);summary.categories=summary.categories.map(c=>({...c,count:c.id==='all'?summary.totalCurrent:counts.get(c.id)||0}));
    summary.retailers=summary.retailers.map(s=>({...s,count:stores.get(s.id)||0})).filter(s=>s.count>0);summary.sources=summary.sources.map(s=>({...s,count:sources.get(s.id)||0,freshness:freshness.summarize(s.id)}));summary.localZipCounts=summary.localZipCounts.map(z=>({...z,count:zips.get(z.postalCode)||0})).filter(z=>z.count>0);
    return {ok:true,snapshot:{id:snapshot.id,revision:snapshot.revision,asOf:snapshot.asOf,expiresAt:snapshot.expiresAt,hasNewerRevision:latestRevision!==undefined&&latestRevision!==snapshot.revision},
      totalMatching:surviving.filter(Boolean).length,summary,highlights:snapshot.highlights.flatMap(row=>{const current=remainingRow(row,snapshot.query,now,snapshot.asOf);return current?[project(current,now,snapshot.expiresAt)]:[];}),results,offset,nextCursor,personalized:snapshot.personalized};
  }
  return {normalizeQuery,queryFromParams,prepareCatalog,createQuerySnapshot,page};
}
