import {load} from "cheerio";
export function extractWidgets(html){const $=load(html),out=[];for(const el of $('script').toArray()){const t=$(el).html()||'';const re=/\.mountWidget\(\s*(['"])[^'"]+\1\s*,\s*/g;for(const m of t.matchAll(re)){let start=m.index+m[0].length,depth=0,quoted=false,escaped=false;if(t[start]!=='{')continue;for(let i=start;i<t.length;i++){const c=t[i];if(quoted){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')quoted=false;}else if(c==='"')quoted=true;else if(c==='{')depth++;else if(c==='}'&&--depth===0){try{const v=JSON.parse(t.slice(start,i+1));if(v?.productSearchResponse)out.push(v);}catch{}break;}}}}return out;}

const ASIN=/^[A-Z0-9]{10}$/;
const cents=v=>typeof v==='string'&&/^\d+(?:\.\d{1,2})?$/.test(v)?Math.round(Number(v)*100):null;
export function parseAmazonGridPage(html,sourceUrl='https://www.amazon.com/deals'){
 if(typeof html!=='string'||html.length>2_000_000)throw new Error('Amazon listing exceeds parser bound');
 const widgets=extractWidgets(html);if(!widgets.length)throw new Error('Amazon product grid unavailable');
 const observed=new Map(),deals=new Map(),rawAsins=new Set(),withdraw=new Set(),conflicts=new Set();let cursor=null;
 for(const w of widgets){if(w.currencyIsoCode!=='USD'||w.site!=='amazon.com')continue;const products=w.productSearchResponse?.products;if(!Array.isArray(products))continue;
 // Fingerprint source identities before price/title filtering; distinct unpriced pages must still advance.
 for(const p of products.slice(0,100))if(p&&ASIN.test(p.asin||''))rawAsins.add(p.asin);
 for(const p of products.slice(0,100)){if(!p||!ASIN.test(p.asin||''))continue;
 let url;try{url=new URL(p.link,'https://www.amazon.com');}catch{continue;}if(url.hostname!=='www.amazon.com'||url.protocol!=='https:'||url.port||url.username||url.password||url.pathname.match(/\/dp\/([A-Z0-9]{10})(?:\/|$)/)?.[1]!==p.asin)continue;
 const messages=Array.isArray(p.dealBadge?.messaging?.content?.fragments)?p.dealBadge.messaging.content.fragments.filter(f=>f&&typeof f==='object'):[],ends=messages.map(f=>f.countdownTimer?.targetTime).find(v=>typeof v==='string'&&Number.isFinite(Date.parse(v)));
 // A trusted identity and explicit expiry remain evidence when the price disappears.
 if(['EXPIRED','SOLD_OUT'].includes(p.dealDetails?.state)||(ends&&Date.parse(ends)<=Date.now()))withdraw.add('amazon-'+p.asin);
 // An unsupported state withholds this response; it does not prove a saved offer ended.
 if(p.dealDetails?.state&&p.dealDetails.state!=='AVAILABLE'&&!['EXPIRED','SOLD_OUT'].includes(p.dealDetails.state))conflicts.add('amazon-'+p.asin);
 if(typeof p.title!=='string'||!p.title.trim())continue;
 const priceCents=cents(p.price?.priceToPay?.price),basisCents=cents(p.price?.basisPrice?.price);if(priceCents===null||priceCents<=0||priceCents>=100_000_000)continue;
 const couponMoney=p.coupon?.label?.fragments?.find(f=>f.money)?.money;
 const couponCents=couponMoney?.currencyCode==='USD'?cents(couponMoney.amount):null;
 const conditionalPrice=couponCents!==null&&couponCents>=0&&couponCents<priceCents&&p.coupon?.label?.fragments?.some(f=>/^You pay\s*$/i.test(f.text||''))&&/coupon/i.test(p.coupon?.messaging?.text||'')?couponCents/100:null;
 const rawCouponText=typeof p.coupon?.label?.text==='string'&&/^Save (?:\d+(?:\.\d{1,2})?%|\$\d+(?:\.\d{1,2})?)$/.test(p.coupon.label.text)&&/coupon/i.test(p.coupon?.messaging?.text||'')?p.coupon.label.text+' with coupon; eligibility and clipping required.':null;
 const couponText=conditionalPrice!==null?`Amazon shows $${conditionalPrice.toFixed(2)} with coupon. Coupon eligibility and clipping required; confirm at Amazon.`:rawCouponText;
 const im=p.image?.hiRes||p.image?.lowRes;let image='';try{const u=new URL(im.baseUrl+'.'+im.extension);if(u.protocol==='https:'&&u.hostname==='m.media-amazon.com')image=u.href;}catch{}
 const item={id:`amazon-${p.asin}`,source:'amazon',retailer:'Amazon',retailerId:'amazon',asin:p.asin,title:load(p.title).text().trim(),price:priceCents/100,originalPrice:basisCents!==null&&basisCents>priceCents?basisCents/100:null,currency:'USD',image,url:url.href,availability:'unknown',condition:'unknown',membershipRequired:/\b(?:limited prime deal|prime exclusive|prime members? (?:only|deal)|exclusive.*prime)\b/i.test(messages.map(f=>f.text||'').join(' ')),productCategory:p.productCategory||null,departmentIds:Array.isArray(p.meta?.departmentIds)?p.meta.departmentIds.filter(v=>typeof v==='string'&&/^\d+$/.test(v)).slice(0,100):[],reference:p.price?.basisPrice?.label||null,endsAt:ends||null,coupon:couponText,conditionalPrice,note:[messages.map(f=>f.text||'').join('').replace(/Ends in\s*$/,'').trim(),p.dealDetails?.percentClaimedMessage,'Public Amazon listing; seller, shipping, stock and promotion eligibility require confirmation.'].filter(Boolean).join(' '),dealState:p.dealDetails?.state||null};
 const previous=observed.get(item.id);
 if(previous&&previous.price!==item.price)conflicts.add(item.id);
 observed.set(item.id,item);
 if(p.dealDetails?.state&&p.dealDetails.state!=='AVAILABLE')continue;
 if(item.originalPrice!==null||couponText!==null)deals.set(item.id,item);
 }
 const start=w.productSearchResponse.startIndex,next=w.productSearchResponse.nextIndex,last=products.at(-1)?.asin,pageSize=w.promotionsSearchPageSize;
 if(Number.isSafeInteger(start)&&start>=0&&Number.isSafeInteger(next)&&next>start&&next<=10000&&ASIN.test(last||'')&&Number.isSafeInteger(pageSize)&&pageSize>=1&&pageSize<=60&&products.length){const u=new URL(sourceUrl);const requestedRaw=u.searchParams.get('promotionsSearchStartIndex')||'0',requested=/^\d+$/.test(requestedRaw)?Number(requestedRaw):-1;if(start===requested&&next>requested&&u.protocol==='https:'&&!u.port&&u.hostname==='www.amazon.com'&&/^\/deals(?:\/|$)/.test(u.pathname)&&!u.username&&!u.password){u.hash='';u.searchParams.set('promotionsSearchStartIndex',String(next));u.searchParams.set('promotionsSearchPageSize',String(pageSize));u.searchParams.set('promotionsSearchLastSeenAsin',last);cursor={url:u.href,startIndex:next,pageSize,lastAsin:last};}}
 }
 return {deals:[...deals.values()].filter(d=>!withdraw.has(d.id)&&!conflicts.has(d.id)),observed:[...observed.values()],withdraw:[...withdraw],conflicts:[...conflicts],cursor,pageFingerprint:rawAsins.size?'raw-v1:'+ [...rawAsins].sort().join(','):null};
}




export function discoverAmazonTargets(html){
 const $=load(html),widgets=extractWidgets(html),out=new Map();
 const add=x=>{const same=[...out.values()].find(v=>v.url===x.url);if(same){same.aliasKeys=[...new Set([...(same.aliasKeys||[]),x.key])];if(x.filterInfo&&!same.filterInfo)same.filterInfo=x.filterInfo;return;}if(!out.has(x.key))out.set(x.key,x);};
 add({key:'all',label:'All Amazon deals',kind:'general',url:'https://www.amazon.com/deals',evidence:'live-verified'});
 for(const a of $('a[href]').toArray()){let u;try{u=new URL($(a).attr('href'),'https://www.amazon.com');}catch{continue;}if(u.protocol!=='https:'||u.port||u.hostname!=='www.amazon.com'||!/^\/deals(?:\/|$)/.test(u.pathname)||u.username||u.password)continue;const label=$(a).text().trim().slice(0,160),bubble=u.searchParams.get('bubble-id'),refinement=u.searchParams.get('discounts-widget');if(!label||(!bubble&&!refinement))continue;u.hash='';for(const k of [...u.searchParams.keys()])if(!['bubble-id','discounts-widget','promotionsSearchStartIndex','promotionsSearchPageSize','promotionsSearchLastSeenAsin'].includes(k))u.searchParams.delete(k);u.pathname='/deals';add({key:`link:${bubble||''}:${refinement||''}`,label,kind:'linked-filter',url:u.href,evidence:'observed-public-link'});}
 for(const w of widgets){for(const b of w.symphonyConfig?.bubbles||[]){if(b.type!=='filter'||typeof b.id!=='string'||b.id.length>160||typeof b.label!=='string')continue;const u=new URL('https://www.amazon.com/deals');u.searchParams.set('bubble-id',b.id);add({key:'bubble:'+b.id,label:b.label,kind:'bubble',url:u.href,evidence:'observed-widget-filter-id; route-pattern-verified-subset',filterInfo:b.attributes?.filterInfo||null});}
 for(const r of w.productSearchResponse?.refinements||[]){if(r.id!=='departments'||!Array.isArray(r.options))continue;for(const option of r.options){if(option.isDisabled||typeof option.value!=='string'||!/^\d{1,20}$/.test(option.value))continue;const state={state:{refinementFilters:{departments:[option.value]}},version:1};const u=new URL('https://www.amazon.com/deals');u.searchParams.set('discounts-widget',encodeURIComponent(JSON.stringify(JSON.stringify(state))));add({key:'department:'+option.value,label:(option.label||[]).map(f=>f.text||'').join(''),kind:'department',url:u.href,evidence:'observed-refinement-option; route-pattern-live-verified-on-industrial; verify-selected-option-per-response',departmentId:option.value});}}
 }
 return [...out.values()].slice(0,200);
}
