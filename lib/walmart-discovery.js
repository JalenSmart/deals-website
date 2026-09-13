import {enrichWalmartCandidateRequirements} from "./source-coupon-evidence";
const routes=[
  'https://www.walmart.com/shop/deals/clearance',
  'https://www.walmart.com/shop/deals/clearance/tech',
  'https://www.walmart.com/shop/savings',
  'https://www.walmart.com/shop/savings/extra-savings',
];
const boundedPage=value=>Number.isInteger(value)&&value>=2&&value<=100?value:2;
export function walmartDiscoveryRequest(cursor){
  let state={};try{state=JSON.parse(cursor||'{}')||{};}catch{}
  const phase=Number.isInteger(state.phase)&&state.phase>=0&&state.phase<8?state.phase:0;
  const index=phase%4,deep=phase>=4;
  const pages=Array.from({length:4},(_,i)=>boundedPage(state.pages?.[i]));
  const page=deep?pages[index]:1,url=new URL(routes[index]);
  if(page>1)url.searchParams.set('page',String(page));
  return {url:url.href,page,index,phase,pages};
}
export function walmartDiscoveryCursor(plan,batch){
  const pages=[...plan.pages];
  const max=Number(batch.maxPage),observed=Number(batch.page);
  if(plan.phase>=4){
    // Advance only when the response confirms it served the requested page.
    pages[plan.index]=observed===plan.page&&Number.isInteger(max)&&max>plan.page&&plan.page<100?plan.page+1:2;
  }
  return JSON.stringify({phase:(plan.phase+1)%8,pages});
}
export function walmartCandidate(product,price){
  const p=product.promoDiscount;
  const opaque=value=>typeof value==='string'&&/^[A-Za-z0-9-]{1,80}$/.test(value);
  if(!p||p.type!=='CONFIG_PROMO'||p.discountEligible!==true||p.discountEligibleVariantPresent===true||!opaque(p.promotionId)||!opaque(p.promoOffer)||!opaque(product.sellerId)||!opaque(product.offerId))return [];
  const cents=typeof p.discount==='number'?Math.round(p.discount*100):NaN;
  if(!Number.isSafeInteger(cents)||cents<=0||cents>Math.round(price*100))return [];
  const expiry=p.expiry;
  if(expiry!==undefined&&expiry!==null&&(typeof expiry!=='string'||!Number.isFinite(Date.parse(expiry))||Date.parse(expiry)<=Date.now()))return [];
  const simple=p.min===1&&!p.tiers;
  return enrichWalmartCandidateRequirements([{id:`${p.promotionId}:${p.promoOffer}:${product.offerId}`,title:'Conditional extra savings',code:null,
    ...(simple?{additionalSavingCents:cents}:{}),...(expiry?{expiresAt:expiry}:{}),sourceLabel:'Walmart Extra Savings listing',
    requirements:[`Listed additional saving: $${(cents/100).toFixed(2)} for this offer.`,
      `Exact seller: ${product.sellerId}. Exact offer: ${product.offerId}.`,
      ...(simple?[]:['Minimum quantity or tier rules need review; this offer is not modeled as a one-item discount.']),
      'Check product, seller, quantity, fulfillment, activation, expiry and account eligibility at Walmart.',
      'Published terms and stacking have not been verified; this amount is not deducted from the listed price.']
  }],product);
}
