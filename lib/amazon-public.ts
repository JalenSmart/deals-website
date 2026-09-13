import {load} from "cheerio";
import {parseAmazonGridPage,discoverAmazonTargets,extractWidgets} from "./amazon-grid.js";
import {request,normalize,classify,validDeal,SourceError} from "./retailer-core";
import type {Deal} from "./catalog";
import type {CollectionBatch} from "./providers";

function parseFeatured(html:string):Deal[]{
  const $=load(html);const deals:Deal[]=[];
  $(".dcl-product-wrapper").each((_,element)=>{const card=$(element);const title=card.find(".dcl-product-label").text().trim();const path=card.find("a.dcl-product-link").attr("href");const asin=card.attr("data-csa-c-item-id")?.match(/amzn1\.asin\.([A-Z0-9]{10})/)?.[1]||path?.match(/\/dp\/([A-Z0-9]{10})/)?.[1];const price=Number(card.find(".dcl-product-price-new .a-offscreen").first().text().replace(/[^\d.]/g,""));const originalPrice=Number(card.find(".dcl-product-price-old .a-offscreen").first().text().replace(/[^\d.]/g,""));if(!title||!asin||!price||originalPrice<=price)return;deals.push(normalize({id:`amazon-${asin}`,source:"amazon",retailer:"Amazon",retailerId:"amazon",title,category:classify(title),price,originalPrice,image:card.find(".dcl-product-image-container img").attr("src")||"",url:`https://www.amazon.com/dp/${asin}`,availability:"unknown",condition:"unknown",reference:card.find(".dcl-product-old-price-label").text().trim()||"Amazon reference price",note:"Featured Amazon offer. Confirm the seller, stock and promotion eligibility at checkout."}));});
  if(!$(".dcl-product-wrapper").length)throw new Error("Amazon featured deals are unavailable to this scanner");return deals;
}

type Target={key:string;label:string;kind:string;url:string;departmentId?:string;next?:string|null;headAt?:number;depthAt?:number;fingerprint?:string;retryAt?:number;failures?:number;};
type State={version:1;tick:number;targets:Target[]};
const root:Target={key:"all",label:"All Amazon deals",kind:"general",url:"https://www.amazon.com/deals"};
function safeUrl(raw:string){try{const u=new URL(raw);return u.protocol==="https:"&&u.hostname==="www.amazon.com"&&!u.username&&!u.password&&!u.port&&u.pathname==="/deals"&&u.href.length<6000;}catch{return false;}}
export function amazonState(cursor?:string):State{
  try{const x=JSON.parse(cursor||"{}");if(x.version===1&&Array.isArray(x.targets)){
    const targets=x.targets.filter((t:any)=>typeof t.key==="string"&&typeof t.label==="string"&&safeUrl(t.url)&&(!t.next||safeUrl(t.next))).slice(0,200);
    if(targets.some((t:Target)=>t.key==="all"))return {version:1,tick:Number.isSafeInteger(x.tick)&&x.tick>=0?x.tick:0,targets};
  }}catch{}
  return {version:1,tick:0,targets:[{...root}]};
}
export function chooseAmazonTarget(state:State):{target:Target;depth:boolean}{
  const all=state.targets.find(t=>t.key==="all")!;
  const eligible=state.targets.filter(t=>!t.retryAt||t.retryAt<=Date.now());
  if(state.tick%5===0&&eligible.includes(all))return {target:all,depth:false};
  if(state.tick%5===1||state.tick%5===3){
    const next=eligible.filter(t=>t.next).sort((a,b)=>(a.depthAt||0)-(b.depthAt||0));
    if(next.length)return {target:next[0],depth:true};
  }
  const others=eligible.filter(t=>t.key!=="all").sort((a,b)=>(a.headAt||0)-(b.headAt||0));
  return {target:others[0]||eligible[0]||[...state.targets].sort((a,b)=>(a.retryAt||0)-(b.retryAt||0))[0],depth:false};
}
function skipTarget(state:State,target:Target,message:string):CollectionBatch{
  target.failures=(target.failures||0)+1;target.retryAt=Date.now()+Math.min(3600000,600000*2**Math.min(target.failures-1,3));target.headAt=Date.now();target.depthAt=Date.now();target.next=null;state.tick++;
  return {deals:[],snapshot:false,cursor:JSON.stringify(state),message:message+"; continuing other published categories"};
}
function invalidIds(observed:any[]):Set<string>{return new Set(observed.filter(p=>["EXPIRED","SOLD_OUT"].includes(p.dealState)||(p.endsAt&&Date.parse(p.endsAt)<=Date.now())).map(p=>p.id));}
function consistentFeatured(featured:Deal[],observed:any[],conflicts:string[]):Deal[]{
  const prices=new Map(observed.map(row=>[row.id,row.price]));
  const blocked=new Set(conflicts);
  return featured.filter(deal=>!blocked.has(deal.id)&&(!prices.has(deal.id)||prices.get(deal.id)===deal.price));
}
function mapGrid(row:any):Deal{
  const conditional=typeof row.conditionalPrice==="number"&&row.conditionalPrice>=0&&row.conditionalPrice<row.price;
  return normalize({...row,category:classify(row.title),reference:row.reference||"Amazon reference price",
    promotions:row.couponPromotion?[row.couponPromotion]:conditional?[{id:row.id+"-clip",code:null,label:"Clip the eligible Amazon coupon",type:"amount",value:Math.round((row.price-row.conditionalPrice)*100)/100,requirements:["Clip the coupon on Amazon before checkout.","The advertised coupon price may depend on your account, membership, seller and selected variant. Confirm eligibility and the final total at Amazon."],stackWith:[],...(row.endsAt?{expiresAt:row.endsAt}:{})}]:undefined});
}
export function parseAmazon(html:string):Deal[]{
  let featured:Deal[]=[];try{featured=parseFeatured(html);}catch{}
  let grid:Deal[]=[],invalid=new Set<string>();try{const batch=parseAmazonGridPage(html);grid=batch.deals.map(mapGrid);invalid=new Set([...invalidIds(batch.observed),...batch.withdraw]);featured=consistentFeatured(featured,batch.observed,batch.conflicts);}catch(error){if(!featured.length)throw error;}
  return [...new Map([...featured,...grid].map(d=>[d.id,d])).values()].filter(d=>!invalid.has(d.id)&&validDeal(d));
}
export async function amazonPublic(cursor?:string):Promise<CollectionBatch>{
  const state=amazonState(cursor),choice=chooseAmazonTarget(state),target=choice.target,url=choice.depth?target.next!:target.url;
  if(target.retryAt&&target.retryAt>Date.now())return {deals:[],snapshot:false,cursor:JSON.stringify(state),intervalMs:target.retryAt-Date.now(),message:"Published Amazon filters are cooling down before retry"};
  let html:string;try{html=await(await request(url)).text();}catch(error){if(error instanceof SourceError&&error.status===404)return skipTarget(state,target,"This published Amazon filter is no longer available");throw error;}
  if(/validateCaptcha|Robot Check|Enter the characters you see/i.test(html))throw new SourceError("Amazon requested a verification check; discovery paused",15*60000);
  let batch;try{batch=parseAmazonGridPage(html,url);}catch(error){
    if(target.key!=="all")return skipTarget(state,target,"Amazon changed this category page");
    let featured:Deal[]=[];try{featured=parseFeatured(html);}catch{}
    if(!featured.length&&state.targets.length===1)throw error;
    const skipped=skipTarget(state,target,"Amazon public product grid unavailable");
    return {...skipped,deals:featured,message:featured.length?"Featured cards available; continuing category discovery":skipped.message};
  }
  const widgets=extractWidgets(html);
  const bubble=new URL(target.url).searchParams.get("bubble-id");
  if((bubble&&!widgets.some(w=>w.initialBubbleId===bubble))||(target.departmentId&&!widgets.some(w=>w.productSearchResponse?.refinements?.some((r:any)=>r.id==="departments"&&r.options?.some((o:any)=>o.value===target.departmentId&&o.isSelected))))){
    return skipTarget(state,target,"Amazon did not confirm the requested category");
  }
  const seen=new Set(state.targets.map(t=>t.url));
  for(const candidate of discoverAmazonTargets(html)){
    if(!safeUrl(candidate.url)||seen.has(candidate.url)||state.targets.length>=200)continue;
    const u=new URL(candidate.url);u.searchParams.delete("promotionsSearchStartIndex");u.searchParams.delete("promotionsSearchPageSize");u.searchParams.delete("promotionsSearchLastSeenAsin");
    if(state.targets.some(t=>t.url===u.href))continue;
    state.targets.push({key:candidate.key,label:candidate.label.slice(0,160),kind:candidate.kind,url:u.href,...(candidate.departmentId?{departmentId:candidate.departmentId}:{})});seen.add(u.href);
  }
  target.retryAt=undefined;target.failures=0;
  const now=Date.now(),fingerprint=batch.pageFingerprint;
  const repeated=choice.depth&&fingerprint!==null&&fingerprint===target.fingerprint;
  if(choice.depth)target.depthAt=now;else target.headAt=now;
  // Revisit category heads independently without rewinding a useful deep-page cursor.
  if(choice.depth||!target.next){target.next=repeated?null:batch.cursor?.url||null;target.fingerprint=fingerprint??undefined;}
  state.tick++;
  let featured:Deal[]=[];if(target.key==="all"&&!choice.depth){try{featured=parseFeatured(html);}catch{}}
  const invalid=new Set([...invalidIds(batch.observed),...batch.withdraw]),grid=batch.deals.map(mapGrid),deals=[...new Map([...consistentFeatured(featured,batch.observed,batch.conflicts),...grid].map(d=>[d.id,d])).values()].filter(d=>!invalid.has(d.id)&&validDeal(d));
  return {deals,withdraw:[...invalid],snapshot:false,cursor:JSON.stringify(state),
    message:`${target.label} · ${choice.depth?"paged discovery":"fresh listing"} · ${batch.observed.length} products observed · ${state.targets.length} published filters queued · checkout availability unverified`};
}
