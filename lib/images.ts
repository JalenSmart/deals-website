import type {Deal} from "./catalog";
export function imageCandidates(deal:Pick<Deal,"image"|"imageFallbacks">){
  const original=deal.image;let larger=original;
  try{const url=new URL(original);if(["m.media-amazon.com","images-na.ssl-images-amazon.com"].includes(url.hostname)){url.pathname=url.pathname.replace(/\._[A-Z0-9_,]+_\.(jpg|png|webp)$/i,".$1");larger=url.href;}else if(url.hostname==="www.ikea.com"&&url.pathname.startsWith("/us/en/images/products/")){url.searchParams.delete("f");larger=url.href;}else if(url.hostname.endsWith(".gap.com")&&url.pathname.includes("/webcontent/")){url.search="";larger=url.href;}else if(/^i\d+\.walmartimages\.com$/.test(url.hostname)){for(const key of ["odnWidth","odnHeight","odnBg"])url.searchParams.delete(key);larger=url.href;}else if(url.hostname==="www.rei.com"&&/^\/media\/product\/\d+$/.test(url.pathname)){url.searchParams.set("size","2000");larger=url.href;}}catch{}
  return [...new Set([larger,original,...deal.imageFallbacks||[]])].filter(Boolean);
}
