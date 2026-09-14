import {load} from 'cheerio';
import {request} from './retailer-core';
import {zonedPromotionEnd,PROMOTION_TTL_MS,type RetailerPromotion,type RetailerPromotionFeed} from './retailer-promotions';

export const OFFICEDEPOT_PROMOTIONS={url:'https://www.officedepot.com/l/global-coupon',intervalMs:15*60*1000};
const assignment='window.ODCONTENTPUBLISHPAGE_INITIAL_STATE';
const navigationLabels=new Set(['Supplies','Cleaning','Breakroom','Print & Copy']);
const elementKeys=new Set(['superGroup','endDate','wwwShowForAllSegments','enableScheduling','description','startDate','desktopOnly']);
const clean=(value:string)=>value.replace(/\s+/g,' ').trim();
const field=(value:unknown,...keys:string[]):unknown=>{
  for(const key of keys){if(!value||typeof value!=='object'||Array.isArray(value))return undefined;value=(value as Record<string,unknown>)[key];}
  return value;
};
function initialState(script:string):unknown{
  const prefix=/^\s*window\.ODCONTENTPUBLISHPAGE_INITIAL_STATE\s*=\s*/.exec(script);
  if(!prefix||script[prefix[0].length]!=='{')throw new Error('Office Depot coupon state changed');
  const start=prefix[0].length;let depth=0,quoted=false,escaped=false;
  for(let i=start;i<script.length&&i-start<=512*1024;i++){
    const char=script[i];
    if(quoted){if(escaped)escaped=false;else if(char==='\\')escaped=true;else if(char==='"')quoted=false;continue;}
    if(char==='"')quoted=true;
    else if(char==='{')depth++;
    else if(char==='}'&&--depth===0){
      if(!/^\s*;/.test(script.slice(i+1)))break;
      try{return JSON.parse(script.slice(start,i+1));}catch{break;}
    }
  }
  throw new Error('Office Depot coupon state is incomplete');
}
function description(html:string){
  const $=load(html,null,false);
  if($('script,style,iframe,object').length)throw new Error('Office Depot coupon markup changed');
  $('br').replaceWith(' ');
  return {text:clean($.root().text()),paragraphs:$.root().children('p').toArray().map(node=>clean($(node).text())),children:$.root().children().length};
}

export function parseOfficeDepotPromotions(html:string,now=Date.now(),response?:{status:number;contentType:string|null}):RetailerPromotionFeed{
  if(typeof html!=='string'||html.length>4*1024*1024)throw new Error('Office Depot coupon page exceeds its expected size');
  const $=load(html),canonical=$('link[rel="canonical"]'),titles=$('head > title'),main=$('main #OdContentPublishPage');
  const scripts=$('main script').toArray().filter(node=>$(node).text().trimStart().startsWith(assignment));
  if(canonical.length!==1||canonical.attr('href')!==OFFICEDEPOT_PROMOTIONS.url||titles.length!==1||clean(titles.text())!=='Global Coupon | Office Depot'||main.length!==1||scripts.length!==1){
    const rawMedia=response?.contentType?.split(';',1)[0].trim().toLowerCase();
    const media=!rawMedia?'missing':['text/html','application/xhtml+xml','application/json','text/plain'].includes(rawMedia)?rawMedia:'other';
    const status=Number.isInteger(response?.status)&&response!.status>=100&&response!.status<=599?response!.status:'unknown';
    // Never include upstream text, URLs or response headers in the public source status.
    throw new Error(`Office Depot did not return its complete coupon page [status=${status} media=${media} chars=${html.length} titles=${Math.min(titles.length,99)} titleMatch=${clean(titles.text())==='Global Coupon | Office Depot'} canonicals=${Math.min(canonical.length,99)} canonicalMatch=${canonical.length===1&&canonical.attr('href')===OFFICEDEPOT_PROMOTIONS.url} roots=${Math.min(main.length,99)} stateScripts=${Math.min(scripts.length,99)}]`);
  }
  const state=initialState($(scripts[0]).text()),attr=field(state,'pageAttr'),root=field(attr,'cqItems','root'),grid=field(root,':items','responsivegrid'),component=field(grid,':items','simplecardlist'),cards=field(component,'simpleCardListData');
  if(field(attr,'metaData','title')!=='Global Coupon | Office Depot'||field(attr,'cqPath')!=='/content/odp/us/en/www/global-coupon'||field(attr,'aemPath')!=='/global-coupon'||field(attr,'templateName')!=='www-template-page'||field(attr,'ssrModelFailed')!==false||field(attr,'isDefaultGuest')!==true||field(attr,'preLoginPage')!==false||field(root,':type')!=='wcm/foundation/components/responsivegrid'||field(grid,':type')!=='wcm/foundation/components/responsivegrid'||field(component,':type')!=='odp/components/simplecardlist'||field(component,'renderInCsrMode')!==false||!Array.isArray(cards)||!cards.length||cards.length>100)throw new Error('Office Depot coupon publication changed');
  const descriptions=main.find('.simplecard-style-div .description-aem').toArray();
  if(descriptions.length>100)throw new Error('Office Depot coupon collection is too large');
  if(descriptions.some(node=>{const text=clean($(node).text());return !!text&&!navigationLabels.has(text)&&!text.includes('Apply Coupon code in cart:');}))throw new Error('Office Depot supplied an unrecognized coupon card');
  const visible=descriptions.filter(node=>/Apply Coupon code in cart:/.test(clean($(node).text())));
  if(!visible.length||visible.length>50)throw new Error('Office Depot coupon collection needs a completeness check');
  const sourceDescriptions=cards.map(card=>{
    const html=field(card,'elements','description');
    if(typeof html!=='string'||html.length>50000)throw new Error('Office Depot coupon descriptions changed');
    return description(html).text;
  });
  const entries:RetailerPromotion[]=[],seen=new Set<string>(),observedAt=new Date(now).toISOString();
  for(const node of visible){
    const card=$(node),content=description(card.html()||'');
    const hidden=card.parentsUntil('main').addBack().toArray().some(parent=>$(parent).is('[hidden],[aria-hidden="true"]')||/(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test($(parent).attr('style')||''));
    const whole=card.closest('.simplecard-style-div');
    if(hidden||whole.find('.description-aem').length!==1||description(whole.html()||'').text!==content.text||content.children!==2||content.paragraphs.length!==2||content.text!==clean(content.paragraphs.join(' '))||sourceDescriptions.filter(text=>text===content.text).length!==1)throw new Error('Office Depot visible coupon does not match its publication');
    const selected=cards[sourceDescriptions.indexOf(content.text)],elements=field(selected,'elements');
    if(!elements||typeof elements!=='object'||Array.isArray(elements)||Object.keys(elements).some(key=>!elementKeys.has(key))||Object.keys(selected).some(key=>!['fragmentTitle','elements','variation'].includes(key)))throw new Error('Office Depot supplied additional coupon conditions that need review');
    const [headline,terms]=content.paragraphs;
    const summary=/^(.+?) Apply Coupon code in cart: ([A-Z0-9_-]{2,40}) Expires (\d{1,2})\/(\d{1,2})\/(\d{2})\. Discount shown in cart\.$/.exec(headline);
    const deadlines=[...terms.matchAll(/Coupon expires (\d{1,2})\/(\d{1,2})\/(\d{4}) 11:59 PM ET\./g)];
    const codes=[...terms.matchAll(/\bCoupon Code ([A-Z0-9_-]{2,40})\b/g)];
    if(!summary||summary[1].length>500||terms.length>10000||deadlines.length!==1||codes.length!==1||codes[0][1]!==summary[2]||seen.has(summary[2])||!/Valid at officedepot\.com\//.test(terms)||!/Enter the coupon code to cart online at checkout\./.test(terms))throw new Error('Office Depot coupon terms need a source-format review');
    seen.add(summary[2]);
    const date=deadlines[0],validThroughDate=`${date[3]}-${date[1].padStart(2,'0')}-${date[2].padStart(2,'0')}`;
    if(Number(summary[3])!==Number(date[1])||Number(summary[4])!==Number(date[2])||2000+Number(summary[5])!==Number(date[3]))throw new Error('Office Depot coupon dates disagree');
    const remainder=terms.replace(date[0],'');
    if(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}:\d{2}\b|\b(?:expires?|ends?|starts?|begins?|today|tomorrow|yesterday|tonight|weekends?|weekdays?|daily)\b|\b(?:January|February|March|April|May|June|July|August|September|October|November|December|Mondays?|Tuesdays?|Wednesdays?|Thursdays?|Fridays?|Saturdays?|Sundays?)\b|\bvalid\s+(?!(?:at|in)\b)/i.test(remainder))throw new Error('Office Depot coupon contains another timing condition');
    const end=zonedPromotionEnd(validThroughDate,'America/New_York');
    if(now>=end)continue;
    entries.push({id:`officedepot:${summary[2]}:${validThroughDate}`,retailerId:'officedepot',retailer:'Office Depot',title:summary[1],subtitle:'Enter the code in cart. Product and order restrictions apply.',code:summary[2],terms:[terms],sourceUrl:OFFICEDEPOT_PROMOTIONS.url,detailsUrl:OFFICEDEPOT_PROMOTIONS.url,shopUrl:OFFICEDEPOT_PROMOTIONS.url,observedAt,validUntil:Math.min(now+PROMOTION_TTL_MS,end),validFromDate:null,validThroughDate,datePrecision:'minute',sourceTimezone:'America/New_York',expiresAt:new Date(end).toISOString(),checkoutVerified:false,cartCalculationAllowed:false});
  }
  return {retailerId:'officedepot',retailer:'Office Depot',observedAt,entries};
}

export async function collectOfficeDepotPromotions(){
  const response=await request(OFFICEDEPOT_PROMOTIONS.url,{redirect:'manual'});
  const promotionFeed=parseOfficeDepotPromotions(await response.text(),Date.now(),{status:response.status,contentType:response.headers.get('content-type')});
  return {deals:[],promotionFeed,message:`${promotionFeed.entries.length} official coupon offers observed; confirm eligible products and exclusions at the store`};
}
