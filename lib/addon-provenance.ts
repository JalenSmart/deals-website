import type {AddonPreset} from './addon-draft';
import type {CartItem} from './cart-engine';
import {parseWalmartProduct,type CartLine} from './cart-state';
import {isCatalogListingId} from './cart-identity';
import {normalizePriceConditions} from './cart-price-conditions';

function observationTime(value:unknown):number{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value))return NaN;
  const time=Date.parse(value);
  return Number.isFinite(time)&&new Date(time).toISOString()===(value.includes('.')?value:value.replace('Z','.000Z'))?time:NaN;
}

/** A coupon's exact listing scope does not establish the provenance of an edited price. */
export function prepareAddonCartLine(item:CartItem,key:string,now:number,preset:AddonPreset|null,activeToken?:string|null):CartLine{
  const priceConditions=normalizePriceConditions(item.priceConditions);
  const checkedAt=observationTime(preset?.checkedAt),source=preset?.item;
  const parsed=preset?parseWalmartProduct(preset.productUrl):null;
  const fields=['title','itemId','sellerId','variantId','listingOfferId','catalogListingId','unitPriceCents'] as const;
  const observed=!!preset&&typeof activeToken==='string'&&activeToken.length>0&&activeToken===preset.token
    &&Number.isSafeInteger(now)&&now>0&&Number.isSafeInteger(checkedAt)&&checkedAt>0&&checkedAt<=now
    &&Number.isSafeInteger(preset.validUntil)&&preset.validUntil>now&&preset.validUntil<=checkedAt+3600000
    &&source!==undefined&&isCatalogListingId(source.catalogListingId)
    &&parsed?.ok===true&&parsed.value.itemId===source.itemId
    &&Number.isSafeInteger(source.unitPriceCents)&&source.unitPriceCents!==null&&source.unitPriceCents>=0&&source.unitPriceCents<=100000000
    &&fields.every(field=>item[field]===source[field])
    &&JSON.stringify(priceConditions??null)===JSON.stringify(normalizePriceConditions(source.priceConditions)??null);
  return {key,title:item.title,itemId:item.itemId??null,sellerId:item.sellerId??null,variantId:item.variantId??null,
    listingOfferId:item.listingOfferId??null,unitPriceCents:item.unitPriceCents,quantity:item.quantity,
    entrySource:observed?'catalog':'manual',checkedAt:observed?preset!.checkedAt!:null,
    referenceIds:item.catalogListingId?[item.catalogListingId]:[],...(priceConditions?{priceConditions}:{})};
}
