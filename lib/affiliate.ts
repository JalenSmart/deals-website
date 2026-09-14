import type {Deal} from "./catalog";
import {safeWebUrl} from "./security";
const hosts:Record<string,string[]>={aldi:["www.aldi.us"],lidl:["www.lidl.com"],ebay:['www.ebay.com'],steam:["store.steampowered.com"],cheapshark:["www.cheapshark.com","cheapshark.com"],gamerpower:["www.gamerpower.com","gamerpower.com"],newegg:["www.newegg.com","newegg.com"],nike:["www.nike.com","nike.com"],oldnavy:["oldnavy.gap.com"],amazon:["www.amazon.com","amazon.com"],ulta:["www.ulta.com","ulta.com"],bestbuy:["www.bestbuy.com","bestbuy.com"],carters:["www.carters.com","carters.com"],rei:["www.rei.com","rei.com"],walmart:["www.walmart.com","walmart.com"],homedepot:["www.homedepot.com","homedepot.com"],lowes:["www.lowes.com","lowes.com"],ikea:["www.ikea.com","ikea.com"],samsclub:["www.samsclub.com","samsclub.com"],costco:["www.costco.com","costco.com"],microcenter:["www.microcenter.com","microcenter.com"],target:["www.target.com","target.com"],woot:["www.woot.com","electronics.woot.com","home.woot.com","computers.woot.com","tools.woot.com","sports.woot.com","shirt.woot.com","sellout.woot.com"],bhphoto:["www.bhphotovideo.com","bhphotovideo.com"],adorama:["www.adorama.com","adorama.com"]};
export function outbound(deal:Deal,templates:string|undefined){
  if(/^dealnews-[a-z0-9]+$/.test(deal.source)){
    const url=safeWebUrl(deal.url);
    return url&&!url.port&&url.hostname==='www.dealnews.com'&&!/[\s\\\u0000-\u001f\u007f]/.test(deal.url)?deal.url:null;
  }
  const original=safeWebUrl(deal.url);if(!original||original.port||!(hosts[deal.source]?.includes(original.hostname)||(deal.source==="bestbuy"&&original.hostname==="api.bestbuy.com"&&original.pathname.startsWith("/click/"))))return null;
  let mapped:Record<string,unknown>={};try{const parsed=JSON.parse(templates||"{}");if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed))mapped=parsed;}catch{}
  const template=mapped[deal.retailerId];if(typeof template!=="string"||!template||deal.source==="cheapshark")return original.href;
  const asin=original.pathname.match(/\/dp\/([A-Z0-9]{10})/)?.[1]||"";
  const replaced=template.replaceAll("{url}",encodeURIComponent(original.href)).replaceAll("{asin}",asin);
  if(/[{}]/.test(replaced))return original.href;
  return safeWebUrl(replaced)?.href||original.href;
}
