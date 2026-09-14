export const ALDI_PRICE_DROPS='https://www.aldi.us/store/aldi/pages/price-drops';
export const LIDL_DISCOVERY='https://www.lidl.com/c/lidl-plus/';
export const GROCERY_INTERVAL_MS=600000,GROCERY_TTL_MS=1800000;
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const cents=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<1000000&&Math.abs(Math.round(v*100)-v*100)<0.000001?Math.round(v*100):null;
const dollar=s=>typeof s==='string'&&/^\$\d{1,6}(?:\.\d{2})?$/.test(s)?cents(Number(s.slice(1))):null;
const iso=t=>new Date(t).toISOString();
const SHA256_K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
const rotate=(x,n)=>(x>>>n)|(x<<(32-n));
// Synchronous SHA-256 keeps the injected parser portable across Node and Workers.
function sha256Text(text){
 const input=new TextEncoder().encode(text),bytes=new Uint8Array(Math.ceil((input.length+9)/64)*64);bytes.set(input);bytes[input.length]=128;
 new DataView(bytes.buffer).setUint32(bytes.length-4,input.length*8,false);
 const hash=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19],w=new Uint32Array(64),view=new DataView(bytes.buffer);
 for(let offset=0;offset<bytes.length;offset+=64){
  for(let i=0;i<16;i++)w[i]=view.getUint32(offset+4*i,false);
  for(let i=16;i<64;i++){const x=w[i-15],y=w[i-2];w[i]=(w[i-16]+(rotate(x,7)^rotate(x,18)^(x>>>3))+w[i-7]+(rotate(y,17)^rotate(y,19)^(y>>>10)))>>>0;}
  let [a,b,c,d,e,f,g,h]=hash;
  for(let i=0;i<64;i++){const t1=(h+(rotate(e,6)^rotate(e,11)^rotate(e,25))+((e&f)^(~e&g))+SHA256_K[i]+w[i])>>>0,t2=((rotate(a,2)^rotate(a,13)^rotate(a,22))+((a&b)^(a&c)^(b&c)))>>>0;h=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;}
  const next=[a,b,c,d,e,f,g,h];for(let i=0;i<8;i++)hash[i]=(hash[i]+next[i])>>>0;
 }
 return hash.map(word=>word.toString(16).padStart(8,'0')).join('');
}
export function lidlRegionDigest(regionIds){
 if(!Array.isArray(regionIds)||!regionIds.length||regionIds.length>1000||regionIds.some(id=>typeof id!=='string'||!/^\d{1,12}$/.test(id)))throw new Error('Invalid Lidl region identity');
 return sha256Text([...new Set(regionIds)].sort().join(','));
}
const normalizeBasis=value=>typeof value==='string'?value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ').replace(/\.$/,''):'';
const unitBasis=value=>normalizeBasis(value.replace(/\$\s*\d+(?:[,.]\d+)*/g,''));
function safeUrl(raw,host,base=`https://${host}`){try{if(typeof raw!=='string'||/[\s\\\u0000-\u001f]/.test(raw))return null;const u=new URL(raw,base);return u.protocol==='https:'&&u.hostname===host&&!u.username&&!u.password&&!u.port?u.href:null;}catch{return null;}}
function boundedHtml(html,now){if(typeof html!=='string'||html.length>6000000||!Number.isSafeInteger(now))throw new Error('Invalid source input');}
export function createGroceryPublicParsers(load){
 function parseAldi(html,{now=Date.now(),sourceUrl=ALDI_PRICE_DROPS}={}){
  boundedHtml(html,now);if(sourceUrl!==ALDI_PRICE_DROPS)throw new Error('Unexpected ALDI source');
  const $=load(html),script=$('script#node-apollo-state');if(script.length!==1)throw new Error('ALDI public state unavailable');
  let state;try{state=JSON.parse(decodeURIComponent(script.text()));}catch{throw new Error('Invalid ALDI public state');}
  if(!object(state.Items)||!object(state.ItemPricesQuery))throw new Error('ALDI item/price data unavailable');
  const prices=new Map(),conflicts=new Set(),rows=new Map(),rejected=[],observedIds=new Set();
  if(Object.keys(state.Items).length>300||Object.keys(state.ItemPricesQuery).length>300)throw new Error('ALDI source bounds exceeded');
  for(const [key,response]of Object.entries(state.ItemPricesQuery)){
   let context;try{context=JSON.parse(key);}catch{continue;}
   for(const p of response.itemPrices||[]){if(!Array.isArray(context.ids)||!context.ids.includes(p.itemId))continue;const k=JSON.stringify([p.itemId,context.postalCode,context.shopId,context.zoneId??null]);const signature=JSON.stringify(p.viewSection);if(prices.has(k)&&prices.get(k).signature!==signature)conflicts.add(k);else prices.set(k,{price:p,signature});}
  }
  for(const [key,response]of Object.entries(state.Items)){
   let context;try{context=JSON.parse(key);}catch{continue;}
   if(!/^\d{5}$/.test(context.postalCode)||!/^\d+$/.test(context.shopId)||!Array.isArray(context.ids))continue;
   for(const p of response.items||[]){
    let rowId=null;const reject=reason=>{rejected.push({id:p.id,reason});if(rowId){rows.delete(rowId);conflicts.add(rowId);}};const match=/^items_(\d+)-(\d+)$/.exec(p.id||'');
    if(!match||!context.ids.includes(p.id)||String(p.productId)!==match[2]||typeof p.name!=='string'||!p.name.trim()||p.name.length>600){reject('identity');continue;}
    const shops=Object.values(state.ShopCollectionScoped||{}).flatMap(v=>v?.shopCollection?.shops||[]);
    const shop=shops.find(s=>s.id===context.shopId&&s.retailerId==='12'&&s.retailerLocationId===match[1]);
    if(!shop||!['delivery','pickup','instore'].includes(shop.serviceType)){reject('shop-context');continue;}
    const priceKey=JSON.stringify([p.id,context.postalCode,context.shopId,context.zoneId??null]),priceRow=prices.get(priceKey)?.price;
    if(!priceRow||priceRow.itemId!==p.id){reject('price-context');continue;}
    const card=priceRow.viewSection?.itemCard,current=dollar(card?.priceString),regular=dollar(card?.plainFullPriceString);
    const size=typeof p.size==='string'?p.size.trim():null;
    if(!size||size.length>150||!object(p.quantityAttributes)||typeof card?.pricingUnitString!=='string'){reject('missing-price-basis');continue;}
    const priceBasis={size:normalizeBasis(size),quantityType:p.quantityAttributes.quantityType,pricingUnit:normalizeBasis(card.pricingUnitString),secondaryUnit:normalizeBasis(card.pricingUnitSecondaryString),minimum:p.quantityAttributes.min??null,increment:p.quantityAttributes.increment??null};
    const basisDigest=sha256Text(JSON.stringify(priceBasis)),id=`aldi-${match[1]}-${match[2]}-${shop.serviceType}-${basisDigest}`;rowId=id;observedIds.add(id);
    if(conflicts.has(priceKey)){reject('price-context');continue;}
    if(current===null||regular===null||current>=regular||p.price?.viewSection?.itemCard?.priceString!==card.priceString){reject('no-unambiguous-markdown');continue;}
    if(p.availability?.available!==true||p.availability?.isUpcomingProduct===true||p.quantityAttributes?.quantityType!=='each'||Number(p.quantityAttributes?.min)>1){reject('availability-or-unit');continue;}
    if(priceRow.viewSection?.itemPromotions?.length||card.loyaltyPriceStringFormatted||card.nonLoyaltyPriceStringFormatted){reject('conditional-price');continue;}
    // The retailer supplies evergreenUrl handles; this exact public product route is evidenced by its indexed product pages.
    const handle=p.evergreenUrl;if(typeof handle!=='string'||!new RegExp('^'+match[2]+'-[a-z0-9-]+$').test(handle)){reject('product-url');continue;}
    const canonical=p.productCanonicalUrl?.canonicalUrl;const url=safeUrl(canonical||`/store/aldi/products/${handle}`,'www.aldi.us');
    if(!url||!new URL(url).pathname.startsWith(`/store/aldi/products/${match[2]}-`)){reject('product-url');continue;}
    const loc=Object.values(state.GetRetailerLocationAddress||{}).map(v=>v.retailerLocation).find(v=>v?.id===match[1]);
    const address=loc?.viewSection?.address?.lineTwoString||'';const cityState=/^(.+),\s*([A-Z]{2})\s+(\d{5})$/.exec(address);
    const sourceLocation={postalCode:context.postalCode,storeId:match[1],...(cityState&&cityState[3]===context.postalCode?{city:cityState[1],state:cityState[2]}:{})};
    const deal={id,source:'aldi',retailer:'ALDI',retailerId:'aldi',title:p.name.trim()+(size?` · ${size}`:''),category:/soap|body wash|shampoo/i.test(p.name)?'health':'grocery',price:current/100,originalPrice:regular/100,priceUnit:size+' package',currency:'USD',condition:'new',availability:'unknown',url,image:safeUrl(p.viewSection?.itemImage?.url,'d2lnr5mha7bycj.cloudfront.net')||'',firstSeen:iso(now),lastChecked:iso(now),endsAt:null,availableAt:null,reference:'ALDI displayed original price',priceContext:'source-location',sourceLocation,coupon:null,note:`ALDI ${shop.serviceType} listing for source ZIP ${context.postalCode}, location ${match[1]}. Displayed delivery item prices exclude any applicable delivery or service fees. This is not confirmation of nearby shelf stock. No offer end date supplied.`,sourceEvidence:{kind:'official-public-listing',sourceUrl,observedAt:iso(now),productId:match[2],size,priceBasis,serviceType:shop.serviceType,shopId:context.shopId,canonicalUrlProvided:!!canonical,expiry:null}};
    if(rows.has(id)&&JSON.stringify(rows.get(id))!==JSON.stringify(deal)){rows.delete(id);conflicts.add(id);}else if(!conflicts.has(id))rows.set(id,deal);
   }
  }
  return {deals:[...rows.values()],withdraw:[...observedIds].filter(id=>!rows.has(id)),rejected,snapshot:false,observedAt:iso(now),sourceUrl};
 }
 function discoverLidlPages(html){
  boundedHtml(html,Date.now());const $=load(html);return [...new Set($('a[href]').toArray().map(e=>safeUrl($(e).attr('href'),'www.lidl.com')).filter(url=>url&&/^\/c\/aw\d{2}-(?:fresh-deals|lidl-plus-deals|weekend-deals|weekend-super-sale)\/a\d+$/.test(new URL(url).pathname)))];
 }
 function parseLidl(html,{now=Date.now(),sourceUrl=''}={}){
  boundedHtml(html,now);const safeSource=safeUrl(sourceUrl,'www.lidl.com');if(!safeSource||!/^\/c\/aw\d{2}-[a-z0-9-]+\/a\d+$/.test(new URL(safeSource).pathname))throw new Error('Unexpected Lidl source');
  const $=load(html),nodes=$('[data-grid-data]');if(!nodes.length)throw new Error('Lidl product data unavailable');if(nodes.length>200)throw new Error('Lidl product bounds exceeded');
  const rows=new Map(),conflicts=new Set(),rejected=[],observedIds=new Set();
  for(const node of nodes.toArray()){
   let p;try{p=JSON.parse($(node).attr('data-grid-data'));}catch{rejected.push({reason:'invalid-product-json'});continue;}
   if(!Number.isSafeInteger(p.productId)||typeof p.title!=='string'||!p.title.trim()||p.title.length>600||p.preventSelling||!p.store||!object(p.regionsPrices)||!object(p.regionsV2)){rejected.push({id:p.productId,reason:'identity-or-store-context'});continue;}
   const url=safeUrl(p.canonicalUrl,'www.lidl.com');if(!url||!new URL(url).pathname.endsWith(`/p${p.productId}`)){rejected.push({id:p.productId,reason:'product-url'});continue;}
   for(const [groupId,group]of Object.entries(p.regionsPrices)){
    if(!/^\d+$/.test(groupId))continue;
    const regionIds=Object.entries(p.regionsV2).filter(([id,r])=>/^\d{1,12}$/.test(id)&&String(r.regionPriceId)===groupId&&r.status==='ONLINE').map(([id])=>id).sort();if(!regionIds.length||regionIds.length>1000)continue;
    const regionDigest=lidlRegionDigest(regionIds);
    // Future-price arrays are deliberately excluded. Current tiers still require valid source timestamps.
    for(const [tier,price]of [['regular',group.currentPrice],['lidl-plus',group.currentLidlPlusPrice?.price]]){
     if(!object(price))continue;const current=cents(price.price),old=cents(price.oldPrice??price.discount?.deletedPrice),start=Date.parse(price.startDate),end=Date.parse(price.endDateExclusive||price.endDate);
     if(!Number.isFinite(start)||!Number.isFinite(end)||start>now||end<=now||end<=start){rejected.push({id:p.productId,groupId,tier,reason:'inactive-price'});continue;}
     const unit=price.basePrice?.text,pack=price.packaging?.text;if(typeof unit!=='string'||!unit.trim()||unit.length>150||(pack!=null&&(typeof pack!=='string'||pack.length>150))){rejected.push({id:p.productId,groupId,tier,reason:'missing-price-unit'});continue;}
     const weightUnit=unit.match(/\bper\s+(lb|kg)\b/i)?.[1],byWeight=!!weightUnit&&!pack;
     const priceBasis={unit:unitBasis(unit),pack:normalizeBasis(pack),byWeight};
     const identityDigest=sha256Text(JSON.stringify({regionDigest,priceBasis})),id=`lidl-${p.productId}-${identityDigest}-${tier}`;
     const invalidate=reason=>{rejected.push({id:p.productId,groupId,tier,reason});rows.delete(id);conflicts.add(id);};
     // Missing, future and expired tiers on another weekly page cannot invalidate a live campaign.
     // An active observed tier can invalidate its previous markdown for the same region and unit basis.
     if(current!==null&&price.currencyCode==='USD')observedIds.add(id);
     if(price.oldPrice!==undefined&&price.discount?.deletedPrice!==undefined&&cents(price.oldPrice)!==cents(price.discount.deletedPrice)){invalidate('conflicting-reference-price');continue;}
     if(current===null||old===null||current>=old||price.currencyCode!=='USD'||price.variantsHaveDifferentPrices||price.discount?.showFrom||price.discount?.showUpTo){invalidate('no-unambiguous-markdown');continue;}
     const category=/Flowers|Plants/i.test(p.keyfacts?.wonCategoryPrimary||'')?'garden':'grocery';
     const deal={id,source:'lidl',retailer:'Lidl',retailerId:'lidl',title:p.title.trim()+(pack?` · ${pack}`:byWeight?` · per ${weightUnit}.`:'')+(tier==='lidl-plus'?' · Lidl Plus':''),category,price:current/100,originalPrice:old/100,priceUnit:byWeight?'per '+weightUnit:pack||unitBasis(unit)||'per item',currency:'USD',condition:'new',availability:'unknown',membershipRequired:tier==='lidl-plus',url,image:safeUrl(p.image,'www.lidl.com')||safeUrl(p.imageList_V1?.[0]?.image,'www.lidl.com')||'',firstSeen:iso(now),lastChecked:iso(now),endsAt:iso(end),availableAt:iso(start),reference:tier==='lidl-plus'?'Lidl displayed nonmember price':'Lidl displayed original price',priceContext:'source-location',coupon:tier==='lidl-plus'?'Lidl Plus membership required':null,note:`${tier==='lidl-plus'?'Lidl Plus member offer. ':''}In-store advertised price; ${unit.replace(/\.$/,'')}${pack?` · ${pack}`:''}. Applies only to listed source regions; nearby store stock is unverified.`,sourceEvidence:{kind:'official-public-advertisement',sourceUrl:safeSource,observedAt:iso(now),productId:String(p.productId),priceGroupId:groupId,regionIds,regionDigest,priceBasis,membershipRequired:tier==='lidl-plus',priceUnitText:unit,packageSize:pack||null,priceIsPerWeight:byWeight,sourceRenderedAt:Number.isSafeInteger(p.renderedTs)?iso(p.renderedTs*1000):null,startsAt:iso(start),endsAt:iso(end)}};
     if(rows.has(id)&&JSON.stringify(rows.get(id))!==JSON.stringify(deal)){rows.delete(id);conflicts.add(id);}else if(!conflicts.has(id))rows.set(id,deal);
    }
   }
  }
  if(rows.size>300)throw new Error('Lidl price bounds exceeded');
  return {deals:[...rows.values()],withdraw:[...observedIds].filter(id=>!rows.has(id)),rejected,snapshot:false,observedAt:iso(now),sourceUrl:safeSource};
 }
 return {parseAldi,parseLidl,discoverLidlPages};
}
