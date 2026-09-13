import {gamerPowerImageFields} from './source-photo-fields';
import {normalize,request} from './retailer-core';
import type {Deal} from './catalog';
import {load} from 'cheerio';

export const GAMERPOWER_URL='https://www.gamerpower.com/api/giveaways?sort-by=date';
type Row=Record<string,unknown>;
const cleanText=(value:unknown,max:number)=>{
  if(typeof value!=='string'||!value.trim()||value.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value))return null;
  const $=load(value,null,false);$('script,style').remove();$('br').replaceWith('\n');return $.text().trim()||null;
};

export function giveawayDeadline(value:unknown):{endsAt:string|null;label?:string}{
  if(value==='N/A')return {endsAt:null};
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value))throw new Error('Invalid giveaway deadline');
  const iso=value.replace(' ','T')+'Z',time=Date.parse(iso);
  if(!Number.isFinite(time)||new Date(time).toISOString()!==iso.replace('Z','.000Z'))throw new Error('Invalid giveaway deadline');
  // The API supplies no timezone. Stop showing the offer at the earliest
  // possible instant (UTC+14); retain its actual text for shopper guidance.
  return {endsAt:new Date(time-14*3600000).toISOString(),label:value};
}

export function parseGamerPower(data:unknown,now=Date.now()):Deal[]{
  if(!Number.isSafeInteger(now)||!Array.isArray(data)||data.length>1000)throw new Error('Invalid giveaway response');
  const unique=new Map<number,string>(),deals:Deal[]=[];
  for(const value of data){
    if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid giveaway record');
    const p=value as Row;
    if(!Number.isSafeInteger(p.id)||Number(p.id)<=0)throw new Error('Invalid giveaway identity');
    const id=Number(p.id),fingerprint=JSON.stringify(p);
    if(unique.has(id)){if(unique.get(id)!==fingerprint)throw new Error('Conflicting giveaway records');continue;}unique.set(id,fingerprint);
    if(p.status==='Expired')continue;
    if(p.status!=='Active')throw new Error('Invalid giveaway status');
    if(p.type==='Other')continue;
    if(!['Game','DLC','Early Access'].includes(String(p.type)))throw new Error('Unknown giveaway type');
    const title=cleanText(p.title,500),description=cleanText(p.description,12000),instructions=cleanText(p.instructions,12000),platforms=cleanText(p.platforms,500);
    if(!title||!description||!instructions||!platforms)throw new Error('Incomplete giveaway details');
    if(p.type==='Early Access'&&!/\bplaytest\b|\b(?:beta|alpha)\b.*\b(?:key|access|test)\b/i.test(title))continue;
    let url:URL;try{url=new URL(String(p.open_giveaway_url));}catch{throw new Error('Invalid giveaway link');}
    if(url.protocol!=='https:'||!['www.gamerpower.com','gamerpower.com'].includes(url.hostname)||url.port||url.username||url.password||url.search||url.hash||!/^\/open\/[a-z0-9-]+\/?$/.test(url.pathname))throw new Error('Invalid giveaway link');
    let worth:number|null=null;
    if(p.worth!=='N/A'){
      if(typeof p.worth!=='string'||!/^\$(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}$/.test(p.worth))throw new Error('Invalid giveaway value');
      worth=Number(p.worth.slice(1).replaceAll(',',''));if(worth<=0||worth>=1000000)throw new Error('Invalid giveaway value');
    }
    const deadline=giveawayDeadline(p.end_date);
    if(deadline.endsAt&&Date.parse(deadline.endsAt)<=now)continue;
    const giveawayType=p.type==='Game'?'game':p.type==='DLC'?'loot':'playtest';
    const qualifier=giveawayType==='loot'?'DLC / in-game item. A compatible game or account may be required.':giveawayType==='playtest'?'Playtest access; this is not a full-game license.':'Game giveaway.';
    const note=[qualifier,`Platforms: ${platforms}`,...(worth&&giveawayType!=='playtest'?[`GamerPower lists a value of $${worth.toFixed(2)}; this is not a verified previous selling price.`]:[]),description,`How to claim:\n${instructions}`,...(deadline.label?[`Source deadline: ${deadline.label}. The source does not specify a timezone; confirm the deadline on the giveaway page.`]:[]),'Key availability, region and account eligibility must be confirmed on the giveaway page.'].join('\n\n');
    const checked=new Date(now).toISOString();
    deals.push(normalize({id:`gamerpower-${id}`,source:'gamerpower',retailer:'GamerPower giveaways',retailerId:'giveaways',title,category:'gaming',price:0,originalPrice:null,currency:'USD',condition:'new',availability:'unknown',...gamerPowerImageFields(p),url:url.href,firstSeen:checked,lastChecked:checked,availableAt:null,endsAt:deadline.endsAt,giveawayType,...(deadline.label?{giveawayEndsText:deadline.label}:{}),note,reference:'GamerPower-listed value'}));
  }
  return deals;
}

export async function gamerpower(){
  const response=await request(GAMERPOWER_URL);
  if(response.status===201)return {deals:[],message:'No active giveaways reported by GamerPower'};
  const deals=parseGamerPower(await response.json());
  return {deals,message:`Games, DLC, in-game rewards and playtests · ${deals.length} current source listings · claim eligibility varies`};
}
