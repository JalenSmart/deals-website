import {load} from "cheerio";
import {parseIkea,parseCostcoWarehouse} from "./retail-parsers.js";
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function calendarDate(year,month,day){
  if(year<100)year+=2000;
  const date=new Date(Date.UTC(year,month-1,day));
  if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day)return null;
  return date.toISOString().slice(0,10);
}
function numericDate(text){const parts=text.split('/').map(Number);return calendarDate(parts[2],parts[0],parts[1]);}
function englishDate(text){const match=text.match(/^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/);return match?calendarDate(Number(match[3]),months.indexOf(match[1])+1,Number(match[2])):null;}
function followingDay(date){const day=new Date(`${date}T00:00:00Z`);day.setUTCDate(day.getUTCDate()+1);return day.toISOString().slice(0,10);}

export function dateBoundary(date,timeZone){
  if(!timeZone)throw new Error('An explicit retailer-calendar timeZone is required; the source supplies dates only.');
  const format=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const target=Date.parse(`${date}T00:00:00Z`);let instant=target;
  for(let i=0;i<4;i++){
    const p=Object.fromEntries(format.formatToParts(new Date(instant)).map(p=>[p.type,p.value]));
    const represented=Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day),Number(p.hour),Number(p.minute),Number(p.second));
    const correction=target-represented;if(!correction)return instant;instant+=correction;
  }
  throw new Error('Could not resolve the configured retailer-calendar midnight');
}
export function advertisedRange(text,retailer){
  const normalized=String(text||'').replace(/\s+/g,' ').trim();
  if(retailer==='ikea'){
    const match=normalized.match(/\bPrice valid ([A-Z][a-z]{2} \d{1,2}, \d{4})\s*[-–]\s*([A-Z][a-z]{2} \d{1,2}, \d{4})\b/);
    return match?{startsOn:englishDate(match[1]),endsOn:englishDate(match[2]),text:match[0]}:null;
  }
  const match=normalized.match(/\bValid\s+(\d{1,2}\/\d{1,2}\/\d{2,4})\s*[-–]\s*(\d{1,2}\/\d{1,2}\/\d{2,4})(?!\d)/i);
  return match?{startsOn:numericDate(match[1]),endsOn:numericDate(match[2]),text:match[0]}:null;
}
function applyRange(deal,range,{now=Date.now(),timeZone}){
  if(!range?.startsOn||!range?.endsOn||range.startsOn>range.endsOn)return null;
  const from=dateBoundary(range.startsOn,timeZone),until=dateBoundary(followingDay(range.endsOn),timeZone);
  if(now<from||now>=until)return null;
  return {...deal,endsAt:new Date(until).toISOString(),promotionStartsOn:range.startsOn,promotionEndsOn:range.endsOn,promotionDatePrecision:'date',promotionCalendarPolicy:timeZone};
}

export function fixedIkea(html,options){
  const batch=parseIkea(html);const products=batch.products.flatMap(deal=>{
    const hasDateClaim=/\bPrice valid\b/i.test(deal.note||'');
    const range=advertisedRange(deal.note,'ikea');
    const current=hasDateClaim?applyRange(deal,range,options):deal;
    if(!current)return [];
    const original=current.image;const url=new URL(original);
    if(url.hostname==='www.ikea.com'&&url.pathname.startsWith('/us/en/images/products/'))url.searchParams.delete('f');
    return [{...current,image:url.href,imageFallbacks:[original]}];
  });
  const accepted=new Set(products.filter(p=>p.originalPrice!==null).map(p=>p.id));
  return {...batch,products,deals:products.filter(p=>p.originalPrice!==null),withdraw:batch.products.filter(p=>!accepted.has(p.id)).map(p=>p.id)};
}

export function fixedCostco(html,options){
  const $=load(html);$('script,style').remove();
  const readableText=element=>element.find('*').addBack().contents().filter((_,node)=>node.type==='text').map((_,node)=>$(node).text()).get().join(' ').replace(/\s+/g,' ').trim();
  const globalRange=advertisedRange(readableText($('body')),'costco');
  const batch=parseCostcoWarehouse(html);const metadata=new Map();
  $('[data-testid="Text_prices_and_percentages_prices"]').each((_,element)=>{
    const card=$(element).closest('[data-testid="Grid"]');
    if(card.find('[data-testid="Text_prices_and_percentages_prices"]').length!==1)return;
    const link=card.find('a[data-testid="Link"]').first();const id=link.attr('href')?.match(/\.product\.(\d+)\.html/)?.[1];
    if(!id)return;
    const text=readableText(card);
    let range=advertisedRange(text,'costco')||globalRange;
    const specific=text.match(/\bValid through\s+(\d{1,2}\/\d{1,2}\/\d{2,4})\b/i);
    if(specific&&range)range={...range,endsOn:numericDate(specific[1]),text:specific[0]};
    const onlineOnly=/\bOnline Only\b/i.test(text);
    metadata.set(`costco-${id}`,{range,onlineOnly});
  });
  const deals=batch.deals.flatMap(deal=>{
    const meta=metadata.get(deal.id);const current=applyRange(deal,meta?.range,options);if(!current)return [];
    if(meta.onlineOnly){
      current.priceContext='online-advertised';
      current.note=current.note.replace('The source labels these as warehouse prices; online prices and warehouse availability can differ.','The source labels this promotion Online Only. Membership and item eligibility still apply.');
    }
    return [current];
  });
  const accepted=new Set(deals.map(p=>p.id));
  return {...batch,deals,withdraw:batch.deals.filter(p=>!accepted.has(p.id)).map(p=>p.id)};
}
