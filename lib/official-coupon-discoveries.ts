import {z} from 'zod';
import {calendarBounds} from './retailer-promotions';

export const OFFICIAL_DISCOVERY_TTL=30*60_000;
export const OFFICIAL_DISCOVERY_KIND='official-coupon-discovery-feed';
export const HARBOR_COUPON_FEED='https://go.harborfreight.com/feed/';
export const HARBOR_COUPON_PAGE2='https://go.harborfreight.com/feed/?paged=2';
const label=z.string().min(1).max(1000).refine(value=>value.trim().length>0&&!/[\x00-\x1f\x7f]/.test(value));
const digits=z.string().regex(/^\d{4,8}$/);
export function officialDiscoveryUrl(value:string,kind:'coupon'|'campaign'|'artwork'|'product'){
  if(typeof value!=='string'||value.length>2048||value.includes('\\'))throw new TypeError('Invalid coupon link');
  const url=new URL(value),host=kind==='artwork'?'hftcdn.b-cdn.net':kind==='product'?'www.harborfreight.com':'go.harborfreight.com';
  if(url.protocol!=='https:'||url.hostname!==host||url.port||url.username||url.password||url.hash||/%(?:2e|2f|5c)/i.test(value))throw new TypeError('Invalid coupon link');
  const paths={coupon:/^\/coupons\/\d{4}\/\d{2}\/\d+-\d{4,8}\/$/,campaign:/^\/cpi\/digital\/\d{4}\/\d{2}\/[a-z0-9-]+\/$/,artwork:/^\/wp-content\/uploads\/\d{4}\/\d{2}\/\d+_\d{8}\.png$/,product:/^\/[a-z0-9-]+-\d{4,8}\.html$/};
  if(!paths[kind].test(url.pathname)||(kind==='coupon'||kind==='campaign')&&url.search||kind==='artwork'&&url.search&&!/^\?w=[1-9]\d{1,3}$/.test(url.search))throw new TypeError('Invalid coupon path');
  return url.href;
}
const link=(kind:Parameters<typeof officialDiscoveryUrl>[1])=>z.string().max(2048).refine(value=>{try{return officialDiscoveryUrl(value,kind)===value;}catch{return false;}});
export const officialCouponDiscovery=z.object({
  kind:z.literal('official-coupon-discovery'),id:z.string().regex(/^harborfreight-discovery:[1-9]\d{0,15}$/),
  retailerId:z.literal('harborfreight'),retailer:z.literal('Harbor Freight'),sourceTitle:label,reportedProductName:label,
  sourceUrl:link('coupon'),discoveryUrl:z.union([z.literal(HARBOR_COUPON_FEED),z.literal(HARBOR_COUPON_PAGE2)]),campaignUrl:link('campaign'),
  sourcePublishedAt:z.string().datetime(),observedAt:z.string().datetime(),validUntil:z.number().int().positive(),
  validFromDate:z.null(),validThroughDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),datePrecision:z.literal('date-only'),sourceTimezone:z.null(),
  publishedCode:z.string().regex(/^\d{8}$/),reportedCouponPriceCents:z.number().int().positive().max(100_000_000),currency:z.literal('USD'),
  primaryItemId:digits,artworkAltItemIds:z.array(digits).min(1).max(50),itemApplicabilityVerified:z.literal(false),productUrl:link('product').nullable(),
  couponArtwork:z.object({url:link('artwork'),altText:label,discoveredOn:z.union([link('campaign'),z.literal(HARBOR_COUPON_FEED)]),contentVerified:z.literal(false),width:z.number().int().min(1).max(10000),height:z.number().int().min(1).max(10000)}).strict(),
  termsState:z.literal('source-artwork-untranscribed'),termsUrl:link('coupon'),redemptionChannel:z.literal('unknown'),quantityLimit:z.null(),membershipRequirement:z.literal('unknown'),stacking:z.literal('unknown'),
  checkoutVerified:z.literal(false),cartCalculationAllowed:z.literal(false),qualityNotes:z.array(label).max(5)
}).strict();
export type OfficialCouponDiscovery=z.infer<typeof officialCouponDiscovery>;
export const officialDiscoveryFeed=z.object({sourceId:z.literal('harborfreight'),campaignId:z.string().regex(/^[1-9]\d{0,15}$/),campaignUrl:link('campaign'),observedAt:z.string().datetime(),retailerInventoryComplete:z.literal(false),entries:z.array(officialCouponDiscovery).min(1).max(150)}).strict();
export type OfficialDiscoveryFeed=z.infer<typeof officialDiscoveryFeed>;
export function currentOfficialDiscovery(row:OfficialCouponDiscovery,now=Date.now()){
  try{
    const observed=Date.parse(row.observedAt),published=Date.parse(row.sourcePublishedAt);
    return Number.isFinite(observed)&&observed<=now+5000&&observed>now-OFFICIAL_DISCOVERY_TTL&&published<=observed+5000&&
      row.validUntil>now&&row.validUntil<=Math.min(observed+OFFICIAL_DISCOVERY_TTL,calendarBounds(row.validThroughDate,row.validThroughDate).end)&&
      row.termsUrl===row.sourceUrl&&[row.campaignUrl,HARBOR_COUPON_FEED].includes(row.couponArtwork.discoveredOn)&&new URL(row.couponArtwork.url).pathname.endsWith('_'+row.publishedCode+'.png')&&
      (!row.productUrl||new URL(row.productUrl).pathname.endsWith('-'+row.primaryItemId+'.html'));
  }catch{return false;}
}
export function validateOfficialDiscoveryFeed(input:unknown,now=Date.now()):OfficialDiscoveryFeed{
  const feed=officialDiscoveryFeed.parse(input),ids=new Set<string>(),codes=new Set<string>();
  if(new TextEncoder().encode(JSON.stringify(feed)).length>250000)throw new TypeError('Coupon discovery document too large');
  for(const row of feed.entries){
    if(ids.has(row.id)||codes.has(row.publishedCode)||row.observedAt!==feed.observedAt||row.campaignUrl!==feed.campaignUrl||!currentOfficialDiscovery(row,now))throw new TypeError('Invalid coupon discovery evidence');
    ids.add(row.id);codes.add(row.publishedCode);
  }
  return feed;
}
export const officialDiscoveryKey=(feed:Pick<OfficialDiscoveryFeed,'campaignId'>)=>`official-coupon-discovery:harborfreight:${feed.campaignId}`;
export function officialDiscoveryQuery(records:unknown[],params:URLSearchParams,now=Date.now()){
  for(const key of params.keys())if(!['store','q','page','counts'].includes(key)||params.getAll(key).length!==1)throw new TypeError('Invalid discovery filter');
  if(params.has('counts')&&params.get('counts')!=='1')throw new TypeError('Invalid discovery filter');
  const store=params.get('store')||'all',q=(params.get('q')||'').trim(),requested=params.get('page')||'1';
  if(!/^[a-z0-9-]{1,80}$/.test(store)||q.length>120||/[\x00-\x1f\x7f]/.test(q)||!/^[1-9]\d{0,3}$/.test(requested))throw new TypeError('Invalid discovery filter');
  const byId=new Map<string,OfficialCouponDiscovery>();
  for(const record of records){const parsed=officialDiscoveryFeed.safeParse(record);if(!parsed.success)continue;
    for(const row of parsed.data.entries){if(row.observedAt!==parsed.data.observedAt||row.campaignUrl!==parsed.data.campaignUrl||!currentOfficialDiscovery(row,now))continue;const old=byId.get(row.id);if(!old||Date.parse(row.observedAt)>Date.parse(old.observedAt)||row.observedAt===old.observedAt&&JSON.stringify(row).localeCompare(JSON.stringify(old))<0)byId.set(row.id,row);}}
  const all=[...byId.values()],words=q.normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean);
  const rows=all.filter(row=>(store==='all'||store===row.retailerId)&&words.every(word=>`${row.retailer} ${row.sourceTitle} ${row.reportedProductName} ${row.publishedCode} ${row.primaryItemId} ${row.artworkAltItemIds.join(' ')}`.normalize('NFKC').toLowerCase().includes(word)))
    .sort((a,b)=>Date.parse(b.sourcePublishedAt)-Date.parse(a.sourcePublishedAt)||a.id.localeCompare(b.id));
  const totalPages=Math.max(1,Math.ceil(rows.length/12)),page=Math.min(Number(requested),totalPages);
  const stores=all.length?[{id:'harborfreight',name:'Harbor Freight',count:all.length,validUntil:Math.min(...all.map(row=>row.validUntil))}]:[];
  return {rows:params.has('counts')?[]:rows.slice((page-1)*12,page*12),total:rows.length,totalPages,page,nextPage:page<totalPages?page+1:null,stores,checkedAt:all.map(row=>row.observedAt).sort().at(-1)||null};
}
export type OfficialDiscoveryPage=ReturnType<typeof officialDiscoveryQuery>;
const pageSchema=z.object({rows:z.array(officialCouponDiscovery).max(12),total:z.number().int().min(0).max(2400),totalPages:z.number().int().min(1).max(200),page:z.number().int().min(1).max(200),nextPage:z.number().int().positive().nullable(),
  stores:z.array(z.object({id:z.literal('harborfreight'),name:z.literal('Harbor Freight'),count:z.number().int().positive().max(2400),validUntil:z.number().int().positive()}).strict()).max(1),checkedAt:z.string().datetime().nullable()}).strict();
export function validateOfficialDiscoveryPage(input:unknown,counts=false,now=Date.now()):OfficialDiscoveryPage{
  const page=pageSchema.parse(input);
  if(page.totalPages!==Math.max(1,Math.ceil(page.total/12))||page.page>page.totalPages||page.nextPage!==(page.page<page.totalPages?page.page+1:null)||
    page.rows.length!==(counts?0:Math.min(12,Math.max(0,page.total-(page.page-1)*12)))||new Set(page.rows.map(row=>row.id)).size!==page.rows.length||page.rows.some(row=>!currentOfficialDiscovery(row,now))||
    page.stores.some(store=>store.validUntil<=now||store.validUntil>now+OFFICIAL_DISCOVERY_TTL+5000))throw new TypeError('Saved coupons need another check');
  return page;
}
