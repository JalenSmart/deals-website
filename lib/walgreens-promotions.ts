import {load} from 'cheerio';
import {request} from './retailer-core';
import {centralPromotionEnd,PROMOTION_TTL_MS,type RetailerPromotion,type RetailerPromotionFeed} from './retailer-promotions';
import {walgreensReward} from './walgreens-rewards';

export const WALGREENS_PROMOTIONS={url:'https://www.walgreens.com/promotion/offer-details',intervalMs:15*60*1000};
const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
const clean=(value:string)=>value.replace(/\s+/g,' ').trim();

export function parseWalgreensPromotions(html:string,now=Date.now()):RetailerPromotionFeed{
  const $=load(html),canonical=$('link[rel="canonical"]');
  if(canonical.length!==1||new URL(canonical.attr('href')||'',WALGREENS_PROMOTIONS.url).href!==WALGREENS_PROMOTIONS.url||clean($('title').text())!=='Promotion Terms | Walgreens'||$('main#page-content').length!==1||$('#wag-footer-disclaimer-new').length!==1)throw new Error('Walgreens did not return a complete recognized promotions page');
  const entries:RetailerPromotion[]=[],rewards=new Map<string,RetailerPromotion>(),rewardEvidence=new Map<string,string>(),conflicts=new Set<string>(),seen=new Set<string>(),observedAt=new Date(now).toISOString();
  for(const id of ['offer-details-short-term','offer-details-long-term']){
    const container=$('#'+id),body=container.children('span');
    if(container.length!==1||body.length!==1||!body.children('h3').length)throw new Error('Walgreens promotion sections changed');
    for(const heading of body.children('h3').toArray()){
      const title=clean($(heading).text()),codes=[...title.matchAll(/\b[Cc]ode\s+([A-Z0-9_-]{2,40})\b/g)].map(match=>match[1]);
      if(!codes.length){
        if(id!=='offer-details-short-term')continue;
        const siblings=$(heading).nextUntil('h3'),nodes=$(heading).add($(heading).find('*')).add(siblings).add($(heading).parents()).add(siblings.find('*'));
        if(nodes.toArray().some(node=>$(node).is('[hidden],[aria-hidden="true"],script,style,iframe,object')||/display\s*:\s*none|visibility\s*:\s*hidden/i.test($(node).attr('style')||'')))continue;
        const terms:string[]=[];let complete=true;
        siblings.each((_,node)=>{const text=clean($(node).text());if(!text)return;if(node.type!=='tag'||node.name!=='p')complete=false;else terms.push(text);});
        const identity=title.normalize('NFKC').toLowerCase(),evidence=JSON.stringify({terms,complete}),prior=rewardEvidence.get(identity);
        if(prior!==undefined&&prior!==evidence)conflicts.add(identity);else rewardEvidence.set(identity,evidence);
        const row=complete?walgreensReward(title,terms,now):null;
        if(row)rewards.set(identity,row);
        continue;
      }
      if(codes.length!==1||seen.has(codes[0]))throw new Error('Walgreens promotion codes were ambiguous');
      seen.add(codes[0]);
      const siblings=$(heading).nextUntil('h3'),terms:string[]=[];
      siblings.each((_,node)=>{const text=clean($(node).text());if(!text)return;if(node.type!=='tag'||node.name!=='p'||$(node).find('script,style').length)throw new Error('Walgreens promotion terms changed');terms.push(text);});
      const text=terms.join(' '),mentioned=[...text.matchAll(/\b[Cc]ode\s+([A-Z0-9_-]{2,40})\b/g)].map(match=>match[1]);
      const deadlines=[...text.matchAll(/Orders? must be placed by 11:59 p\.?m\.? Central Time on ([A-Za-z]+) (\d{1,2})(?:st|nd|rd|th)?, (\d{4}),? to qualify\./gi)];
      if(!title||title.length>500||!terms.length||terms.length>20||terms.some(term=>term.length>10000)||mentioned.some(code=>code!==codes[0])||deadlines.length!==1||!/Walgreens\.com/.test(text)||!/Walgreens[’']? server clock/.test(text))throw new Error('Walgreens coupon terms need a source-format review');
      const remainder=text.replace(deadlines[0][0],'');
      if(/\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b|\b\d{1,2}:\d{2}\b|\b(?:expires?|ends?|starts?|begins?)\b|\bvalid\s+(?:from|between|until|through)\b/i.test(remainder))throw new Error('Walgreens coupon contains another timing condition');
      const deadline=deadlines[0],month=months.findIndex(value=>value.toLowerCase()===deadline[1].toLowerCase())+1;
      const validThroughDate=`${deadline[3]}-${String(month).padStart(2,'0')}-${deadline[2].padStart(2,'0')}`,end=centralPromotionEnd(validThroughDate);
      if(now>=end)continue;
      entries.push({id:`walgreens:${codes[0]}:${validThroughDate}`,retailerId:'walgreens',retailer:'Walgreens',title,subtitle:'Online offer. Product, order and account restrictions apply.',code:codes[0],terms,sourceUrl:WALGREENS_PROMOTIONS.url,shopUrl:WALGREENS_PROMOTIONS.url,detailsUrl:WALGREENS_PROMOTIONS.url+'#'+id,observedAt,validUntil:Math.min(now+PROMOTION_TTL_MS,end),validFromDate:null,validThroughDate,datePrecision:'minute',sourceTimezone:'America/Chicago',expiresAt:new Date(end).toISOString(),checkoutVerified:false,cartCalculationAllowed:false});
    }
  }
  return {retailerId:'walgreens',retailer:'Walgreens',observedAt,entries:[...entries,...[...rewards].filter(([identity])=>!conflicts.has(identity)).map(([,row])=>row)]};
}

export async function collectWalgreensPromotions(){
  const response=await request(WALGREENS_PROMOTIONS.url,{redirect:'manual'});
  const promotionFeed=parseWalgreensPromotions(await response.text());
  return {deals:[],promotionFeed,message:`${promotionFeed.entries.length} official coupon and reward offers observed; account, product and order restrictions require confirmation`};
}
