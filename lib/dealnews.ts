import {load} from 'cheerio';
import {createDealNewsParser,DEALNEWS_MERCHANT_FEEDS,dealNewsRetailerId} from './dealnews-feed.mjs';
import {normalize,classify,request} from './retailer-core';
import {digest} from './security';
import type {Provider} from './providers';
import type {PublisherOffer} from './publisher-markup';
import extraMerchants from './dealnews-merchants.json';

export type PublisherEntry=PublisherOffer & {id:string;retailer:string;retailerId:string;validUntil:string;reportedPriceCents:number|null;couponCodes:string[];descriptionText:string;imageUrl:string|null;category:string};
export type PublisherFeed={retailerId:string;retailer:string;observedAt:string;feedUrl:string;entries:PublisherEntry[];rejected:number};
export const PUBLISHER_INTERVAL=600000,PUBLISHER_TTL=1800000;
const parse=createDealNewsParser(load);
const merchants=[...DEALNEWS_MERCHANT_FEEDS,...extraMerchants];
const nameKey=(value:string)=>value.trim().replace(/[’‘]/g,"'").toLowerCase();
function merchantId(name:string){return dealNewsRetailerId(name)||extraMerchants.find(merchant=>nameKey(merchant.name)===nameKey(name))?.retailerId;}
export async function collectPublisherFeed(merchant:{retailerId:string;name:string;url:string},read=request,now=Date.now()){
  const response=await read(merchant.url,{headers:{Accept:'application/rss+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.1'}});
  const parsed=parse(await response.text(),{feedUrl:merchant.url,observedAt:now,maxAgeMs:PUBLISHER_TTL});
  // A merchant feed can contain unrelated promotions; never relabel another merchant's item.
  const entries=parsed.entries.filter((entry:PublisherEntry)=>merchantId(entry.retailer)===merchant.retailerId).map((entry:PublisherEntry)=>({...entry,retailerId:merchant.retailerId})) as PublisherEntry[];
  if(entries.length>200)throw new Error('Publisher feed exceeds its expected size');
  const feed:PublisherFeed={retailerId:merchant.retailerId,retailer:merchant.name,feedUrl:merchant.url,observedAt:parsed.observedAt,entries,rejected:parsed.rejected.length+parsed.entries.length-entries.length};
  if(new TextEncoder().encode(JSON.stringify(feed)).length>1500000)throw new Error('Publisher report exceeds storage bounds');
  const deals=await Promise.all(entries.filter(entry=>entry.reportedPriceCents!==null).map(async entry=>normalize({
    id:`dealnews-${merchant.retailerId}-${await digest(entry.id)}`,source:`dealnews-${merchant.retailerId}`,retailer:merchant.name,retailerId:merchant.retailerId,
    title:entry.title,category:['mcdonalds','chipotle','tacobell','burgerking','wendys','pizzahut','dominos','panera','chickfila','starbucks','dunkin'].includes(merchant.retailerId)?'food':classify(entry.title,'other'),price:entry.reportedPriceCents!/100,originalPrice:null,
    image:entry.imageUrl||'',url:entry.url,condition:'unknown',availability:'unknown',firstSeen:parsed.observedAt,lastChecked:parsed.observedAt,
    availableAt:entry.publishedAt,endsAt:entry.validUntil,reference:'Publisher-reported offer',
    coupon:entry.couponCodes.length?`Reported code${entry.couponCodes.length>1?'s':''}: ${entry.couponCodes.join(', ')} · read eligibility below`:null,
    note:'Price reported by DealNews. Shipping, membership and coupon conditions are in the original report.',
    publisherOffer:{publisher:'DealNews',title:entry.title,url:entry.url,descriptionHtml:entry.descriptionHtml,publishedAt:entry.publishedAt,observedAt:entry.observedAt,expiresAt:entry.expiresAt},
  })));
  const pricedGuids=new Set(entries.filter(entry=>entry.reportedPriceCents!==null).map(entry=>entry.id));
  const withdrawalGuids=new Set<string>([
    ...entries.filter(entry=>entry.reportedPriceCents===null).map(entry=>entry.id),
    ...parsed.rejected.map((row:{guid:string})=>row.guid),
  ].filter(guid=>guid?.startsWith('https://www.dealnews.com/')&&!pricedGuids.has(guid)));
  const withdraw=await Promise.all([...withdrawalGuids].map(async guid=>`dealnews-${merchant.retailerId}-${await digest(guid)}`));
  return {deals,publisherFeed:feed,withdraw,snapshot:false as const,message:`${deals.length} priced reports · ${entries.length} total publisher offers. Feed checked; retailer price and stock not independently confirmed.`};
}
export function dealNewsProviders():Provider[]{return merchants.map(merchant=>({id:`dealnews-${merchant.retailerId}`,name:`${merchant.name} · DealNews`,configured:true,intervalMs:PUBLISHER_INTERVAL,ttlMs:PUBLISHER_TTL,run:()=>collectPublisherFeed(merchant)}));}
