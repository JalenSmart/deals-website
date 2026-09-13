import type { Deal } from "./catalog";
export type Promotion = {
  id:string; code:string|null; label:string; type:"percent"|"amount"; value:number;
  requirements:string[]; stackWith:string[]; expiresAt?:string; applicationOrder?:number;
};
export type CouponPlan = {price:number;savings:number;promotions:Promotion[];requirements:string[]};
const cents=(n:number)=>Math.round(n*100);

export function discoverPromotions(source:string,text:string|null):Promotion[]{
  if(!text)return [];
  if(!["newegg","oldnavy"].includes(source)||/no code|without (a )?code|minimum|orders?\s*(over|of|\$)|spend|maximum|up to|buy\s+\d|expires?|ends?\s|\$\d+\s*\+/i.test(text))return [];
  const code=text.match(/(?:promo\s+)?code\s*:?\s*([A-Z0-9][A-Z0-9_-]{1,30})\b/i)?.[1];
  if(!code)return [];
  const percent=text.match(/(?:extra\s+|\+\s*)(\d+(?:\.\d+)?)%\s*off/i);
  const amount=text.match(/\+\s*\$(\d+(?:\.\d+)?)\s*off/i);
  if(!percent&&!amount)return [];
  const value=Number(percent?.[1]||amount?.[1]);
  if(value<=0||!Number.isFinite(value)||(percent&&value>=100))return [];
  const requirements=["Apply the code at checkout. Product eligibility and coupon availability must still be confirmed."];
  if(/card\s*(perk|holder)|VIP/i.test(text))requirements.push("Requires the store's eligible cardholder account.");
  if(/member|prime/i.test(text))requirements.push("Membership required.");
  if(source==="newegg")requirements.push("One promo code per item. Cannot combine with combo discounts or items with free gifts; other account restrictions may apply.");
  return [{id:`${source}-${code}`,code,label:text,type:percent?"percent":"amount",value,requirements,stackWith:[]}];
}

export function bestCouponPlan(deal:Pick<Deal,"price"|"source"|"coupon"|"promotions">,now=Date.now()):CouponPlan|null{
  const offers=(deal.promotions||discoverPromotions(deal.source,deal.coupon)).filter(p=>["percent","amount"].includes(p.type)&&Number.isFinite(p.value)&&p.value>0&&(p.type!=="percent"||p.value<100)&&(!p.expiresAt||Date.parse(p.expiresAt)>now)).slice(0,10).sort((a,b)=>(a.applicationOrder??0)-(b.applicationOrder??0));
  let best:CouponPlan|null=null;
  function explore(selected:Promotion[],remaining:Promotion[],price:number){
    if(selected.length&&(!best||price<best.price))best={price,savings:(cents(deal.price)-cents(price))/100,promotions:selected,requirements:[...new Set(selected.flatMap(p=>p.requirements))]};
    for(let i=0;i<remaining.length;i++){
      const p=remaining[i];
      if(selected.some(s=>s.applicationOrder===undefined||p.applicationOrder===undefined||s.applicationOrder===p.applicationOrder||!s.stackWith.includes(p.id)||!p.stackWith.includes(s.id)))continue;
      const next=p.type==="percent"?Math.round(cents(price)*(1-p.value/100))/100:Math.max(0,cents(price)-cents(p.value))/100;
      if(next>=price)continue;
      explore([...selected,p],remaining.slice(i+1),next);
    }
  }
  // Source rules must explicitly permit both promotions to stack. The advertised sale is the baseline.
  explore([],offers,deal.price);return best;
}
