import {load} from 'cheerio';

export function safeEbayImage(value){
  if(typeof value!=='string'||value.length>2048||/[\\\u0000-\u0020\u007f]/u.test(value))return null;
  try{
    const url=new URL(value);
    if(url.protocol!=='https:'||url.hostname!=='i.ebayimg.com'||url.port||url.username||url.password||url.search||url.hash||!/^\/images\/g\/[A-Za-z0-9_~-]+\/s-l[1-9]\d{0,3}\.(?:jpg|jpeg|png|webp)$/i.test(url.pathname))return null;
    return url.href;
  }catch{return null;}
}

export function ebayCardImages(html){
  const dom=load(html),images=new Map();
  for(const card of dom('.dne-itemtile[data-listing-id]').toArray()){
    const id=dom(card).attr('data-listing-id');if(!/^[1-9]\d{8,19}$/.test(id||''))continue;
    const found=dom(card).find('.dne-itemtile-imagewrapper img').toArray().flatMap(node=>[
      safeEbayImage(dom(node).attr('data-config-src')),
      safeEbayImage(dom(node).attr('src')),
    ]).filter(Boolean);
    images.set(id,[...new Set([...(images.get(id)||[]),...found])]);
  }
  return images;
}
