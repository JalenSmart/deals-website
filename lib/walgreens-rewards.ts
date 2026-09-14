import {calendarBounds,PROMOTION_TTL_MS,type WalgreensRewardPromotion} from './retailer-promotions';
import {walgreensRewardEvidence} from './walgreens-reward-evidence';

const sourceUrl='https://www.walgreens.com/promotion/offer-details';
export function walgreensReward(title:string,terms:string[],now:number):WalgreensRewardPromotion|null{
  const evidence=walgreensRewardEvidence(title,terms);
  if(!evidence||!Number.isSafeInteger(now)||now<=0)return null;
  try{
    const bounds=calendarBounds(evidence.validFromDate||evidence.validThroughDate,evidence.validThroughDate);
    if(evidence.validFromDate&&now<bounds.start||now>=bounds.end)return null;
    return {...evidence,retailerId:'walgreens',retailer:'Walgreens',title,code:null,benefit:'future-reward',terms:[...terms],
      sourceUrl,shopUrl:sourceUrl,detailsUrl:sourceUrl+'#offer-details-short-term',observedAt:new Date(now).toISOString(),
      validUntil:Math.min(now+PROMOTION_TTL_MS,bounds.end),datePrecision:'date-only',sourceTimezone:null,
      checkoutVerified:false,cartCalculationAllowed:false};
  }catch{return null;}
}
