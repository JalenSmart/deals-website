import {walgreensRewardEvidence} from './walgreens-reward-evidence';
import {jcpenneyInStoreEvidence} from './jcpenney-instore-evidence';
export const PROMOTION_TTL_MS=30*60*1000;
type PromotionFields={
  id:string;retailerId:string;retailer:string;title:string;subtitle:string;terms:string[];
  sourceUrl:string;shopUrl:string;detailsUrl:string;observedAt:string;validUntil:number;
  checkoutVerified:false;cartCalculationAllowed:false;
  termsAvailability?:'not-supplied';redemption?:'retailer-clip';manualCodeEntryVerified?:false;
  channel?:'online'|'in-store-and-online'|'in-store';
};
export type CodedRetailerPromotion=PromotionFields & {code:string;benefit?:never;rewardRedemption?:never;timingNote?:never;inStoreRedemption?:never;sourceItemId?:never} & (
  {validFromDate:string|null;validThroughDate:string;datePrecision:'date-only';sourceTimezone:null;expiresAt?:never} |
  {validFromDate:null;validThroughDate:string;datePrecision:'minute';sourceTimezone:'America/Chicago'|'America/New_York';expiresAt:string} |
  {validFromDate:string;validThroughDate:string;datePrecision:'minute';sourceTimezone:'America/New_York';startsAt:string;expiresAt:string} |
  {validFromDate:string;validThroughDate:string;datePrecision:'second';sourceTimezone:string;startsAt:string;expiresAt:string}
);
export type WalgreensRewardPromotion=PromotionFields & {
  retailerId:'walgreens';retailer:'Walgreens';code:null;benefit:'future-reward';rewardRedemption:'clip'|'account';timingNote:string;
  inStoreRedemption?:never;sourceItemId?:never;
  validFromDate:string|null;validThroughDate:string;datePrecision:'date-only';sourceTimezone:null;expiresAt?:never;
};
export type JCPenneyInStorePromotion=PromotionFields & {
  retailerId:'jcpenney';retailer:'JCPenney';code:null;channel:'in-store';inStoreRedemption:'teacher-id'|'original-barcode';sourceItemId:string;
  benefit?:never;rewardRedemption?:never;timingNote?:never;
  validFromDate:string;validThroughDate:string;datePrecision:'second';sourceTimezone:string;startsAt:string;expiresAt:string;
};
export type RetailerPromotion=CodedRetailerPromotion|WalgreensRewardPromotion|JCPenneyInStorePromotion;
export type RetailerPromotionFeed={retailerId:string;retailer:string;observedAt:string;entries:RetailerPromotion[]};
export function calendarBounds(from:string,through:string){
  const date=(value:string)=>{const at=Date.parse(value+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(at)||new Date(at).toISOString().slice(0,10)!==value)throw new TypeError('Invalid campaign date');return at;};
  const start=date(from),end=date(through);if(end<start)throw new TypeError('Invalid campaign window');
  // Visibility bounds, not a merchant-supplied expiry: the intersection of all civil time zones.
  return {start:start+12*3600000,end:end+24*3600000-14*3600000};
}
export function retailerPromotionUrl(value:string,host='www.skechers.com'){
  const url=new URL(value.trim());
  if(url.protocol!=='https:'||url.hostname!==host||url.port||url.username||url.password)throw new TypeError('Invalid campaign link');
  return url.href;
}
export function kohlsPromotionDetailsUrl(value:string){
  const url=new URL(retailerPromotionUrl(value,'www.kohls.com'));
  const path=/^\/ecom\/PrintPass\/GENERIC_CUSTOMERAPPRECIATION\/(\d{4})(\d{2})(\d{2})\.html$/.exec(url.pathname);
  if(!path||url.search||url.hash)throw new TypeError('Invalid Kohl\'s campaign link');
  calendarBounds(`${path[1]}-${path[2]}-${path[3]}`,`${path[1]}-${path[2]}-${path[3]}`);
  return url.href;
}
export function zonedPromotionEnd(date:string,timeZone:'America/Chicago'|'America/New_York'){
  return zonedPromotionTime(date,23,59,timeZone);
}
export function zonedPromotionTime(date:string,hour:number,minute:number,timeZone:'America/Chicago'|'America/New_York'){
  if(!['America/Chicago','America/New_York'].includes(timeZone))throw new TypeError('Unknown campaign time zone');
  calendarBounds(date,date);
  if(!Number.isInteger(hour)||hour<0||hour>23||!Number.isInteger(minute)||minute<0||minute>59)throw new TypeError('Invalid campaign clock time');
  const target=Date.parse(date+'T00:00:00Z')+(hour*60+minute)*60000;
  const format=new Intl.DateTimeFormat('en-US',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const wall=(at:number)=>{const parts=Object.fromEntries(format.formatToParts(at).map(part=>[part.type,part.value]));return Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day),Number(parts.hour),Number(parts.minute),Number(parts.second));};
  let at=target;for(let i=0;i<2;i++)at+=target-wall(at);
  if(wall(at)!==target||wall(at-3600000)===target||wall(at+3600000)===target)throw new TypeError('Ambiguous campaign deadline');
  return at;
}
export function centralPromotionEnd(date:string){return zonedPromotionEnd(date,'America/Chicago');}
export function offsetPromotionTime(value:string){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d[+-](?:0\d|1[0-4]):[0-5]\d$/.test(value))throw new TypeError('Invalid campaign timestamp');
  calendarBounds(value.slice(0,10),value.slice(0,10));
  const offset=value.slice(-6);
  if(offset.slice(1,3)==='14'&&offset.slice(4)!=='00')throw new TypeError('Invalid campaign offset');
  const at=Date.parse(value);if(!Number.isFinite(at))throw new TypeError('Invalid campaign timestamp');
  return {at,date:value.slice(0,10),timezone:'UTC'+offset};
}
export function formatOffsetPromotionTime(value:string){
  const time=offsetPromotionTime(value);
  return new Date(value.slice(0,19)+'Z').toLocaleString('en-US',{timeZone:'UTC',dateStyle:'long',timeStyle:'medium'})+' '+time.timezone;
}
export function currentPromotion(row:RetailerPromotion,now=Date.now()){
  try{
    const observed=Date.parse(row.observedAt);
    const reward=row.retailerId==='walgreens'&&row.retailer==='Walgreens'&&row.code===null&&row.benefit==='future-reward'&&
      ['clip','account'].includes(row.rewardRedemption)&&typeof row.timingNote==='string'&&row.timingNote.length>0&&row.timingNote.length<=500&&
      row.datePrecision==='date-only'&&row.sourceTimezone===null&&row.expiresAt===undefined&&!('startsAt' in row)&&
      /^walgreens:reward:[a-z0-9-]{1,350}:\d{4}-\d{2}-\d{2}$/.test(row.id)&&
      row.sourceUrl==='https://www.walgreens.com/promotion/offer-details'&&row.shopUrl===row.sourceUrl&&row.detailsUrl===row.sourceUrl+'#offer-details-short-term';
    if(!reward&&(row.benefit!==undefined||row.rewardRedemption!==undefined||row.timingNote!==undefined))return false;
    if(reward){const expected=walgreensRewardEvidence(row.title,row.terms);if(!expected||Object.entries(expected).some(([key,value])=>row[key as keyof typeof row]!==value))return false;}
    const inStore=row.retailerId==='jcpenney'&&row.retailer==='JCPenney'&&row.code===null&&row.channel==='in-store'&&
      typeof row.sourceItemId==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(row.sourceItemId)&&row.id===`jcpenney:instore:${row.sourceItemId}`&&
      row.datePrecision==='second'&&row.sourceUrl==='https://www.jcpenney.com/m/jcpenney-coupons'&&row.detailsUrl===row.sourceUrl&&row.shopUrl==='https://www.jcpenney.com/findastore';
    if(!inStore&&(row.inStoreRedemption!==undefined||row.sourceItemId!==undefined))return false;
    if(inStore){const expected=jcpenneyInStoreEvidence(row.title,row.terms);if(!expected||Object.entries(expected).some(([key,value])=>row[key as keyof typeof row]!==value))return false;}
    const skechers=row.retailerId==='skechers'&&row.retailer==='Skechers'&&row.datePrecision==='date-only'&&typeof row.validFromDate==='string'&&row.sourceTimezone===null&&row.expiresAt===undefined;
    const kohls=row.retailerId==='kohls'&&row.retailer==="Kohl's"&&row.datePrecision==='date-only'&&typeof row.validFromDate==='string'&&row.sourceTimezone===null&&row.expiresAt===undefined&&!('startsAt' in row)&&row.id===`kohls:${row.code}:${row.validFromDate}:${row.validThroughDate}`&&row.sourceUrl==='https://www.kohls.com/sale-event/todays-deals.jsp'&&row.shopUrl==='https://www.kohls.com/'&&kohlsPromotionDetailsUrl(row.detailsUrl)===row.detailsUrl;
    const walgreens=row.retailerId==='walgreens'&&row.retailer==='Walgreens'&&row.datePrecision==='minute'&&row.sourceTimezone==='America/Chicago'&&row.validFromDate===null;
    const officedepot=row.retailerId==='officedepot'&&row.retailer==='Office Depot'&&row.datePrecision==='minute'&&row.sourceTimezone==='America/New_York'&&row.validFromDate===null&&row.sourceUrl==='https://www.officedepot.com/l/global-coupon'&&row.detailsUrl===row.sourceUrl&&row.shopUrl===row.sourceUrl;
    const jcpenney=row.retailerId==='jcpenney'&&row.retailer==='JCPenney'&&row.datePrecision==='second';
    const cvs=row.retailerId==='cvs'&&row.retailer==='CVS Photo'&&row.datePrecision==='minute'&&row.sourceTimezone==='America/New_York'&&typeof row.validFromDate==='string'&&typeof row.code==='string'&&row.id===`cvs:photo:${row.code}:${row.validFromDate}:${row.validThroughDate}`&&row.sourceUrl==='https://www.cvs.com/photo/cvs-photo-coupons'&&row.shopUrl===row.sourceUrl&&row.detailsUrl===row.sourceUrl;
    const staples=row.retailerId==='staples'&&row.retailer==='Staples'&&row.datePrecision==='date-only'&&row.validFromDate===null&&row.sourceTimezone===null&&row.expiresAt===undefined&&row.termsAvailability==='not-supplied'&&row.redemption==='retailer-clip'&&row.manualCodeEntryVerified===false&&['online','in-store-and-online'].includes(row.channel||'')&&/^\d{5}$/.test(row.code||'')&&row.sourceUrl==='https://www.staples.com/sbd/cre/coupons'&&row.detailsUrl===row.sourceUrl;
    if(!skechers&&!kohls&&!walgreens&&!jcpenney&&!staples&&!officedepot&&!reward&&!cvs)return false;
    if(!staples&&[row.termsAvailability,row.redemption,row.manualCodeEntryVerified,...(inStore?[]:[row.channel])].some(value=>value!==undefined))return false;
    const bounds=row.datePrecision==='date-only'?(row.validFromDate===null?{start:observed-5000,end:calendarBounds(row.validThroughDate,row.validThroughDate).end}:calendarBounds(row.validFromDate,row.validThroughDate)):row.datePrecision==='minute'?{start:cvs?zonedPromotionTime(row.validFromDate!,0,1,'America/New_York'):observed-5000,end:zonedPromotionEnd(row.validThroughDate,row.sourceTimezone)}:{start:offsetPromotionTime(row.startsAt).at,end:offsetPromotionTime(row.expiresAt).at};
    if(cvs&&(!('startsAt' in row)||row.startsAt!==new Date(bounds.start).toISOString()||bounds.end<=bounds.start))return false;
    if(row.datePrecision==='minute'&&row.expiresAt!==new Date(bounds.end).toISOString())return false;
    if(row.datePrecision==='second'&&(row.sourceTimezone!==offsetPromotionTime(row.expiresAt).timezone||row.validFromDate!==row.startsAt.slice(0,10)||row.validThroughDate!==row.expiresAt.slice(0,10)||bounds.end<=bounds.start))return false;
    return row.checkoutVerified===false&&row.cartCalculationAllowed===false&&
      [row.id,row.title,row.subtitle].every(x=>typeof x==='string'&&x.length>0&&x.length<=500)&&(reward||inStore||typeof row.code==='string'&&/^[A-Z0-9_-]{2,40}$/.test(row.code))&&
      Array.isArray(row.terms)&&(staples?row.terms.length===0:row.terms.length>0)&&row.terms.length<=20&&row.terms.every(x=>typeof x==='string'&&x.length>0&&x.length<=10000)&&
      [row.sourceUrl,row.shopUrl,row.detailsUrl].every(x=>typeof x==='string'&&x.length<=2048&&!!retailerPromotionUrl(x,skechers?'www.skechers.com':kohls?'www.kohls.com':walgreens||reward?'www.walgreens.com':staples?'www.staples.com':officedepot?'www.officedepot.com':cvs?'www.cvs.com':'www.jcpenney.com'))&&
      Number.isFinite(observed)&&observed<=now+5000&&observed>now-PROMOTION_TTL_MS&&Number.isFinite(row.validUntil)&&row.validUntil<=Math.min(observed+PROMOTION_TTL_MS,bounds.end)&&row.validUntil>now&&now>=bounds.start;
  }catch{return false;}
}
export function retailerPromotionQuery(records:RetailerPromotionFeed[],params:URLSearchParams,now=Date.now()){
  for(const key of params.keys())if(!['store','q'].includes(key)||params.getAll(key).length!==1)throw new TypeError('Invalid campaign filter');
  const store=params.get('store')||'all',q=(params.get('q')||'').trim();
  if(!/^[a-z0-9-]{1,80}$/.test(store)||q.length>120)throw new TypeError('Invalid campaign filter');
  const all=[...new Map(records.flatMap(feed=>feed&&Array.isArray(feed.entries)?feed.entries.filter(row=>row&&row.retailerId===feed.retailerId&&row.observedAt===feed.observedAt&&currentPromotion(row,now)):[]).map(row=>[row.id,row])).values()];
  const stores=[...new Set(all.map(row=>row.retailerId))].map(id=>({id,name:all.find(row=>row.retailerId===id)!.retailer,count:all.filter(row=>row.retailerId===id).length}));
  const words=q.normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean);
  const rows=all.filter(row=>(store==='all'||row.retailerId===store)&&words.every(word=>`${row.retailer} ${row.title} ${row.subtitle} ${row.code||''} ${row.terms.join(' ')}`.normalize('NFKC').toLowerCase().includes(word)));
  return {rows,total:rows.length,stores};
}
export type RetailerPromotionPage=ReturnType<typeof retailerPromotionQuery>;
