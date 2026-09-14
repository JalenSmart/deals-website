import {load} from 'cheerio';
import {request} from './retailer-core';
import {calendarBounds,PROMOTION_TTL_MS,retailerPromotionUrl,kohlsPromotionDetailsUrl,type RetailerPromotion,type RetailerPromotionFeed} from './retailer-promotions';

export const KOHLS_PROMOTIONS={url:'https://www.kohls.com/sale-event/todays-deals.jsp',intervalMs:15*60*1000};
const clean=(text:string)=>text.replace(/\s+/g,' ').trim();
const plain=(text:string)=>clean(text).replace(/[’‘]/g,"'").replace(/®/g,'').toLowerCase();
const months=['january','february','march','april','may','june','july','august','september','october','november','december'];
type Audience='card'|'rewards'|'public';
type Card={code:string;percent:number;audience:Audience;end:{month:number;day:number}};
type Discovery={cards:Card[];detailsUrl:string};
function fail():never{throw new Error("Kohl's coupon page or linked terms changed; a complete source check is required");}
function hidden($:ReturnType<typeof load>,node:Parameters<ReturnType<typeof load>>[0]){
  return $(node).parents().addBack().toArray().some(parent=>$(parent).is('[hidden],[aria-hidden="true"]')||/display\s*:\s*none|visibility\s*:\s*hidden/i.test($(parent).attr('style')||''));
}
function htmlPage(html:string,max=4*1024*1024){
  if(typeof html!=='string'||!html||html.length>max)fail();
  const $=load(html);$('br').replaceWith(' ');return $;
}
export const kohlsPrintPassUrl=kohlsPromotionDetailsUrl;
function endLabel(text:string,required=true){
  const matches=[...text.matchAll(/\bEnds\s+([A-Za-z]+)\.?\s+(\d{1,2})\./gi)];
  if(!matches.length&&!required)return null;
  if(matches.length!==1)fail();
  const name=matches[0][1].toLowerCase(),month=months.findIndex(m=>m===name||(name.length>=3&&m.startsWith(name)))+1,day=Number(matches[0][2]);
  if(!month||day<1||day>31)fail();return {month,day};
}
function codeIn(text:string){const codes=[...text.matchAll(/\bCode:\s*([A-Z0-9_-]{2,40})\b/g)];if(codes.length!==1)fail();return codes[0][1];}
function percentIn(text:string){const values=[...text.matchAll(/\b(\d{1,2})\s*%\s*off\b/gi)];if(values.length!==1||Number(values[0][1])<1)fail();return Number(values[0][1]);}
function audienceIn(text:string):Audience{
  const value=plain(text);
  if(value==="kohl's card holders")return 'card';
  if(value==="kohl's rewards members")return 'rewards';
  if(value==='nonmembers')return 'public';
  return fail();
}
export function discoverKohlsPromotions(html:string):Discovery{
  const $=htmlPage(html),root=$('#kcoupStack');
  if(root.length!==1||$('head > title').length!==1||clean($('head > title').text())!=="Today's Deals"||$('link[rel="canonical"]').length!==1||$('link[rel="canonical"]').attr('href')!==KOHLS_PROMOTIONS.url)fail();
  const tiles=root.find('.kcoups-tile'),nodes=tiles.filter('.stackable__custapp-gpo');
  if(nodes.length!==3||hidden($,root)||tiles.toArray().some(n=>/\bcode\b/i.test($(n).text())&&!$(n).is('.stackable__custapp-gpo')))fail();
  const urls=root.find('.stackable__custapp-hero a[href]').toArray().map(n=>$(n).attr('href')!).filter(href=>href.includes('/ecom/PrintPass/'));
  if(urls.length!==1)fail();const detailsUrl=kohlsPrintPassUrl(urls[0]),seen=new Set<string>(),audiences=new Set<Audience>();
  const cards=nodes.toArray().map(node=>{
    const card=$(node),title=card.find('.stackable__title'),percentNode=card.find('.stackable__percent-off'),details=card.find('.stackable__details'),overlay=card.find('a.absolute-link');
    if([title,percentNode,details,overlay].some(part=>part.length!==1))fail();
    if(hidden($,card)||card.find('[hidden],[aria-hidden="true"][style],script,iframe,object').length)fail();
    const code=codeIn(clean(details.text())),percent=percentIn(clean(percentNode.text())),audience=audienceIn(title.text()),end=endLabel(clean(details.text()))!;
    const aria=overlay.attr('aria-label')||'',ariaEnd=endLabel(aria)!,prefix=plain(aria).split(/\.?\s*take an extra\b/)[0];
    const full=/^(kohl's card holders|kohl's rewards members|nonmembers) take an extra (\d{1,2})\s*% off (with a kohl's card )?ends [a-z]+\.? \d{1,2}\. code: ([a-z0-9_-]+) (not a kohl's card holder\? learn more|not a member\? join free today|details)$/.exec(plain(card.text()));
    const tail=audience==='card'?"not a kohl's card holder? learn more":audience==='rewards'?'not a member? join free today':'details';
    if(!full||audienceIn(full[1])!==audience||Number(full[2])!==percent||!!full[3]!== (audience==='card')||full[4]!==code.toLowerCase()||full[5]!==tail||! /^(?:kohl's card holders|kohl's rewards members|nonmembers)\.? take an extra \d{1,2}\s*% off(?: with a kohl's card)?\. ends [a-z]+\.? \d{1,2}\. code: [a-z0-9_-]+$/.test(plain(aria)))fail();
    if(codeIn(aria)!==code||percentIn(aria)!==percent||audienceIn(prefix)!==audience||JSON.stringify(end)!==JSON.stringify(ariaEnd)||seen.has(code)||audiences.has(audience))fail();
    if(audience==='card'&&!/with a kohl's card\./.test(plain(aria)))fail();
    seen.add(code);audiences.add(audience);return {code,percent,audience,end};
  });
  const footer=$('.exclusive-credit'),card=cards.find(row=>row.audience==='card')!;
  if(footer.length!==1||hidden($,footer)||!/^take an extra \d{1,2}\s*% off with a kohl's card\. ends [a-z]+\.? \d{1,2}\. details$/.test(plain(footer.text()))||percentIn(clean(footer.text()))!==card.percent||JSON.stringify(endLabel(clean(footer.text())))!==JSON.stringify(card.end))fail();
  const footerDetails=footer.find('a[href]').toArray().map(node=>$(node).attr('href')!).filter(url=>url.includes('/ecom/PrintPass/'));
  if(footerDetails.length!==1||footerDetails[0]!==detailsUrl.replace('GENERIC_CUSTOMERAPPRECIATION',card.code+'_GENPUB'))fail();
  return {cards,detailsUrl};
}
function parseDetails(discovery:Discovery,html:string,now:number):RetailerPromotionFeed{
  const $=htmlPage(html,1024*1024),articles=$('body > article.digi-creative'),disclosures=$('body > div.dw-disclosure'),seen=new Set<string>(),entries:RetailerPromotion[]=[];
  if(!Number.isSafeInteger(now)||now<=0||clean($('head > title').text())!=="Kohl's | Print Pass Details Windows"||articles.length!==discovery.cards.length||$('article').length!==articles.length||$('.dw-disclosure').length!==articles.length||disclosures.length!==articles.length)fail();
  const observedAt=new Date(now).toISOString();
  for(const node of articles.toArray()){
    const article=$(node),offer=article.children('section.dw-offer'),termsNode=article.next(),headline=offer.children('h3'),heading=offer.find('.dw-offer__percent-off > h2'),shop=offer.children('a.dw-cta__button');
    if(offer.length!==1||headline.length!==1||heading.length!==1||shop.length!==1||!termsNode.is('div.dw-disclosure')||termsNode.find('script,style,iframe,object').length)fail();
    for(let sibling=node.nextSibling;sibling&&sibling!==termsNode[0];sibling=sibling.nextSibling){if(sibling.type!=='comment'&&(sibling.type!=='text'||clean(sibling.data)))fail();}
    if(offer.find('h2,h3,p,div,a,span').add(termsNode.find('*')).toArray().some(child=>hidden($,child)))fail();
    const remainderArticle=article.clone();remainderArticle.children('section.dw-offer,section.dw-cta,a.--arrow-border').remove();
    if(clean(remainderArticle.text())||article.children().toArray().some(child=>!$(child).is('section.dw-offer,section.dw-cta,a.--arrow-border'))||offer.children().toArray().some(child=>!$(child).is('h3,div.dw-offer__percent-off,p,a.dw-cta__button,img'))||hidden($,article)||hidden($,termsNode)||offer.find('[hidden]').length||termsNode.find('[hidden]').length)fail();
    if(clean(shop.text())!=='Shop Now'||article.children('section.dw-cta').length!==1||clean(article.children('section.dw-cta').text())!=='Print'||!/^\d{1,2}\s*%\s*off$/i.test(clean(heading.text()))||clean(offer.children('.dw-offer__percent-off').text())!==clean(heading.text()))fail();
    const paragraphs=offer.children('p').toArray().map(p=>clean($(p).text())),code=codeIn(paragraphs.join(' ')),percent=percentIn(clean(heading.text())),card=discovery.cards.find(item=>item.code===code);
    if(!card||seen.has(code)||percent!==card.percent)fail();seen.add(code);
    const head=plain(headline.text()),scope=paragraphs.filter(p=>!/^(?:Code:|Ends |See details below\.$|PIN \d+$)/.test(p));
    if(scope.length!==1||paragraphs.filter(p=>p==='See details below.').length!==1||paragraphs.some(p=>!p))fail();
    if(paragraphs.some(p=>p!==scope[0]&&p!==`Code: ${code}`&&p!=='See details below.'&&!/^Ends [A-Za-z]+\.? \d{1,2}\.$/.test(p)&&!/^PIN \d+$/.test(p)))fail();
    const remainderOffer=offer.clone();remainderOffer.children().remove();if(clean(remainderOffer.text()))fail();
    if(card.audience==='card'?(head!=="thanks for being a kohl's card holder you get an extra"||plain(scope[0])!=="with your kohl's card."):
      card.audience==='rewards'?(head!=="kohl's rewards members take an extra"||plain(scope[0])!=='in store & online.'):
      (head!=='customer appreciation event take an extra'||plain(scope[0])!=='in store & online.'))fail();
    const medium=termsNode.children('p.dw-disclosure--medium-type'),fine=termsNode.children('p.dw-disclosure--fine-type');
    if(medium.length!==1||fine.length!==1||termsNode.children().length!==2)fail();
    const terms=[clean(medium.text()),clean(fine.text())];
    if(terms.some(text=>!text||text.length>10000)||clean(termsNode.text())!==terms.join(' '))fail();
    const eligibility=/^(\d{1,2})% coupon is valid with a kohl's card; (\d{1,2})% coupon is valid for kohl's rewards members; and (\d{1,2})% coupon is valid in store and online\./.exec(plain(terms[0]));
    if(!eligibility||discovery.cards.some(c=>c.percent!==Number(eligibility[c.audience==='card'?1:c.audience==='rewards'?2:3])))fail();
    const windows=[...terms[0].matchAll(/COUPON IS VALID ON QUALIFYING PURCHASES (\d{2})\/(\d{2})-(\d{2})\/(\d{2}), (\d{4})\./g)];
    if(windows.length!==1||!terms[0].includes('Must present coupon in store or enter code at Kohls.com.')||!terms[0].includes('Limit one per customer.')||!plain(terms[0]).includes("member must identify themselves in store or log into their kohls.com account linked to their kohl's rewards account.")||!terms[1].includes('COUPON EXCLUSIONS:')||!terms[1].includes('Coupon cannot be used in conjunction with other percent-off coupons')||!terms[1].includes("WILL BE APPLIED PRIOR TO PERCENT-OFF TOTAL PURCHASE COUPONS."))fail();
    const window=windows[0],validFromDate=`${window[5]}-${window[1]}-${window[2]}`,validThroughDate=`${window[5]}-${window[3]}-${window[4]}`,bounds=calendarBounds(validFromDate,validThroughDate),displayEnd=endLabel(paragraphs.join(' '),false);
    if(Number(window[3])!==card.end.month||Number(window[4])!==card.end.day||displayEnd&&JSON.stringify(displayEnd)!==JSON.stringify(card.end))fail();
    const remainder=terms.join(' ').replace(window[0],'');
    if(/\b\d{1,2}\/\d{1,2}\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}:\d{2}\b|\b(?:expires?|ends?|starts?|begins?|until|today|tomorrow|tonight|midnight|noon|weekends?|weekdays?|daily|[AP]\.?M\.?|[ECMP][DS]T|[ECMP]T|UTC|GMT|Eastern|Central|Mountain|Pacific|Mon(?:days?)?|Tue(?:sdays?)?|Wed(?:nesdays?)?|Thu(?:rsdays?)?|Fri(?:days?)?|Sat(?:urdays?)?|Sun(?:days?)?|Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b/i.test(remainder))fail();
    const shopUrl=retailerPromotionUrl(shop.attr('href')||'','www.kohls.com');if(shopUrl!=='https://www.kohls.com/')fail();
    if(now<bounds.start||now>=bounds.end)continue;
    const audience=card.audience==='card'?"with a Kohl's Card":card.audience==='rewards'?"for Kohl's Rewards members":'on qualifying purchases';
    entries.push({id:`kohls:${code}:${validFromDate}:${validThroughDate}`,retailerId:'kohls',retailer:"Kohl's",title:`Extra ${percent}% off ${audience}`,subtitle:card.audience==='card'?"Pay with your Kohl's Card. Coupon exclusions apply.":card.audience==='rewards'?"Rewards membership required; identify in store or sign in to your linked account online.":'In store and online. Enter the code online or present the coupon in store.',code,terms,sourceUrl:KOHLS_PROMOTIONS.url,detailsUrl:discovery.detailsUrl,shopUrl,observedAt,validUntil:Math.min(now+PROMOTION_TTL_MS,bounds.end),validFromDate,validThroughDate,datePrecision:'date-only',sourceTimezone:null,checkoutVerified:false,cartCalculationAllowed:false});
  }
  return {retailerId:'kohls',retailer:"Kohl's",observedAt,entries};
}
export function parseKohlsPromotions(listing:string,details:string,detailsUrl:string,now=Date.now()){
  const discovery=discoverKohlsPromotions(listing);if(discovery.detailsUrl!==kohlsPrintPassUrl(detailsUrl))fail();
  return parseDetails(discovery,details,now);
}
export async function collectKohlsPromotions(){
  const listing=await request(KOHLS_PROMOTIONS.url,{redirect:'manual'}),discovery=discoverKohlsPromotions(await listing.text());
  const details=await request(discovery.detailsUrl,{redirect:'manual'}),promotionFeed=parseDetails(discovery,await details.text(),Date.now());
  return {deals:[],promotionFeed,message:`${promotionFeed.entries.length} official coupons checked with linked terms; card and membership requirements apply to selected offers`};
}
