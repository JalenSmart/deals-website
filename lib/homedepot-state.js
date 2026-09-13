const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const scalar=value=>typeof value==='string'&&/^[1-9]\d{0,19}$/.test(value)?value:null;
const money=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<1000000&&Math.abs(value*100-Math.round(value*100))<1e-6;
const populated=value=>Array.isArray(value)?value.some(populated):record(value)?Object.entries(value).some(([key,child])=>key!=='__typename'&&populated(child)):value!==null&&value!==undefined&&value!==false&&value!=='';
function productUrl(value,id){
 if(typeof value!=='string'||/[\\\u0000-\u0020]/.test(value))return null;
 try{const url=new URL(value,'https://www.homedepot.com');if(url.origin!=='https://www.homedepot.com'||url.username||url.password||url.port||!/^\/p\/[^/]+\/([1-9]\d{0,19})\/?$/.test(url.pathname)||url.pathname.match(/\/([1-9]\d{0,19})\/?$/)?.[1]!==id)return null;url.search='';url.hash='';return url.href;}catch{return null;}
}
function pricingContext(key){
 try{const match=key.match(/^pricing\((.*)\)$/);if(!match)return null;const context=JSON.parse(match[1]);if(!record(context)||Object.keys(context).some(field=>!['storeId','isBrandPricingPolicyCompliant'].includes(field))||context.isBrandPricingPolicyCompliant!==undefined&&typeof context.isBrandPricingPolicyCompliant!=='boolean')return null;const storeId=context.storeId;if(storeId!==null&&storeId!==undefined&&(typeof storeId!=='string'||!/^\d{1,10}$/.test(storeId)))return null;return {storeId:storeId||undefined,policyCompliant:context.isBrandPricingPolicyCompliant};}catch{return null;}
}
function candidate(product){
 const id=scalar(product.itemId),identifiers=product.identifiers;
 if(!id||!record(identifiers)||identifiers.itemId!==undefined&&identifiers.itemId!==id)return null;
 const url=productUrl(identifiers.canonicalUrl,id);
 if(!url||typeof identifiers.productLabel!=='string'||!identifiers.productLabel.trim()||identifiers.productLabel.length>900||/[\u0000-\u001f\u007f]/.test(identifiers.productLabel))return null;
 if(identifiers.brandName!=null&&(typeof identifiers.brandName!=='string'||identifiers.brandName.length>80||/[\u0000-\u001f\u007f]/.test(identifiers.brandName)))return null;
 const entries=Object.entries(product).filter(([key])=>key.startsWith('pricing('));
 if(entries.length!==1)return null;
 const [key,pricing]=entries[0],context=pricingContext(key);
 if(!context||!record(pricing)||!money(pricing.value)||!money(pricing.original))return null;
 if(product.info?.hidePrice||pricing.mapDetail||pricing.alternatePriceDisplay||pricing.preferredPriceFlag)return null;
 if(product.bundleFlag||populated(product.info?.wasMaxPriceRange)||populated(product.info?.wasMinPriceRange)||populated(pricing.conditionalPromotions)||populated(pricing.promotion?.dates)||populated(pricing.specialBuy))return null;
 if(pricing.unitOfMeasure!=null&&pricing.unitOfMeasure!=='each')return null;
 if(product.availabilityType?.discontinued)return null;
 const title=[identifiers.brandName,identifiers.productLabel].filter(Boolean).join(' ').trim();
 return {id,url,title,price:pricing.value,originalPrice:pricing.original,storeId:context.storeId,context,product};
}
export function parseHomeDepotState(state){
 if(!record(state))throw new Error('Home Depot product state unavailable');
 const products=Object.values(state).filter(value=>record(value)&&value.__typename==='BaseProduct');
 if(!products.length||products.length>2000)throw new Error('Home Depot priced product state unavailable');
 const groups=new Map();
 for(const product of products){const id=scalar(product.itemId);if(!id)continue;const group=groups.get(id)||[];group.push(candidate(product));groups.set(id,group);}
 const deals=[];
 for(const [id,group] of groups){
  if(group.some(row=>!row))continue;
  const fingerprints=group.map(row=>JSON.stringify([row.url,row.title,row.price,row.originalPrice,row.context,row.product.availabilityType??null,row.product.info?.quantityLimit??null]));
  if(new Set(fingerprints).size!==1)continue;
  const row=group[0];if(row.originalPrice<=row.price)continue;
  const {product}=row,images=Array.isArray(product.media?.images)?product.media.images:[];
  const primary=images.find(image=>image?.subType==='PRIMARY')||images[0];
  const size=Array.isArray(primary?.sizes)?primary.sizes.includes('600')?'600':primary.sizes[0]:null;
  const image=typeof primary?.url==='string'&&typeof size==='string'?primary.url.replace('<SIZE>',size):'';
  const limit=product.info?.quantityLimit;
  deals.push({id:`homedepot-${id}`,source:'homedepot',retailer:'The Home Depot',retailerId:'homedepot',title:row.title,price:row.price,originalPrice:row.originalPrice,currency:'USD',image,url:row.url,availability:'unknown',condition:'unknown',reference:'Home Depot listed original price',coupon:null,productIdentity:{itemId:id},note:`Featured daily-deal price for source store ${row.storeId||'unspecified'}. ${Number.isSafeInteger(limit)&&limit>0?`Limit ${limit} per order. `:''}Purchase availability, local pricing and stock must be confirmed at the store.`,sourceStoreId:row.storeId});
 }
 return {deals,snapshot:false,coverage:'Only exact products with one unambiguous price context embedded on Daily Deals; other IDs are discovery hints',productCount:products.length};
}
