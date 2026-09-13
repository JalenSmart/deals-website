import type {Deal} from './catalog';
import {productSearchKeys,productLinkKey} from './product-search';

export type IdentityField={label:string;value:string};
const identifier=(value:unknown):value is string=>typeof value==='string'&&/^[a-z0-9][a-z0-9._:-]{0,199}$/i.test(value);
export function offerIdentity(deal:Deal):{fields:IdentityField[];conflict:boolean}{
  const fields:IdentityField[]=[],prefix=`product|${deal.retailerId}|`;
  const itemKey=productSearchKeys(deal).find(key=>key.startsWith(prefix));
  const explicit=deal.productIdentity?.itemId;
  const recordItem=deal.id.startsWith(`${deal.retailerId}-`)?deal.id.slice(deal.retailerId.length+1):'';
  const knownRecord=deal.retailerId==='amazon'?/^[a-z0-9]{10}$/i.test(recordItem):['walmart','bestbuy','homedepot','lowes'].includes(deal.retailerId)&&/^\d{1,40}$/.test(recordItem);
  const conflict=(explicit!==undefined||!!productLinkKey(deal.url)||knownRecord)&&!itemKey;
  if(itemKey){
    const resolved=itemKey.slice(prefix.length);
    const value=identifier(explicit)&&explicit.toLowerCase()===resolved?explicit:deal.retailerId==='amazon'?resolved.toUpperCase():resolved;
    fields.push({label:deal.retailerId==='amazon'?'ASIN':deal.retailerId==='bestbuy'?'SKU':'Product ID',value});
    for(const [key,label] of [['sellerId','Seller ID'],['variantId','Variant ID'],['offerId','Offer ID']] as const){
      const value=deal.productIdentity?.[key];if(identifier(value))fields.push({label,value});
    }
  }
  if(!fields.length&&typeof deal.id==='string'&&deal.id.length<=600&&!/[\u0000-\u001f\u007f]/.test(deal.id))fields.push({label:'Price Deals listing',value:deal.id});
  return {fields,conflict};
}
