/** Pure enrichment of already-fetched, exact-product source fields. No codes or stackability are inferred. */
export type SourcePromotion = {
  id:string;code:null;label:string;type:'percent'|'amount';value:number;
  requirements:string[];stackWith:string[];expiresAt?:string;
};
export type AmazonCouponEvidence = {
  coupon:string|null;conditionalPrice:number|null;promotion:SourcePromotion|null;sourcePromotionId:string|null;
};
const empty=():AmazonCouponEvidence=>({coupon:null,conditionalPrice:null,promotion:null,sourcePromotionId:null});
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const money=(v:unknown):number|null=>{
  if(typeof v!=='string'||!/^\d{1,6}(?:\.\d{1,2})?$/.test(v))return null;
  const n=Math.round(Number(v)*100);return Number.isSafeInteger(n)&&n>=0&&n<100_000_000?n:null;
};
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);

/** `price` is the same product's current USD merchandise price, before any additional coupon. */
export function amazonCouponEvidence(product:unknown,price:number,endsAt?:string|null,now=Date.now()):AmazonCouponEvidence {
  if(!plain(product)||typeof product.asin!=='string'||!/^[A-Z0-9]{10}$/.test(product.asin)||!Number.isFinite(price)||price<=0||price>=1_000_000||Math.abs(Math.round(price*100)-price*100)>1e-7)return empty();
  if(!Number.isSafeInteger(now)||now<=0||endsAt!=null&&(typeof endsAt!=='string'||!Number.isFinite(Date.parse(endsAt))||Date.parse(endsAt)<=now))return empty();
  const c=product.coupon;if(!plain(c)||!plain(c.label)||!plain(c.messaging)||typeof c.messaging.text!=='string'||!/^\s*with coupon\s*$/i.test(c.messaging.text))return empty();
  // This ID is a source promotion identity, never a checkout code or an external navigation target.
  const sourceId=c.id===undefined?null:typeof c.id==='string'&&/^\/promo\/[A-Z0-9]{1,40}$/.test(c.id)?c.id:null;
  if(c.id!==undefined&&sourceId===null)return empty();
  const baseline=Math.round(price*100);let type:'percent'|'amount',value:number,label:string,conditionalPrice:number|null=null;
  if(c.label.fragments!==undefined){
    if(c.label.text!==undefined||!Array.isArray(c.label.fragments)||c.label.fragments.length!==2)return empty();
    const [lead,amount]=c.label.fragments;
    if(!plain(lead)||lead.text!=='You pay '||Object.keys(lead).some(k=>k!=='text')||!plain(amount)||!plain(amount.money)||Object.keys(amount).some(k=>k!=='money'))return empty();
    const m=amount.money,target=money(m.amount);if(m.currencyCode!=='USD'||target===null||target>=baseline)return empty();
    if(m.convertedFrom!==undefined&&(!plain(m.convertedFrom)||m.convertedFrom.currencyCode!=='USD'||money(m.convertedFrom.amount)!==target))return empty();
    type='amount';value=(baseline-target)/100;conditionalPrice=target/100;
    label=`Amazon shows $${conditionalPrice.toFixed(2)} with coupon. Coupon eligibility and clipping required; confirm at Amazon.`;
  }else{
    if(!text(c.label.text,80))return empty();
    const match=c.label.text.match(/^Save (?:(\d{1,2}(?:\.\d{1,2})?)%|\$(\d{1,6}(?:\.\d{1,2})?))$/);if(!match)return empty();
    type=match[1]?'percent':'amount';value=Number(match[1]??match[2]);
    if(value<=0||type==='percent'&&value>=100||type==='amount'&&Math.round(value*100)>baseline)return empty();
    label=c.label.text+' with coupon; eligibility and clipping required.';
  }
  const requirements=[
    'Clip the coupon on Amazon before checkout.',
    'Applies only to this listed product. Confirm the exact seller, variant, account and membership eligibility at Amazon.',
    'The coupon is conditional. Taxes, shipping, quantity limits, expiry and combining it with other offers require checkout confirmation.',
  ];
  return {coupon:label,conditionalPrice,sourcePromotionId:sourceId,promotion:{
    id:`amazon-${product.asin}-${sourceId?sourceId.slice(7):'clip'}`,code:null,
    label:type==='percent'?c.label.text as string:type==='amount'&&conditionalPrice===null?c.label.text as string:'Clip the eligible Amazon coupon',
    type,value,requirements,stackWith:[],...(endsAt?{expiresAt:endsAt}:{}),
  }};
}

export type SourceCandidate = {id:string;title:string;code:string|null;requirements:string[];expiresAt?:string;additionalSavingCents?:number;sourceLabel?:string};
/** Append known quantity limits to an existing eligible Walmart candidate; never resurrect a rejected variant. */
export function enrichWalmartCandidateRequirements(candidates:readonly SourceCandidate[],rawProduct:unknown):SourceCandidate[] {
  if(!Array.isArray(candidates)||candidates.length>10||!plain(rawProduct)||!plain(rawProduct.promoDiscount))return [];
  const p=rawProduct.promoDiscount,limits:string[]=[];
  for(const [key,label] of [['min','Listed promotion minimum quantity'],['maxPerTxn','Listed maximum per transaction'],['maxPerOrder','Listed maximum per order']] as const){
    const v=p[key];if(v===null||v===undefined)continue;
    if(!Number.isSafeInteger(v)||Number(v)<1||Number(v)>999)return [];
    limits.push(`${label}: ${v}. Confirm how this limit applies to this exact offer.`);
  }
  return candidates.flatMap(c=>{
    if(!c||!text(c.id,300)||!text(c.title,500)||!Array.isArray(c.requirements)||c.requirements.some((r:unknown)=>!text(r,400)))return [];
    const requirements=[...new Set([...c.requirements,...limits])];
    return requirements.length<=10?[{...c,requirements}]:[];
  });
}
