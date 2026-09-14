import {load} from 'cheerio';
import {request} from './retailer-core';
import {zonedPromotionTime,PROMOTION_TTL_MS,type RetailerPromotion,type RetailerPromotionFeed} from './retailer-promotions';

export const CVS_PHOTO_PROMOTIONS={url:'https://www.cvs.com/photo/cvs-photo-coupons',intervalMs:15*60*1000};
const clean=(value:string)=>value.replace(/\s+/g,' ').trim();
const timing=/Offer starts (?:on )?(\d{1,2}\/\d{1,2}\/\d{2}) at 12:01 AM ET and ends (?:on )?(\d{1,2}\/\d{1,2}\/\d{2}) at 11:59 PM ET\./g;
function calendarDate(value:string){const [month,day,year]=value.split('/');return `${2000+Number(year)}-${month.padStart(2,'0')}-${day.padStart(2,'0')}`;}
function signature(title:string){
  const text=title.toLowerCase(),money=[...text.matchAll(/\$(\d+(?:\.\d{1,2})?)/g)].map(m=>Number(m[1])),percent=[...text.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map(m=>Number(m[1]));
  const buy=/buy\s+(\d+),?\s+get\s+(\d+)\s+free/.exec(text);
  const benefit=money.length===1&&!percent.length&&!buy?`price:${money[0]}`:percent.length===1&&!money.length&&!buy?`percent:${percent[0]}`:buy&&!money.length&&!percent.length?`buy:${buy[1]}:${buy[2]}`:null;
  const sizes=[...text.matchAll(/\b\d+\s*x\s*\d+\b|\b\d+\s*oz\b/g)].map(m=>m[0].replace(/\s/g,''));
  const products=[['posters',/\bposters?\b/],['canvas',/\bcanvas\b/],['mugs',/\bmugs?\b/],['books',/\bbooks?\b/],['cards',/\bcards?\b/],['gifts',/\bgifts?\b/],['prints',/\b(?:prints?|enlargements?|wallet)\b/]] as const;
  const qualifiers=['repositionable','same day','framed','mini'].filter(word=>text.includes(word));
  const remainder=text.replace(/\$\d+(?:\.\d{1,2})?|\d+(?:\.\d+)?\s*%|buy\s+\d+,?\s+get\s+\d+\s+free|\b\d+\s*x\s*\d+\b|\b\d+\s*oz\b/g,'').replace(/\b(?:get|off|only|each|and|photo|posters?|canvas|mugs?|books?|cards?|gifts?|prints?|enlargements?|wallet|repositionable|same|day|framed|mini)\b/g,'').replace(/[\s,.*&-]/g,'');
  return {benefit:remainder?null:benefit,sizes,qualifiers,products:products.filter(([,pattern])=>pattern.test(text)).map(([name])=>name)};
}

export function parseCvsPhotoPromotions(html:string,now=Date.now()):RetailerPromotionFeed{
  if(typeof html!=='string'||html.length>4*1024*1024)throw new Error('CVS Photo coupon page exceeds its expected size');
  const $=load(html),canonical=$('link[rel="canonical"]'),root=$('main > .custom-content-wrapper');
  const cards=root.children('section[data-testid="deals-banner-group"]'),termsRoot=root.children('div[data-testid="contentful-rich-text-wrapper"]');
  if(canonical.length!==1||canonical.attr('href')!==CVS_PHOTO_PROMOTIONS.url||$('title').length!==1||clean($('title').text())!=='CVS Photo - Deals, Steals & Discounts'||$('main').length!==1||root.length!==1||root.children('h1').length!==1||clean(root.children('h1').text())!=='Deals, Steals & Discounts'||cards.length!==1||termsRoot.length!==1)throw new Error('CVS Photo did not return its complete coupon page');
  const hidden=(node:ReturnType<typeof $>)=>node.add(node.parents()).toArray().some(el=>$(el).is('[hidden],[aria-hidden="true"]')||/display\s*:\s*none|visibility\s*:\s*hidden/i.test($(el).attr('style')||''));
  if(hidden(root)||hidden(termsRoot)||hidden(cards))throw new Error('CVS Photo coupon content is not visible');
  const paragraphs=termsRoot.children('p'),banners=cards.find('[data-testid="deals-banner-card"]');
  if(!paragraphs.length||paragraphs.length>50||termsRoot.children().length!==paragraphs.length||banners.length>100)throw new Error('CVS Photo coupon publication changed');
  const headlines=new Map<string,string[]>(),conflicts=new Set<string>();
  for(const node of banners.toArray()){
    const card=$(node);if(hidden(card))continue;
    const heading=card.find('.ps-tile-heading > h3'),body=card.find('.ps-tile-body p'),label=clean(body.text()),code=/^(?:Use )?[Cc]ode: ([A-Z0-9_-]{2,40})$/.exec(label)?.[1];
    if(!code)throw new Error('CVS Photo supplied an unrecognized coupon card');
    if(heading.length!==1||body.length!==1||hidden(heading)||hidden(body)||heading.find('script,style,iframe,object').length||body.find('script,style,iframe,object').length){conflicts.add(code);continue;}
    headlines.set(code,[...(headlines.get(code)||[]),clean(heading.text())]);
  }
  const candidates=new Map<string,RetailerPromotion>(),evidence=new Map<string,string>(),observedAt=new Date(now).toISOString();
  for(const node of paragraphs.toArray()){
    const paragraph=$(node);if(hidden(paragraph))continue;
    const text=clean(paragraph.text()),codes=[...text.matchAll(/\benter promo code ([A-Z0-9_-]{2,40})\b/g)],windows=[...text.matchAll(timing)];
    if(!text)continue;
    if(!codes.length)throw new Error('CVS Photo supplied unrecognized coupon terms');
    const code=codes[0][1],prior=evidence.get(code);
    if(prior!==undefined&&prior!==text)conflicts.add(code);else evidence.set(code,text);
    if(codes.length!==1||windows.length!==1||text.length>10000||paragraph.find('script,style,iframe,object').length||paragraph.find('*').toArray().some(el=>hidden($(el)))){for(const item of codes)conflicts.add(item[1]);continue;}
    const title=text.split(':',1)[0],summary=signature(title),window=windows[0];
    if(!title||title.length>500||!text.startsWith(title+': Add any ')||!summary.benefit||!summary.products.length||!text.includes('Offer valid online and in the mobile app.')||!text.includes('Only one discount may be applied to each item.')||!text.includes('Promo code must be entered at time of checkout to apply discount.')){conflicts.add(code);continue;}
    const redemption=text.slice(title.length+2,text.indexOf('Offer valid online and in the mobile app.')),scope=signature(redemption);
    const amounts=[...redemption.matchAll(/\$(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d+)?)\s*%/g)].map(match=>match[1]?`price:${Number(match[1])}`:`percent:${Number(match[2])}`);
    const buy=summary.benefit.startsWith('buy:')?summary.benefit.split(':').slice(1).map(Number):null;
    const buyMatches=buy&&new RegExp(`^Add any ${buy[0]+buy[1]} `).test(redemption)&&new RegExp(`to receive ${buy[1]} of the items of equal or lesser value free\\.`).test(redemption);
    if(scope.sizes.some(size=>!summary.sizes.includes(size))||scope.products.some(product=>!summary.products.includes(product)&&!(product==='prints'&&summary.products.some(name=>name==='canvas'||name==='posters')))||(buy?amounts.length>0||!buyMatches:!amounts.length||amounts.some(amount=>amount!==summary.benefit))){conflicts.add(code);continue;}
    const remainder=text.replace(window[0],'').replace('Same day pickup applies to select photo products and orders received by 7 PM local time.','');
    if(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}:\d{2}\b|\b(?:expires?|ends?|starts?|begins?|valid (?:from|until|through))\b/i.test(remainder)){conflicts.add(code);continue;}
    if((headlines.get(code)||[]).some(headline=>{const other=signature(headline);return other.benefit!==summary.benefit||other.sizes.some(size=>!summary.sizes.includes(size))||other.qualifiers.some(word=>!summary.qualifiers.includes(word))||!other.products.length||other.products.some(product=>!summary.products.includes(product));})){conflicts.add(code);continue;}
    try{
      const from=calendarDate(window[1]),through=calendarDate(window[2]),start=zonedPromotionTime(from,0,1,'America/New_York'),end=zonedPromotionTime(through,23,59,'America/New_York');
      if(end<=start||now<start||now>=end)continue;
      candidates.set(code,{id:`cvs:photo:${code}:${from}:${through}`,retailerId:'cvs',retailer:'CVS Photo',code,title,subtitle:'Photo products only. Enter the code at online or mobile-app checkout.',terms:[text],sourceUrl:CVS_PHOTO_PROMOTIONS.url,shopUrl:CVS_PHOTO_PROMOTIONS.url,detailsUrl:CVS_PHOTO_PROMOTIONS.url,observedAt,validUntil:Math.min(now+PROMOTION_TTL_MS,end),validFromDate:from,validThroughDate:through,datePrecision:'minute',sourceTimezone:'America/New_York',startsAt:new Date(start).toISOString(),expiresAt:new Date(end).toISOString(),checkoutVerified:false,cartCalculationAllowed:false});
    }catch{conflicts.add(code);}
  }
  return {retailerId:'cvs',retailer:'CVS Photo',observedAt,entries:[...candidates].filter(([code])=>!conflicts.has(code)).map(([,row])=>row)};
}

export async function collectCvsPhotoPromotions(){
  const response=await request(CVS_PHOTO_PROMOTIONS.url,{redirect:'manual'}),promotionFeed=parseCvsPhotoPromotions(await response.text());
  return {deals:[],promotionFeed,message:`${promotionFeed.entries.length} official photo coupons checked · photo products only; one discount per item`};
}
