import {load} from 'cheerio';
import {request} from './retailer-core';
import {calendarBounds} from './retailer-promotions';
import {HARBOR_COUPON_FEED,OFFICIAL_DISCOVERY_TTL,officialDiscoveryUrl,validateOfficialDiscoveryFeed,type OfficialDiscoveryFeed,type OfficialCouponDiscovery} from './official-coupon-discoveries';
export const HARBOR_COUPONS={url:HARBOR_COUPON_FEED,intervalMs:15*60_000};
export const HARBOR_COLLECTOR_REVISION='rss-2026-09-14-b';
// Retry known pre-upgrade recognition failures once; retailer HTTP errors retain their backoff.
export function canRetryHarborRuntimeFix(status:{id:string;state:string;message?:string;collectorRevision?:string}|null){
  return status?.id==='harborfreight'&&status.state==='error'&&status.collectorRevision!==HARBOR_COLLECTOR_REVISION&&(
    status.message?.startsWith('Invalid redirect value, must be one of "follow" or "manual" ("error" won\'t be implemented')===true||
    status.message==='Harbor Freight coupon evidence changed; a complete source check is needed');
}
const clean=(value:string)=>value.replace(/\s+/g,' ').trim();
const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
function fail():never{throw new Error('Harbor Freight coupon evidence changed; a complete source check is needed');}
type RssProduct={id:string;url:string;title:string;published:string;name:string;itemId:string;price:number;code:string;through:string;productUrl:string|null};
type Campaign={id:string;url:string;links:string[];content:string};
export function parseHarborCouponRss(xml:string,now=Date.now()){
  if(typeof xml!=='string'||!xml||xml.length>4*1024*1024)fail();
  const $=load(xml,{xml:true}),channel=$('rss > channel');
  if(channel.length!==1||channel.children('title').text()!=='Harbor Freight Coupons')fail();
  const products:RssProduct[]=[],campaigns:Campaign[]=[];
  const items=channel.children('item').toArray();if(!items.length||items.length>150)fail();
  for(const item of items){
    const node=$(item),categories=node.children('category').map((_,el)=>$(el).text()).get(),url=node.children('link').text().trim();
    const content=node.children().filter((_,el)=>el.type==='tag'&&el.name==='content:encoded').text();
    const body=load(content),id=/^https:\/\/go\.harborfreight\.com\/\?p=([1-9]\d{0,15})$/.exec(node.children('guid').text().trim())?.[1];
    if(categories.includes('Product Coupon')){
      if(!id)fail();officialDiscoveryUrl(url,'coupon');
      const text=clean(body.root().text()),match=/^Buy the (.+?) \(Item (\d{4,8})\) for \$(\d{1,6}(?:\.\d{2})?) with coupon code (\d{8}), valid through ([A-Z][a-z]+) (\d{1,2}), (\d{4})\./.exec(text);
      if(!match)fail();const [,name,itemId,price,code,month,day,year]=match,monthNumber=months.indexOf(month)+1;
      if(!monthNumber)fail();const through=`${year}-${String(monthNumber).padStart(2,'0')}-${day.padStart(2,'0')}`;
      if(calendarBounds(through,through).end<=now)continue;
      const publishedAt=Date.parse(node.children('pubDate').text());if(!Number.isFinite(publishedAt)||publishedAt>now+5000)fail();
      let productUrl:string|null=null;
      const raw=body('a[href]').first().attr('href');if(raw)try{const valid=officialDiscoveryUrl(raw,'product');if(new URL(valid).pathname.endsWith('-'+itemId+'.html'))productUrl=valid;}catch{}
      const title=clean(node.children('title').text()),titlePrice=/ for \$(\d{1,6}(?:\.\d{2})?)$/.exec(title);
      if(!titlePrice||Number(titlePrice[1])!==Number(price))fail();
      products.push({id,url,title,published:new Date(publishedAt).toISOString(),name,itemId,price:Math.round(Number(price)*100),code,through,productUrl});
    }else if(categories.includes('Landing Page - Digital')&&id){
      try{officialDiscoveryUrl(url,'campaign');}catch{continue;}
      campaigns.push({id,url,links:body('a[href]').map((_,el)=>body(el).attr('href')||'').get(),content});
    }
  }
  if(!products.length||new Set(products.map(row=>row.id)).size!==products.length||new Set(products.map(row=>row.url)).size!==products.length||new Set(products.map(row=>row.code)).size!==products.length)fail();
  const useful=campaigns.filter(campaign=>products.some(row=>campaign.links.includes(row.url)));
  if(!useful.length||useful.length>3||products.some(row=>!useful.some(campaign=>campaign.links.includes(row.url))))fail();
  return {products,campaigns:useful};
}
export function parseHarborCouponCampaign(html:string,campaign:Campaign,products:RssProduct[],observedAt:string,embedded=false):OfficialDiscoveryFeed{
  if(typeof html!=='string'||!html||html.length>4*1024*1024)fail();
  officialDiscoveryUrl(campaign.url,'campaign');
  const $=load(html),observed=Date.parse(observedAt),entries:OfficialCouponDiscovery[]=[];
  const images=new Map<string,{url:string;altText:string;width:number;height:number}>();
  for(const image of $(embedded?'img':'article img').toArray()){
    const element=$(image),href=element.closest('a[href]').attr('href');if(!href)continue;
    try{officialDiscoveryUrl(href,'coupon');}catch{continue;}
    if(!products.some(row=>row.url===href))fail();
    if(images.has(href))fail();
    const url=element.attr('data-orig-file')||element.attr('src')||'';officialDiscoveryUrl(url,'artwork');
    const size=element.attr('data-orig-size')?.match(/^(\d+),(\d+)$/);
    images.set(href,{url,altText:clean(element.attr('alt')||''),width:Number(size?.[1]||element.attr('width')),height:Number(size?.[2]||element.attr('height'))});
  }
  for(const row of products.filter(row=>campaign.links.includes(row.url))){
    const art=images.get(row.url);if(!art)fail();
    const alt=/^Buy the (.+) \(Item (\d+(?:\/\d+)*)\) for \$(\d{1,6}(?:\.\d{2})?), valid through (\d{1,2})\/(\d{1,2})\/(\d{4})\.$/.exec(art.altText);if(!alt)fail();
    const through=`${alt[6]}-${alt[4].padStart(2,'0')}-${alt[5].padStart(2,'0')}`,artItems=alt[2].split('/');
    if(through!==row.through||Math.round(Number(alt[3])*100)!==row.price)fail();
    entries.push({kind:'official-coupon-discovery',id:'harborfreight-discovery:'+row.id,retailerId:'harborfreight',retailer:'Harbor Freight',sourceTitle:row.title,reportedProductName:row.name,
      sourceUrl:row.url,discoveryUrl:HARBOR_COUPON_FEED,campaignUrl:campaign.url,sourcePublishedAt:row.published,observedAt,validUntil:Math.min(observed+OFFICIAL_DISCOVERY_TTL,calendarBounds(row.through,row.through).end),
      validFromDate:null,validThroughDate:row.through,datePrecision:'date-only',sourceTimezone:null,publishedCode:row.code,reportedCouponPriceCents:row.price,currency:'USD',primaryItemId:row.itemId,artworkAltItemIds:artItems,itemApplicabilityVerified:false,productUrl:row.productUrl,
      couponArtwork:{...art,discoveredOn:embedded?HARBOR_COUPON_FEED:campaign.url,contentVerified:false},termsState:'source-artwork-untranscribed',termsUrl:row.url,redemptionChannel:'unknown',quantityLimit:null,membershipRequirement:'unknown',stacking:'unknown',checkoutVerified:false,cartCalculationAllowed:false,
      qualityNotes:[...(row.title.replace(/ for \$\d+(?:\.\d{2})?$/,'')!==row.name?['The source heading and product description differ. Both are retained.']:[]),...(!artItems.includes(row.itemId)?['The source and image caption spell the item number differently. Confirm the item on the original coupon.']:[]),...(!row.productUrl?['The source product link could not be confirmed. Use the original coupon link.']:[])]});
  }
  return validateOfficialDiscoveryFeed({sourceId:'harborfreight',campaignId:campaign.id,campaignUrl:campaign.url,observedAt,retailerInventoryComplete:false,entries},observed);
}
export async function collectHarborCoupons(read=request,now=Date.now()){
  const observedAt=new Date(now).toISOString(),rss=await read(HARBOR_COUPON_FEED,{redirect:'manual',headers:{Accept:'application/rss+xml,application/xml;q=0.9'}}),parsed=parseHarborCouponRss(await rss.text(),now),discoveryFeeds:OfficialDiscoveryFeed[]=[];
  let incomplete=0;
  for(const campaign of parsed.campaigns){try{discoveryFeeds.push(parseHarborCouponCampaign(campaign.content,campaign,parsed.products,observedAt,true));}catch{incomplete++;}}
  if(!discoveryFeeds.length)fail();
  return {deals:[],discoveryFeeds,snapshot:false,message:`${new Set(discoveryFeeds.flatMap(feed=>feed.entries.map(row=>row.id))).size} official coupon discoveries · ${incomplete?`${incomplete} campaign${incomplete===1?'':'s'} awaiting a complete source check`:'read original coupon conditions'}`};
}
