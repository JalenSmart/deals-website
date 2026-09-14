// Public RSS display permission: https://www.dealnews.com/pages/rss.html
// Inject Cheerio's load so this portable candidate does not depend on a workspace path.
export const DEALNEWS_MERCHANT_FEEDS = [
  {retailerId:'lowes',name:"Lowe's",url:'https://www.dealnews.com/s1308/Lowes/?rss=1'},
  {retailerId:'target',name:'Target',url:'https://www.dealnews.com/s318/Target/?rss=1'},
  {retailerId:'microcenter',name:'Micro Center',url:'https://www.dealnews.com/s620/Micro-Center/?rss=1'},
  {retailerId:'bhphoto',name:'B&H Photo Video',url:'https://www.dealnews.com/s973/B-H-Photo-Video/?rss=1'},
  {retailerId:'adorama',name:'Adorama',url:'https://www.dealnews.com/s1409/Adorama/?rss=1'},
  {retailerId:'carters',name:"Carter's",url:'https://www.dealnews.com/s5230/Carters/?rss=1'},
  {retailerId:'rei',name:'REI',url:'https://www.dealnews.com/s549/REI/?rss=1'},
  {retailerId:'newegg',name:'Newegg',url:'https://www.dealnews.com/s504/Newegg/?rss=1'},
  {retailerId:'ebay',name:'eBay',url:'https://www.dealnews.com/s50/eBay/?rss=1'},
  {retailerId:'walmart',name:'Walmart',url:'https://www.dealnews.com/s321/Walmart/?rss=1'},
  {retailerId:'samsclub',name:"Sam's Club",url:'https://www.dealnews.com/s857/Sams-Club/?rss=1'},
];
const merchantAliases=new Map(DEALNEWS_MERCHANT_FEEDS.map(m=>[m.name.toLowerCase(),m.retailerId]));
for(const [name,id] of [['amazon','amazon'],['woot! an amazon company','woot'],['nike','nike'],['adidas','adidas'],['best buy','bestbuy'],['home depot','homedepot'],['the home depot','homedepot'],['ulta beauty','ulta'],['costco','costco'],['ikea','ikea'],['old navy','oldnavy']])merchantAliases.set(name,id);
export function dealNewsRetailerId(name){return merchantAliases.get(name.trim().replace(/[’‘]/g,"'").toLowerCase())||null;}
const monthNumbers=new Map(['january','february','march','april','may','june','july','august','september','october','november','december'].flatMap((name,index)=>[[name,index],[name.slice(0,3),index]]));
export function dealNewsDescriptionDeadline(text,published){
  if(typeof text!=='string'||!Number.isFinite(published))return {ambiguous:true,deadline:null};
  const dateParts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(published);
  const part=key=>Number(dateParts.find(p=>p.type===key)?.value),year=part('year'),publicationDay=Date.UTC(year,part('month')-1,part('day'));
  const deadlines=new Set();let ambiguous=false;
  const add=(month,day,explicitYear)=>{
    if(month===undefined||day<1||day>31){ambiguous=true;return;}
    const candidates=(explicitYear?[explicitYear]:[year-1,year,year+1]).map(y=>Date.UTC(y,month,day)).filter(time=>{const d=new Date(time);return d.getUTCMonth()===month&&d.getUTCDate()===day;}).sort((a,b)=>Math.abs(a-publicationDay)-Math.abs(b-publicationDay));
    if(!candidates.length){ambiguous=true;return;}
    // A date-only deadline is kept through the latest US state timezone (Hawaii, UTC-10).
    deadlines.add(candidates[0]+34*3600000);
  };
  const lead='(?:\\b(?:deal|offer|sale|coupon|promotion)\\s+(?:runs?\\s+)?(?:through|until)|\\b(?:ends?|expires?)(?:\\s+on)?|\\b(?:valid|good)\\s+(?:through|until))';
  const named=new RegExp(lead+'\\s+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d{2}))?\\b','gi');
  for(const match of text.matchAll(named))add(monthNumbers.get(match[1].toLowerCase()==='sept'?'sep':match[1].toLowerCase()),Number(match[2]),match[3]?Number(match[3]):null);
  const numeric=new RegExp(lead+'\\s+(\\d{1,2})/(\\d{1,2})(?:/(20\\d{2}))?\\b','gi');
  for(const match of text.matchAll(numeric))add(Number(match[1])-1,Number(match[2]),match[3]?Number(match[3]):null);
  if(/\btoday only\b|\b(?:ends?|expires?)(?:\s+at\s+[^.]{1,20})?\s+(?:today|tonight)\b/i.test(text))deadlines.add(publicationDay+34*3600000);
  if(/\btomorrow only\b|\b(?:ends?|expires?)\s+tomorrow\b/i.test(text))deadlines.add(publicationDay+58*3600000);
  if(/\b(?:ends?|expires?|valid through)\s+(?:this\s|next\s|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/i.test(text))ambiguous=true;
  return {ambiguous:ambiguous||deadlines.size>1,deadline:deadlines.size===1?[...deadlines][0]:null};
}
export function extractDealNewsCouponCodes(text) {
  if(typeof text!=='string'||text.length>100000)return [];
  const hits=[];
  // Read only explicit source instructions; never calculate savings or eligibility.
  const quoted=/\b(?:(?:coupon|promo(?:tional)?|discount)\s+code|(?:use|apply|enter|using|with|via)\s+(?:the\s+)?code|coupon)\s*:?\s*["“'‘]\s*([A-Z0-9][A-Z0-9_-]{1,39})\s*["”'’]/gi;
  for(const match of text.matchAll(quoted))hits.push({at:match.index,code:match[1]});
  const unquoted=/\b(?:use|apply|enter|using)\s+(?:the\s+)?(?:(?:coupon|promo(?:tional)?|discount)\s+)?code\s*:?\s*([A-Z0-9][A-Z0-9_-]{1,39})(?=[\s.,;:!?)]|$)/gi;
  for(const match of text.matchAll(unquoted)){
    const code=match[1];
    if(!/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(code)||/^(?:REQUIRED|NONE|NEEDED|THAT|THIS|HERE|AT|FOR|TO|GET|THE|AND|OR)$/i.test(code))continue;
    hits.push({at:match.index,code});
  }
  return [...new Set(hits.sort((a,b)=>a.at-b.at).map(hit=>hit.code))];
}
export function createDealNewsParser(load) {
  const safeLink=(value,hosts)=>{try{if(typeof value!=='string'||/[\s\\\u0000-\u001f\u007f]/.test(value))return null;const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&hosts.includes(u.hostname)&&value.length<=2500?value:null;}catch{return null;}};
  const money=value=>/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(value)?Math.round(Number(value)*100):null;
  return function parseDealNewsFeed(xml,{observedAt=Date.now(),feedUrl='https://www.dealnews.com/?rss=1&sort=time',maxAgeMs=1800000}={}) {
    if(typeof xml!=='string'||xml.length>5000000||/<!DOCTYPE|<!ENTITY/i.test(xml)||!Number.isSafeInteger(observedAt)||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<1000||maxAgeMs>3600000)throw new Error('Invalid DealNews feed input');
    if(!safeLink(feedUrl,['www.dealnews.com']))throw new Error('Invalid feed URL');
    const $=load(xml,{xmlMode:true,decodeEntities:true});
    if($('rss').length!==1||$('rss > channel').length!==1)throw new Error('Not a DealNews RSS channel');
    const channel=$('rss > channel'),title=channel.children('title').text();
    if(!/^DealNews\b/.test(title)||!safeLink(channel.children('link').text().trim(),['www.dealnews.com','dealnews.com']))throw new Error('Unexpected publisher');
    const result={publisher:'DealNews',publisherUrl:'https://www.dealnews.com/',feedUrl,feedPublishedAt:null,observedAt:new Date(observedAt).toISOString(),entries:[],rejected:[]};
    const channelDate=Date.parse(channel.children('pubDate').text());
    if(Number.isFinite(channelDate)){if(channelDate>observedAt+300000)throw new Error('Feed timestamp is in the future');result.feedPublishedAt=new Date(channelDate).toISOString();}
    const seen=new Map(),conflicts=new Set();
    channel.children('item').each((index,el)=>{
      const node=$(el),text=name=>node.children().filter((_,child)=>child.name===name).text().trim();
      const guid=text('guid'),title=text('title'),link=safeLink(text('link'),['www.dealnews.com']);
      const published=Date.parse(text('pubDate')),expiresText=text('dealnews:expires'),expires=expiresText?Date.parse(expiresText):null;
      const descriptionHtml=node.children('description').text(),retailer=text('dealnews:retailer'),dealType=text('dealnews:dealType');
      const reject=reason=>result.rejected.push({index,guid,reason});
      if(!safeLink(guid,['www.dealnews.com'])||!link||!title||title.length>1000||!retailer||retailer.length>200||!descriptionHtml||descriptionHtml.length>100000)return reject('invalid-item');
      if(!Number.isFinite(published)||published>observedAt+300000||(expiresText&&!Number.isFinite(expires)))return reject('invalid-time');
      if(expires!==null&&expires<=observedAt)return reject('expired');
      const html=load(descriptionHtml,null,false);
      if(html('script,iframe,object,embed,form,input,button,svg,math,style,link,meta,base').length)return reject('unsafe-html');
      let unsafe=false;
      html('*').each((_,child)=>{for(const [key,value] of Object.entries(child.attribs||{})){if(/^on/i.test(key)||['srcdoc','formaction'].includes(key.toLowerCase()))unsafe=true;if(['href','src'].includes(key.toLowerCase())&&!safeLink(value,['www.dealnews.com','dealnews.com','d.dlnws.com']))unsafe=true;if(key.toLowerCase()==='style'&&/url\s*\(|expression\s*\(|@import|behavior\s*:/i.test(value))unsafe=true;}});
      if(unsafe)return reject('unsafe-html');
      const descriptionText=html.root().text().replace(/\s+/g,' ').trim();
      const descriptionDeadline=dealNewsDescriptionDeadline(descriptionText,published);
      if(descriptionDeadline.ambiguous)return reject('ambiguous-description-expiry');
      if(descriptionDeadline.deadline!==null&&descriptionDeadline.deadline<=observedAt)return reject('expired-description');
      const priceNode=node.children().filter((_,child)=>child.name==='dealnews:price'),currency=priceNode.attr('currency')||null;
      const sourcePriceCents=priceNode.length===1&&currency==='USD'?money(priceNode.text().trim()):null;
      // The numeric RSS field may be a bank bonus, savings total, membership price or range.
      const ambiguous=/\b(?:from|up to|starting|as low as|bonus|savings|membership|per month|monthly|annual|referral)\b/i.test(title)||/\bunder\s+\$/i.test(title)||/\b\d+\s+for\s+\$/i.test(title)||/\$[\d,.]+\s*(?:(?:or|and)\s+(?:less|more|lower|higher|under|up)\b|\/\s*\$)/i.test(title)||dealType==='sale';
      const displayed=title.match(/\bfor\s+\$([\d,]+(?:\.\d{1,2})?)(?![\d.])/i)?.[1]?.replaceAll(',','');
      // Whole-dollar headline prices are deliberately rounded by the publisher.
      const consistent=displayed!==undefined&&sourcePriceCents!==null&&(displayed.includes('.')?money(displayed)===sourcePriceCents:Math.round(sourcePriceCents/100)===Number(displayed));
      const reportedPriceCents=sourcePriceCents!==null&&sourcePriceCents<=99999900&&!ambiguous&&consistent&&['product','deal'].includes(dealType)?sourcePriceCents:null;
      const codes=extractDealNewsCouponCodes(descriptionText);
      const sourceExpiry=Math.min(expires===null?published+7*86400000:expires,descriptionDeadline.deadline??Infinity);
      const validUntil=Math.min(sourceExpiry,observedAt+maxAgeMs);
      if(validUntil<=observedAt)return reject('undated-stale');
      const imageNode=node.children().filter((_,child)=>child.name==='media:content');
      const imageUrl=imageNode.attr('medium')==='image'?safeLink(imageNode.attr('url'),['d.dlnws.com']):null;
      const entry={id:guid,title,url:link,descriptionHtml,descriptionText,retailer,retailerId:dealNewsRetailerId(retailer),publisher:'DealNews',sourceKind:'publisher-report',retailerVerified:false,feedUrl,publishedAt:new Date(published).toISOString(),observedAt:new Date(observedAt).toISOString(),expiresAt:expires===null?null:new Date(expires).toISOString(),validUntil:new Date(validUntil).toISOString(),dealType,category:text('dealnews:category'),sourcePriceCents,reportedPriceCents,currency:currency==='USD'?'USD':null,priceBasis:reportedPriceCents!==null?'publisher-reported-offer':'promotion-see-description',originalPriceCents:null,couponCodes:codes,couponInstructions:codes.length?descriptionText:null,imageUrl,staffPick:text('dealnews:staffPick')==='true'};
      const prior=seen.get(guid);
      if(prior&&JSON.stringify(prior)!==JSON.stringify(entry)){conflicts.add(guid);return reject('conflicting-duplicate');}
      if(!prior)seen.set(guid,entry);
    });
    result.entries=[...seen.values()].filter(entry=>!conflicts.has(entry.id));
    return result;
  };
}
