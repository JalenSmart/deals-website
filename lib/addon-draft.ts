import {normalizePriceConditions} from './cart-price-conditions';
import {parseWalmartProduct} from './cart-state';
import type {CartItem} from './cart-engine';
import type {AddonEstimate} from './addon-estimates';
export type AddonDraft={title:string;price:string;quantity:string;product:string};
export type AddonPreset={token:string;item:CartItem;productUrl:string;validUntil:number;checkedAt?:string};
export function addonMoney(value:string):number|null{
  if(value==='')return null;
  if(!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/.test(value))throw new Error('Enter dollars with up to two decimal places.');
  const [whole,fraction='']=value.split('.'),cents=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  if(cents>100000000)throw new Error('The amount is above the planner limit.');return cents;
}
export function addonItem(draft:AddonDraft,key:string,preset:AddonPreset|null):CartItem{
  const title=draft.title.trim();if(!title||title.length>500||/[\u0000-\u001f\u007f]/.test(title))throw new Error('Enter an item name, up to 500 characters.');
  if(!/^\d{1,2}$/.test(draft.quantity)||Number(draft.quantity)<1)throw new Error('Quantity must be 1 to 99.');
  const product=draft.product.trim(),parsed=product?parseWalmartProduct(product):null;
  if(parsed&&!parsed.ok)throw new Error('Enter a Walmart product link or numeric item ID.');
  const itemId=parsed?.ok?parsed.value.itemId:undefined;
  const sameProduct=preset&&title===preset.item.title&&itemId===preset.item.itemId;
  return {key,title,quantity:Number(draft.quantity),unitPriceCents:addonMoney(draft.price),priceVerified:false,...(itemId?{itemId}:{}),
    ...(sameProduct&&preset.item.sellerId?{sellerId:preset.item.sellerId}:{}),...(sameProduct&&preset.item.variantId?{variantId:preset.item.variantId}:{}),...(sameProduct&&preset.item.listingOfferId?{listingOfferId:preset.item.listingOfferId}:{}),...(sameProduct&&preset.item.catalogListingId?{catalogListingId:preset.item.catalogListingId}:{}),...(sameProduct&&preset.item.priceConditions?{priceConditions:normalizePriceConditions(preset.item.priceConditions)}:{})};
}
export type ExtraCosts={shipping:string;tax:string;fees:string};
export const unknownExtraCosts:ExtraCosts={shipping:'',tax:'',fees:''};
export function addonTotals(result:AddonEstimate,before:ExtraCosts,after:ExtraCosts){
  const sum=(costs:ExtraCosts)=>{const values=[addonMoney(costs.shipping),addonMoney(costs.tax),addonMoney(costs.fees)];return values.some(x=>x===null)?null:values.reduce<number>((sum,x)=>sum+x!,0);};
  const beforeExtra=sum(before),afterExtra=sum(after);
  const beforeTotal=beforeExtra===null||result.before.merchandiseAfterCents===null?null:beforeExtra+result.before.merchandiseAfterCents;
  const afterTotal=afterExtra===null||result.after.merchandiseAfterCents===null?null:afterExtra+result.after.merchandiseAfterCents;
  return {beforeTotal,afterTotal,benefit:beforeTotal===null||afterTotal===null?null:beforeTotal-afterTotal};
}
