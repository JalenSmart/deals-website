import {priceConditionNotes} from './cart-price-conditions';
import {evaluateCart,type CartInput,type CartItem,type CartOffer,type CartResult,type OfferAssessment} from './cart-engine';
import {cartIdentityMatch} from './cart-identity';

export type OfferThreshold = {
  minimumSpendCents:number|null; minimumQuantity:number|null;
  knownEligibleSpendCents:number; eligibleSpendCents:number|null;
  knownEligibleQuantity:number; eligibleQuantity:number|null;
  spendGapCents:number|null; quantityGap:number|null;
  hasUnknownIdentity:boolean; hasUnknownPrice:boolean;
};
export type AddonOfferSide = OfferAssessment & {threshold:OfferThreshold};
export type AddonOfferComparison = {
  id:string; title:string; kind:CartOffer['kind'];
  before:AddonOfferSide; after:AddonOfferSide;
};
export type SingleOfferEstimate = {
  kind:'none'|'single_offer'|'unknown';
  offerId:string|null; subtotalCents:number|null; knownSubtotalCents:number;
  discountCents:number|null; merchandiseAfterCents:number|null;
  requirements:string[]; unresolvedOfferIds:string[];
};
export type AddonEstimate = {
  status:'conditional'|'unknown';
  outcome:'may_reduce_merchandise'|'same_merchandise'|'increases_merchandise'|'unknown';
  currency:'USD'; basis:'single_immediate_offer_merchandise_only';
  before:SingleOfferEstimate; after:SingleOfferEstimate;
  extraItemCostCents:number|null; extraImmediateDiscountCents:number|null;
  netMerchandiseBenefitCents:number|null;
  immediateOffers:AddonOfferComparison[];
  // Standalone alternatives only: these rewards are not stacked with either plan.
  futureCashOffers:AddonOfferComparison[];
  requirements:string[];
};

function threshold(offer:CartOffer,items:CartItem[]):OfferThreshold {
  let knownEligibleSpendCents=0,knownEligibleQuantity=0,hasUnknownIdentity=false,hasUnknownPrice=false;
  for(const item of items){
    const identity=cartIdentityMatch(item,offer);
    if(identity==='mismatch')continue;
    if(offer.scope.kind==='items'){
      if(item.itemId===undefined){hasUnknownIdentity=true;continue;}
      if(!offer.scope.itemIds.includes(item.itemId))continue;
    }
    if(identity==='unknown'){hasUnknownIdentity=true;continue;}
    knownEligibleQuantity+=item.quantity;
    if(item.unitPriceCents===null)hasUnknownPrice=true;
    else knownEligibleSpendCents+=item.quantity*item.unitPriceCents;
  }
  const eligibleQuantity=hasUnknownIdentity?null:knownEligibleQuantity;
  const eligibleSpendCents=hasUnknownIdentity||hasUnknownPrice?null:knownEligibleSpendCents;
  return {
    minimumSpendCents:offer.minimumSpendCents??null,minimumQuantity:offer.minimumQuantity??null,
    knownEligibleSpendCents,eligibleSpendCents,knownEligibleQuantity,eligibleQuantity,
    spendGapCents:offer.minimumSpendCents===undefined||eligibleSpendCents===null?null:Math.max(0,offer.minimumSpendCents-eligibleSpendCents),
    quantityGap:offer.minimumQuantity===undefined||eligibleQuantity===null?null:Math.max(0,offer.minimumQuantity-eligibleQuantity),
    hasUnknownIdentity,hasUnknownPrice,
  };
}
function offerSide(offer:CartOffer,assessment:OfferAssessment,input:CartInput):AddonOfferSide {
  const limits=threshold(offer,input.items);
  const decisiveFailure=(offer.channel!=='any'&&offer.channel!==input.shopper.channel)
    ||(offer.mechanism==='paper_manufacturer'&&input.shopper.channel!=='in_store')
    ||(offer.expiresAt!==null&&Date.parse(offer.expiresAt)<=Date.parse(input.now))
    ||(offer.validUntil!==undefined&&offer.validUntil<=Date.parse(input.now));
  if(limits.hasUnknownIdentity&&!decisiveFailure){
    // The engine can say no known IDs qualify while an unidentified line could.
    // Keep that uncertainty out of both baseline and candidate amounts.
    const knownOnlyReasons=new Set([
      'No exact eligible items in the basket.',
      'Eligible quantity is below the offer minimum.',
      'Eligible merchandise is below the offer minimum; fees and tax do not count.',
    ]);
    return {...assessment,status:'needs_verification',potentialSavingCents:null,threshold:limits,
      requirements:[...assessment.requirements.filter(reason=>!knownOnlyReasons.has(reason)&&!/^The basket .+ does not match this offer\.$/.test(reason)),
        'Confirm the exact item, seller, variant and listing identity of the unresolved basket items. They may change this offer’s eligibility or amount.']};
  }
  return {...assessment,requirements:[...assessment.requirements],threshold:limits};
}
function plan(result:CartResult,assessments:AddonOfferSide[]):SingleOfferEstimate {
  const immediate=assessments.filter(assessment=>assessment.kind!=='future_cash');
  const unresolved=immediate.filter(assessment=>assessment.status!=='ineligible'&&assessment.potentialSavingCents===null);
  const base={subtotalCents:result.subtotalCents,knownSubtotalCents:result.knownSubtotalCents};
  if(result.subtotalCents===null||unresolved.length)return {
    ...base,kind:'unknown',offerId:null,discountCents:null,merchandiseAfterCents:null,
    unresolvedOfferIds:unresolved.map(assessment=>assessment.id),
    requirements:[...new Set([...(result.subtotalCents===null?['Enter every item price before comparing merchandise totals.']:[]),...unresolved.flatMap(assessment=>assessment.requirements)])],
  };
  const candidates=immediate.filter(assessment=>assessment.status!=='ineligible'&&assessment.potentialSavingCents!==null&&assessment.potentialSavingCents>0);
  candidates.sort((a,b)=>b.potentialSavingCents!-a.potentialSavingCents!
    ||Number(b.status==='eligible')-Number(a.status==='eligible')
    ||(a.id<b.id?-1:a.id>b.id?1:0));
  const selected=candidates[0],discount=selected?.potentialSavingCents??0;
  // evaluateCart owns eligibility, caps and cent rounding; no stacking here.
  if(!Number.isSafeInteger(discount)||discount<0||discount>result.subtotalCents)throw new Error('Invalid standalone offer amount');
  return {...base,kind:selected?'single_offer':'none',offerId:selected?.id??null,discountCents:discount,
    merchandiseAfterCents:result.subtotalCents-discount,requirements:[...(selected?.requirements??[])],unresolvedOfferIds:[]};
}

/** Two actual evaluations; preserves the original basket, shopper and evidence. */
export function compareAddonEstimate(input:CartInput,addon:CartItem):AddonEstimate {
  const beforeResult=evaluateCart(input);
  if(!addon||typeof addon!=='object'||Array.isArray(addon))throw new TypeError('One added cart item is required.');
  const candidate:CartInput={...input,items:[...input.items,addon]};
  const afterResult=evaluateCart(candidate);
  const rows=input.offers.map((offer,index):AddonOfferComparison=>({
    id:offer.id,title:offer.title,kind:offer.kind,
    before:offerSide(offer,beforeResult.offerAssessments[index],input),
    after:offerSide(offer,afterResult.offerAssessments[index],candidate),
  }));
  const before=plan(beforeResult,rows.map(row=>row.before)),after=plan(afterResult,rows.map(row=>row.after));
  const extraItemCostCents=addon.unitPriceCents===null?null:addon.quantity*addon.unitPriceCents;
  const known=before.kind!=='unknown'&&after.kind!=='unknown';
  const extraImmediateDiscountCents=known?after.discountCents!-before.discountCents!:null;
  const netMerchandiseBenefitCents=known?before.merchandiseAfterCents!-after.merchandiseAfterCents!:null;
  const requirements=[
    ...candidate.items.flatMap(item=>priceConditionNotes(item.priceConditions)),
    'Conditional merchandise estimate using the supplied item prices and offer rules. Confirm acceptance at Walmart.',
    'Each basket uses one immediate offer or none, selected independently. Offers are not stacked; this is not a lowest-checkout-total claim.',
    ...(input.offers.some(offer=>offer.maximumEligibleQuantity!==undefined||offer.mechanism==='paper_manufacturer')?['Quantity-capped offers use the engine’s cheapest eligible units. Confirm which units the retailer discounts; this comparison does not optimize redemption choices.']:[]),
    'Shipping, tax and other fees are excluded and may change when an item is added. A merchandise benefit is not a confirmed checkout saving.',
    'Future Cash entries are standalone alternatives, not rewards combined with the chosen immediate offers, and never reduce today’s merchandise amount.',
    'This comparison does not verify product stock.',
    ...(!candidate.items.every(item=>item.priceVerified===true)?['Item prices include unverified entries.']:[]),
    ...before.requirements,...after.requirements,
  ];
  return {status:known?'conditional':'unknown',outcome:netMerchandiseBenefitCents===null?'unknown':netMerchandiseBenefitCents>0?'may_reduce_merchandise':netMerchandiseBenefitCents===0?'same_merchandise':'increases_merchandise',
    currency:'USD',basis:'single_immediate_offer_merchandise_only',before,after,extraItemCostCents,extraImmediateDiscountCents,netMerchandiseBenefitCents,
    immediateOffers:rows.filter(row=>row.kind!=='future_cash'),futureCashOffers:rows.filter(row=>row.kind==='future_cash'),requirements:[...new Set(requirements)]};
}
