import {load} from 'cheerio';
import {request} from './retailer-core';
import {calendarBounds,PROMOTION_TTL_MS,retailerPromotionUrl,type RetailerPromotion,type RetailerPromotionFeed} from './retailer-promotions';

export const STAPLES_PROMOTIONS={url:'https://www.staples.com/sbd/cre/coupons',intervalMs:15*60*1000};
const clean=(value:string)=>value.replace(/\s+/g,' ').trim();
const text=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0&&value.length<=500&&!/<\/?[a-z]/i.test(value);
const collectionKeys=new Set(['componentName','totalCoupons','totalInstoreCoupons','totalOnlineCoupons','cardCTACompound','filterCTACompound','id','sequence','couponCards']);
const cardKeys=new Set(['category','channel','componentName','couponCode','couponImage','destinationUrl','endDate','headliner','subHeadliner']);

export function parseStaplesPromotions(html:string,now=Date.now()):RetailerPromotionFeed{
  if(typeof html!=='string'||html.length>2*1024*1024)throw new Error('Staples coupon page exceeds its expected size');
  const $=load(html),canonical=$('link[rel="canonical"]'),container=$('main[role="main"] #aboveFoldContainer'),scripts=$('script#__NEXT_DATA__[type="application/json"]');
  if(canonical.length!==1||canonical.attr('href')!==STAPLES_PROMOTIONS.url||$('title').length!==1||clean($('title').text())!=='Coupon Corner | Staples'||container.length!==1||container.find('h1').length!==1||clean(container.find('h1').text())!=='Coupon Corner'||scripts.length!==1)throw new Error('Staples did not return the complete coupon page');
  let state:any;try{state=JSON.parse(scripts.text());}catch{throw new Error('Staples coupon state is incomplete');}
  const site=state?.props?.pageProps?.initialState?.SBASiteState?.siteContent,full=site?.fullData,configs=full?.componentsData?.CouponConfigurator;
  if(site?.canonicalURL!==STAPLES_PROMOTIONS.url||site?.pageId!=='coupons'||full?.pageIdentifier!=='creative/coupons'||full?.type!=='Creative'||full?.pageTitle!=='Coupon Corner'||full?.pageId!=='coupons'||!Array.isArray(configs)||configs.length!==1)throw new Error('Staples coupon publication changed');
  const config=configs[0],cards=config?.couponCards;
  if(config?.componentName!=='CouponConfigurator'||!Array.isArray(cards)||!cards.length||cards.length>50||config.totalCoupons!==cards.length||!Array.isArray(config.cardCTACompound)||config.cardCTACompound.filter((cta:any)=>cta?.type==='clip'&&cta.ctaText==='Clip').length!==1)throw new Error('Staples coupon collection needs a completeness check');
  if(Object.keys(config).some(key=>!collectionKeys.has(key)))throw new Error('Staples supplied additional collection data that needs review');
  const headings=container.find('h3').toArray().filter(node=>$(node).closest('[role="link"][data-sui="true"]').length===1);
  if(headings.length!==cards.length||config.totalOnlineCoupons!==cards.length||config.totalInstoreCoupons!==cards.filter((card:any)=>card?.channel==='omni').length)throw new Error('Staples coupon totals do not match the page');
  const entries:RetailerPromotion[]=[],seen=new Set<string>(),observedAt=new Date(now).toISOString();
  for(let index=0;index<cards.length;index++){
    const item=cards[index],card=$(headings[index]).closest('[role="link"][data-sui="true"]').parent();
    if(item?.componentName!=='CouponCard'||!text(item.headliner)||!text(item.subHeadliner)||typeof item.couponCode!=='string'||!/^\d{5}$/.test(item.couponCode)||seen.has(item.couponCode)||!['Online','omni'].includes(item.channel))throw new Error('Staples coupon identity or requirements changed');
    seen.add(item.couponCode);
    if(Object.keys(item).some(key=>!cardKeys.has(key)))throw new Error('Staples supplied additional coupon data that needs review');
    const title=clean(`${item.headliner} ${item.subHeadliner}`),channel=item.channel==='omni'?'in-store-and-online':'online',label=channel==='online'?'Online only':'In store and online';
    const date=typeof item.endDate==='string'?/^(\d{2})\/(\d{2})\/(\d{2})$/.exec(item.endDate):null;
    if(!date||title.length>500)throw new Error('Staples coupon dates or headline changed');
    const validThroughDate=`20${date[3]}-${date[1]}-${date[2]}`,end=calendarBounds(validThroughDate,validThroughDate).end;
    const visible=clean(card.text()),dates=card.find('span').toArray().map(node=>/^Exp (\d{2}\/\d{2}\/\d{2})$/.exec(clean($(node).text()))).filter(match=>match!==null);
    const expected=clean(`${item.headliner} ${item.subHeadliner} ${label} Exp ${item.endDate} Clip`);
    if(card.find('h3').length!==1||clean($(headings[index]).text())!==clean(item.headliner)||visible.replace(/\s/g,'')!==expected.replace(/\s/g,'')||dates.length!==1||dates[0][1]!==item.endDate||card.find('button').toArray().filter(node=>clean($(node).text())==='Clip').length!==1)throw new Error('Staples coupon requirements do not match the displayed offer');
    if(typeof item.destinationUrl!=='string'||item.destinationUrl.length>2048)throw new Error('Staples coupon shopping link is missing');
    const shopUrl=retailerPromotionUrl(item.destinationUrl,'www.staples.com');
    if(now>=end)continue;
    entries.push({id:`staples:${item.couponCode}:${validThroughDate}`,retailerId:'staples',retailer:'Staples',title,subtitle:`${label}. Clip this offer on Staples' coupon page.`,code:item.couponCode,terms:[],termsAvailability:'not-supplied',redemption:'retailer-clip',manualCodeEntryVerified:false,channel,sourceUrl:STAPLES_PROMOTIONS.url,shopUrl,detailsUrl:STAPLES_PROMOTIONS.url,observedAt,validUntil:Math.min(now+PROMOTION_TTL_MS,end),validFromDate:null,validThroughDate,datePrecision:'date-only',sourceTimezone:null,checkoutVerified:false,cartCalculationAllowed:false});
  }
  return {retailerId:'staples',retailer:'Staples',observedAt,entries};
}

export async function collectStaplesPromotions(){
  const response=await request(STAPLES_PROMOTIONS.url,{redirect:'manual'});
  const promotionFeed=parseStaplesPromotions(await response.text());
  return {deals:[],promotionFeed,message:`${promotionFeed.entries.length} official coupon offers observed; clip at Staples and confirm full eligibility there`};
}
