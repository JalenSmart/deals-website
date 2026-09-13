type ImageInput={image:string;imageFallbacks?:string[]};
const MAX_URL_LENGTH=4096;
const MAX_FALLBACKS=4;

function imageUrl(value:unknown):URL|null{
  if(typeof value!=='string'||!value||value.length>MAX_URL_LENGTH||/[\\\u0000-\u0020\u007f]/.test(value))return null;
  try{const url=new URL(value.startsWith('//')?'https:'+value:value);return url.protocol==='https:'&&!url.username&&!url.password&&!url.port?url:null;}catch{return null;}
}
function largerImage(original:URL):string{
  const url=new URL(original.href);
  if(['m.media-amazon.com','images-na.ssl-images-amazon.com'].includes(url.hostname)&&url.pathname.startsWith('/images/I/')){
    url.pathname=url.pathname.replace(/\._[A-Z0-9_,]+_\.(jpg|jpeg|png|webp)$/i,'.$1');
  }else if(url.hostname==='www.ikea.com'&&url.pathname.startsWith('/us/en/images/products/')){
    url.searchParams.delete('f');
  }else if((url.hostname==='gap.com'||url.hostname.endsWith('.gap.com'))&&url.pathname.startsWith('/webcontent/')){
    // The observed source uses ?q=h&w=480. Preserve quality and unrelated parameters.
    for(const key of ['w','h'])url.searchParams.delete(key);
  }else if(/^i\d+\.walmartimages\.com$/.test(url.hostname)){
    // Background/format/variant parameters are not size limits.
    for(const key of ['odnWidth','odnHeight'])url.searchParams.delete(key);
  }else if(url.hostname==='www.rei.com'&&/^\/media\/product\/\d+$/.test(url.pathname)){
    url.searchParams.set('size','2000');
  }
  return url.href;
}

/** Prefer an uncapped version of the same asset; always retain the published URL fallback. */
export function imageCandidates(deal:ImageInput):string[]{
  const candidates:string[]=[];
  const raw=[deal.image,...(Array.isArray(deal.imageFallbacks)?deal.imageFallbacks.slice(0,MAX_FALLBACKS):[])];
  for(const value of raw){const url=imageUrl(value);if(!url)continue;for(const candidate of [largerImage(url),url.href])if(!candidates.includes(candidate))candidates.push(candidate);}
  return candidates;
}
