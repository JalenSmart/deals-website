import {load} from 'cheerio';
import {request} from './retailer-core';
import {calendarBounds,PROMOTION_TTL_MS,retailerPromotionUrl,type RetailerPromotionFeed} from './retailer-promotions';
export const SKECHERS_PROMOTIONS={url:'https://www.skechers.com/',intervalMs:15*60*1000};
export function parseSkechersPromotions(html:string,now=Date.now()):RetailerPromotionFeed{
  const $=load(html),banner=$('#campaign-skinny-banner'),details=$('#promoDetailsModal .modal-body > [class^="contentasset--details-modal-"]');
  if($('.page[data-action="Sites-USSkechers-Site"]').length!==1||$('header.c-header-global').length!==1||$('#maincontent').length!==1||$('#footercontent').length!==1||$('link[rel="canonical"]').length!==1||$('link[rel="canonical"]').attr('href')!==SKECHERS_PROMOTIONS.url)throw new Error('Skechers did not return a complete recognized homepage');
  if(!banner.length&&!details.length)return {retailerId:'skechers',retailer:'Skechers',observedAt:new Date(now).toISOString(),entries:[]};
  if(banner.length!==1||details.length!==1)throw new Error('Skechers campaign details were not available in this response');
  const clean=(text:string)=>text.replace(/\s+/g,' ').trim();
  const title=clean(details.find('h3').text()),subtitle=clean(details.find('h4').text());
  const termsBody=details.clone();termsBody.find('h3,h4,a,script,style').remove();
  const text=clean(termsBody.text()),terms=[text];
  const codes=[...text.matchAll(/\bUse code:\s*([A-Z0-9_-]{2,40})\b/g)].map(match=>match[1]);
  const bannerCodes=[...clean(banner.text()).matchAll(/\bUse Code\s+([A-Z0-9_-]{2,40})\b/g)].map(match=>match[1]);
  const windows=[...text.matchAll(/Offer valid (\d{1,2})\/(\d{1,2})\/(\d{2}) - (\d{1,2})\/(\d{1,2})\/(\d{2}) on select styles/g)];
  if(!title||title.length>500||!subtitle||subtitle.length>500||!text||text.length>10000||codes.length!==1||bannerCodes.length!==1||codes[0]!==bannerCodes[0]||windows.length!==1||[...text.matchAll(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g)].length!==2||/\b(?:expires?|ends?|starts?|begins?|until|midnight|noon|[AP]\.?M\.?|[ECMP][DS]T|[ECMP]T|UTC|GMT|Eastern|Central|Mountain|Pacific)\b|\b\d{1,2}:\d{2}\b/i.test(text)||!/Valid in the U\.S\. only\./.test(text)||!/on select styles/.test(text))throw new Error('Skechers campaign terms need a source-format review');
  const window=windows[0],date=(m:string,d:string,y:string)=>`20${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
  const validFromDate=date(window[1],window[2],window[3]),validThroughDate=date(window[4],window[5],window[6]),bounds=calendarBounds(validFromDate,validThroughDate);
  const detailsLinks=banner.find('#campaign-banner-cta'),shopLinks=details.find('a[href]');
  if(detailsLinks.length!==1||shopLinks.length!==1)throw new Error('Skechers campaign links changed');
  const detailsUrl=retailerPromotionUrl(detailsLinks.attr('href')||''),shopUrl=retailerPromotionUrl(shopLinks.attr('href')||'');
  const observedAt=new Date(now).toISOString();
  return {retailerId:'skechers',retailer:'Skechers',observedAt,entries:now<bounds.start||now>=bounds.end?[]:[{
    id:`skechers:${codes[0]}:${validFromDate}:${validThroughDate}`,retailerId:'skechers',retailer:'Skechers',title,subtitle,code:codes[0],terms,
    sourceUrl:SKECHERS_PROMOTIONS.url,shopUrl,detailsUrl,observedAt,validUntil:Math.min(now+PROMOTION_TTL_MS,bounds.end),validFromDate,validThroughDate,
    datePrecision:'date-only',sourceTimezone:null,checkoutVerified:false,cartCalculationAllowed:false
  }]};
}
export async function collectSkechersPromotions(){
  const response=await request(SKECHERS_PROMOTIONS.url,{redirect:'manual'});
  const promotionFeed=parseSkechersPromotions(await response.text());
  return {deals:[],promotionFeed,message:`${promotionFeed.entries.length} official store campaign${promotionFeed.entries.length===1?'':'s'} observed; select-product terms require confirmation at checkout`};
}
