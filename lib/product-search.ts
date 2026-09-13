type SearchableDeal = {id:string;retailerId:string;url:string;productIdentity?:{itemId:string}};
const scalar = /^[a-z0-9][a-z0-9._:-]{0,199}$/i;
const hosts:Record<string,string> = {'amazon.com':'amazon','walmart.com':'walmart','bestbuy.com':'bestbuy','homedepot.com':'homedepot','lowes.com':'lowes'};

/** Resolve product identity locally; this never requests a retailer URL. */
export function productLinkKey(raw:string):string|null {
  if(raw.length>4096||/[\u0000-\u0020\u007f\\]/.test(raw)||!/^https:\/\/[a-z.]+(?:[/?#]|$)/i.test(raw))return null;
  let url:URL;
  try {url=new URL(raw);}catch{return null;}
  if(url.protocol!=='https:'||url.username||url.password||url.port||/%(?:2f|5c|00)/i.test(url.pathname))return null;
  const host=url.hostname.replace(/^www\./,''),retailer=hosts[host];
  if(!retailer)return null;
  try{decodeURI(raw);}catch{return null;}
  const path=url.pathname;
  let item:string|undefined;
  if(retailer==='amazon')item=path.match(/^\/(?:[^/]+\/)?dp\/([a-z0-9]{10})(?:\/|$)/i)?.[1]||path.match(/^\/gp\/product\/([a-z0-9]{10})(?:\/|$)/i)?.[1];
  if(retailer==='walmart')item=path.match(/^\/ip\/(?:[^/]+\/)?(\d{1,40})\/?$/)?.[1];
  if(retailer==='bestbuy'){
    item=path.match(/^\/site\/(?:[^/]+\/)?(\d{1,40})\.p\/?$/)?.[1]||path.match(/^\/product\/(?:[^/]+\/){1,2}sku\/(\d{1,40})\/?$/)?.[1];
    const sku=url.searchParams.getAll('skuId');if(sku.length>1||(sku.length===1&&sku[0]!==item))return null;
  }
  if(retailer==='homedepot')item=path.match(/^\/p\/(?:[^/]+\/)?(\d{1,40})\/?$/)?.[1];
  if(retailer==='lowes')item=path.match(/^\/pd\/(?:[^/]+\/)?(\d{1,40})\/?$/)?.[1];
  return item?`${retailer}:${item.toLowerCase()}`:null;
}

export function productSearchKeys(deal:SearchableDeal):readonly string[] {
  const keys=new Set<string>();
  if(scalar.test(deal.id))keys.add(`record|${deal.id.toLowerCase()}`);
  const linked=productLinkKey(deal.url);
  const item=deal.productIdentity?.itemId;
  if(item!==undefined&&(typeof item!=='string'||!scalar.test(item)))return Object.freeze([...keys]);
  const linkedItem=linked?.slice(linked.indexOf(':')+1);
  const recordItem=deal.id.startsWith(`${deal.retailerId}-`)?deal.id.slice(deal.retailerId.length+1):'';
  const knownRecord=deal.retailerId==='amazon'?/^[a-z0-9]{10}$/i.test(recordItem):Object.values(hosts).includes(deal.retailerId)&&/^\d{1,40}$/.test(recordItem);
  const candidates=[...(linkedItem?[linkedItem]:[]),...(item&&scalar.test(item)?[item.toLowerCase()]:[]),...(knownRecord?[recordItem.toLowerCase()]:[])];
  if((linked&&!linked.startsWith(`${deal.retailerId}:`))||new Set(candidates).size>1)return Object.freeze([...keys]);
  const observed=candidates[0];
  if(observed){keys.add(`item|${observed}`);keys.add(`product|${deal.retailerId}|${observed}`);}
  return Object.freeze([...keys]);
}

export function productSearchNeedle(query:string):readonly string[] {
  const trimmed=query.trim();
  const link=productLinkKey(trimmed);
  if(link)return [`product|${link.replace(':','|')}`];
  if(!scalar.test(trimmed))return [];
  const lower=trimmed.toLowerCase(),qualified=lower.match(/^([a-z][a-z0-9-]{0,63}):(.+)$/);
  return qualified?[`product|${qualified[1]}|${qualified[2]}`]:[`record|${lower}`,`item|${lower}`];
}
