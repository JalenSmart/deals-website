import {load} from 'cheerio';
import {request} from './retailer-core';
import {offsetPromotionTime,PROMOTION_TTL_MS,retailerPromotionUrl,type RetailerPromotion,type RetailerPromotionFeed} from './retailer-promotions';
import {parseJCPenneyInStore} from './jcpenney-instore';

export const JCPENNEY_PROMOTIONS={url:'https://www.jcpenney.com/m/jcpenney-coupons',intervalMs:15*60*1000};
const clean=(value:string)=>value.replace(/\s+/g,' ').trim();
const record=(value:unknown):value is Record<string,any>=>!!value&&typeof value==='object'&&!Array.isArray(value);
type JCPenneyResponseMeta={status:number;contentType:string|null};
function recognitionDiagnostics(html:string,$:ReturnType<typeof load>,response?:JCPenneyResponseMeta){
  const count=(value:number)=>Math.min(value,99);
  const rawMedia=response?.contentType?.split(';',1)[0].trim().toLowerCase();
  const media=!rawMedia?'missing':['text/html','application/xhtml+xml','application/json','text/plain'].includes(rawMedia)?rawMedia:'other';
  const status=Number.isInteger(response?.status)&&response!.status>=100&&response!.status<=599?response!.status:'unknown';
  const canonical=$('link[rel="canonical"]'),titles=$('title');
  const stateScripts=$('script').toArray().filter(node=>/window\.__PRELOADED_STATE__\s*=/.test($(node).html()||'')).length;
  // Only fixed labels, booleans and bounded counts are safe to publish in source status.
  return `status=${status} media=${media} chars=${Math.min(html.length,8*1024*1024)} titles=${count(titles.length)} titleMatch=${clean(titles.text())==='JCPenney Coupons & Promo Codes'} canonicals=${count(canonical.length)} canonicalMatch=${canonical.length===1&&canonical.attr('href')===JCPENNEY_PROMOTIONS.url} stateScripts=${count(stateScripts)}`;
}
function objectLiteral(source:string,start:number){
  if(source[start]!=='{')throw new Error('JCPenney state format changed');
  let depth=0,quoted=false,escaped=false;
  for(let i=start;i<source.length;i++){
    const char=source[i];
    if(quoted){if(escaped)escaped=false;else if(char==='\\')escaped=true;else if(char==='"')quoted=false;continue;}
    if(char==='"')quoted=true;
    else if(char==='{'){if(++depth>100)throw new Error('JCPenney state nesting exceeded');}
    else if(char==='}'&&--depth===0)return source.slice(start,i+1);
  }
  throw new Error('JCPenney returned incomplete state');
}
function publicationTime(value:unknown){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/.test(value))throw new Error('JCPenney publication dates changed');
  offsetPromotionTime(value.replace(/\.\d{3}/,''));return Date.parse(value);
}
export function parseJCPenneyPromotions(html:string,now=Date.now(),response?:JCPenneyResponseMeta):RetailerPromotionFeed{
  const $=load(html),canonical=$('link[rel="canonical"]');
  if(canonical.length!==1||canonical.attr('href')!==JCPENNEY_PROMOTIONS.url||clean($('title').text())!=='JCPenney Coupons & Promo Codes')throw new Error(`JCPenney did not return the recognized coupon page [${recognitionDiagnostics(html,$,response)}]`);
  const scripts=$('script').toArray().map(node=>$(node).html()||'').filter(text=>/window\.__PRELOADED_STATE__\s*=/.test(text));
  if(scripts.length!==1)throw new Error('JCPenney coupon state is missing or ambiguous');
  const script=scripts[0],assignments=[...script.matchAll(/window\.__PRELOADED_STATE__\s*=\s*/g)];
  if(assignments.length!==1)throw new Error('JCPenney state assignment changed');
  const state=objectLiteral(script,assignments[0].index!+assignments[0][0].length),markers=[...state.matchAll(/"irisData"\s*:\s*/g)];
  if(markers.length!==1)throw new Error('JCPenney coupon layout is ambiguous');
  // Only the JSON layout object is decoded; the surrounding JavaScript is never executed.
  const iris:unknown=JSON.parse(objectLiteral(state,markers[0].index!+markers[0][0].length));
  if(!record(iris)||iris.active!==true||!Array.isArray(iris.content?.rows))throw new Error('JCPenney coupon layout is incomplete');
  const layoutStart=publicationTime(iris.publishingStartDate),layoutEnd=publicationTime(iris.publishingEndDate);
  if(layoutEnd<=layoutStart||now<layoutStart||now>=layoutEnd)throw new Error('JCPenney coupon layout is outside its publication window');
  const components=iris.content.rows.flatMap((row:any)=>Array.isArray(row?.columns)?row.columns.flatMap((column:any)=>Array.isArray(column?.components)?column.components:[]):[]);
  const collections=components.filter((component:any)=>component?.componentType==='couponlist'&&component.content?.redeemingChannel==='online');
  if(collections.length!==1||collections[0].active!==true||!Array.isArray(collections[0].content.items)||collections[0].content.items.length>50)throw new Error('JCPenney online coupon collection changed');
  const sections=$('[id^="comp_couponlist_"]').toArray().filter(node=>clean($(node).find('[automationid="at-coupon-channel-name"]').text())==='Online');
  if(sections.length!==1)throw new Error('JCPenney online coupon display changed');
  const cards=$(sections[0]).find('li[data-automation-id^="list-item-"]'),items=collections[0].content.items;
  // An empty collection has no observed completeness signal. Keep prior data only until its TTL.
  if(!items.length||cards.length!==items.length)throw new Error('JCPenney online coupons need a completeness check');
  const entries:RetailerPromotion[]=[],seen=new Set<string>(),observedAt=new Date(now).toISOString();
  for(let index=0;index<items.length;index++){
    const item=items[index],content=item?.content,card=cards.eq(index);
    if(item?.contentType!=='couponTile'||typeof item.id!=='string'||!item.id||item.id.length>100||item.index!==index||typeof item.active!=='boolean'||!record(content)||content.redeemingChannel!=='online'||!['NORESTRICTION','TENDERRESTRICTED'].includes(content.tenderType))throw new Error('JCPenney coupon tile changed');
    const code=content.promoCode;
    if(typeof code!=='string'||!/^[A-Z0-9_-]{2,40}$/.test(code)||seen.has(code)||card.attr('data-automation-id')!==`list-item-${index}`||card.find('[data-automation-id="at-coupon-code"]').length!==1||clean(card.find('[data-automation-id="at-coupon-code"]').text())!==code)throw new Error('JCPenney coupon code does not match the displayed offer');
    seen.add(code);
    if(!Array.isArray(content.offers)||!content.offers.length||content.offers.length>5||content.offers.some((offer:any)=>typeof offer?.headLine!=='string'||typeof offer?.bodyCopy!=='string'||offer.conjunction!==undefined&&typeof offer.conjunction!=='string'))throw new Error('JCPenney coupon headline changed');
    const titles=card.find('[data-automation-id="at-coupon-name"]').toArray().map(node=>clean($(node).text())),descriptions=card.find('[data-automation-id="at-coupon-description"]').toArray().map(node=>clean($(node).text()));
    if(titles.length!==content.offers.length||descriptions.length!==content.offers.length||content.offers.some((offer:any,i:number)=>titles[i]!==clean(`${offer.conjunction||''} ${offer.headLine}`)||descriptions[i]!==clean(offer.bodyCopy)))throw new Error('JCPenney coupon headline does not match the page');
    const title=content.offers.map((offer:any)=>clean(`${offer.conjunction||''} ${offer.headLine} ${offer.bodyCopy}`)).join(' ');
    if(title.length>500||typeof content.disclaimer!=='string'||!content.disclaimer.trim()||content.disclaimer.length>10000||/<\/?[a-z]/i.test(content.disclaimer))throw new Error('JCPenney coupon terms changed');
    const instructions=[...content.disclaimer.matchAll(/Enter online code ([A-Z0-9_-]{2,40}) when prompted at checkout/g)];
    if(instructions.length!==1||instructions[0][1]!==code)throw new Error('JCPenney coupon terms do not confirm the code');
    const start=offsetPromotionTime(content.offerStartDate),end=offsetPromotionTime(content.offerEndDate);
    const publishedStart=publicationTime(item.publishingStartDate),publishedEnd=publicationTime(item.publishingEndDate);
    if(end.at<=start.at||publishedEnd<=publishedStart)throw new Error('JCPenney coupon dates conflict');
    const ranges=[...content.disclaimer.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{2})\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{2})\b/g)];
    const date=(month:string,day:string,year:string)=>`20${year}-${month.padStart(2,'0')}-${day.padStart(2,'0')}`;
    if(!ranges.length||ranges.some(match=>date(match[1],match[2],match[3])!==start.date||date(match[4],match[5],match[6])!==end.date))throw new Error('JCPenney coupon text and timestamp dates differ');
    if(typeof content.linkUrl!=='string')throw new Error('JCPenney coupon shop link missing');
    const shopUrl=retailerPromotionUrl(new URL(content.linkUrl,JCPENNEY_PROMOTIONS.url).href,'www.jcpenney.com');
    if(!card.find('a[href]').toArray().some(node=>{try{return new URL($(node).attr('href')!,JCPENNEY_PROMOTIONS.url).href===shopUrl;}catch{return false;}}))throw new Error('JCPenney coupon shop link does not match the page');
    if(!item.active||now<Math.max(start.at,publishedStart)||now>=Math.min(end.at,publishedEnd))continue;
    entries.push({id:`jcpenney:${item.id}:${code}`,retailerId:'jcpenney',retailer:'JCPenney',title,subtitle:'Online code. Eligible products and payment requirements are listed in the terms.',code,terms:content.disclaimer.split(/\n\s*\n/).map(clean).filter(Boolean),sourceUrl:JCPENNEY_PROMOTIONS.url,shopUrl,detailsUrl:JCPENNEY_PROMOTIONS.url,observedAt,validUntil:Math.min(now+PROMOTION_TTL_MS,end.at,publishedEnd,layoutEnd),validFromDate:start.date,validThroughDate:end.date,datePrecision:'second',sourceTimezone:end.timezone,startsAt:content.offerStartDate,expiresAt:content.offerEndDate,checkoutVerified:false,cartCalculationAllowed:false});
  }
  return {retailerId:'jcpenney',retailer:'JCPenney',observedAt,entries:[...entries,...parseJCPenneyInStore($,components,{now,layoutStart,layoutEnd,publicationTime})]};
}
export async function collectJCPenneyPromotions(){
  const response=await request(JCPENNEY_PROMOTIONS.url,{redirect:'manual'});
  const promotionFeed=parseJCPenneyPromotions(await response.text(),Date.now(),{status:response.status,contentType:response.headers.get('content-type')});
  return {deals:[],promotionFeed,message:`${promotionFeed.entries.length} official online and in-store offers observed; product, payment and redemption restrictions apply`};
}
