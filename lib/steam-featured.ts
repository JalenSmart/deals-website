import {steamImageFields} from './source-photo-fields';
import type {Deal} from './catalog';

type Normalize=(value:Partial<Deal>&Pick<Deal,'id'|'source'|'retailer'|'retailerId'|'title'|'price'|'url'>)=>Deal;
type FeaturedItem={id:number;type:number;name:string;discounted:true;currency:'USD';original_price:number;final_price:number;discount_percent:number;discount_expiration?:number};
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
function fail():never{throw new Error('Steam returned an incomplete or inconsistent featured-price response');}
const cents=(value:unknown):value is number=>Number.isSafeInteger(value)&&Number(value)>=0&&Number(value)<100_000_000;

/** One existing storefront response, including discounted releases outside Specials. */
export function parseSteamFeatured(value:unknown,normalize:Normalize,now=Date.now()){
  if(!record(value)||value.status!==1||!Number.isSafeInteger(now)||now<=0)fail();
  const sections=['specials','top_sellers','new_releases'];
  for(const key of Object.keys(value))if(/^(?:0|[1-9]\d?)$/.test(key)&&record(value[key])&&value[key].id==='cat_dailydeal')sections.push(key);
  const observed=new Map<string,FeaturedItem[]>(),discountStates=new Map<string,boolean>();let total=0;
  for(const key of sections){
    const group=value[key];
    if(!record(group)||!Array.isArray(group.items)||group.items.length>200)fail();
    total+=group.items.length;if(total>500)fail();
    for(const item of group.items){
      if(!record(item)||typeof item.discounted!=='boolean'||!Number.isSafeInteger(item.id)||Number(item.id)<=0
        ||!Number.isInteger(item.type)||![0,1,2].includes(Number(item.type)))fail();
      const id=`steam-${item.type}-${item.id}`;
      if(discountStates.has(id)&&discountStates.get(id)!==item.discounted)fail();
      discountStates.set(id,item.discounted);
      if(!item.discounted)continue;
      if(!Number.isSafeInteger(item.id)||Number(item.id)<=0||!Number.isInteger(item.type)||![0,1,2].includes(Number(item.type))
        ||typeof item.name!=='string'||item.name.trim().length<3||item.name.length>1000||/[\u0000-\u001f\u007f]/.test(item.name)
        ||item.currency!=='USD'||!cents(item.original_price)||!cents(item.final_price)||item.final_price>=item.original_price
        ||!Number.isInteger(item.discount_percent)||Number(item.discount_percent)<1||Number(item.discount_percent)>100
        ||Math.abs(Number(item.discount_percent)-Math.round((1-item.final_price/item.original_price)*100))>1
        ||(item.discount_expiration!==undefined&&(!Number.isSafeInteger(item.discount_expiration)||Number(item.discount_expiration)<=0||Number(item.discount_expiration)>8_640_000_000_000)))fail();
      const rows=observed.get(id)||[];rows.push(item as FeaturedItem);observed.set(id,rows);
    }
  }
  const deals:Deal[]=[];
  for(const [id,rows] of observed){
    const first=rows[0];
    if(rows.some(row=>row.name!==first.name||row.original_price!==first.original_price||row.final_price!==first.final_price||row.currency!==first.currency))fail();
    const deadlines=rows.flatMap(row=>row.discount_expiration===undefined?[]:[row.discount_expiration*1000]);
    const end=deadlines.length?Math.min(...deadlines):null;
    if(end!==null&&end<=now)continue;
    deals.push(normalize({id,source:'steam',retailer:'Steam',retailerId:'steam',title:first.name,category:'gaming',price:first.final_price/100,
      originalPrice:first.original_price/100,currency:'USD',...steamImageFields(rows),url:`https://store.steampowered.com/${first.type===1?'sub':first.type===2?'bundle':'app'}/${first.id}/`,
      availability:'unknown',endsAt:end===null?null:new Date(end).toISOString(),reference:'Steam advertised regular price',
      note:`US storefront advertisement${first.type===1?' for a package':first.type===2?' for a bundle':''}. Featured selection only; confirm regional eligibility and the current offer at Steam.`,
      firstSeen:new Date(now).toISOString(),lastChecked:new Date(now).toISOString()}));
  }
  // These sections form a complete featured selection, not the entire Steam catalog.
  return {deals,snapshot:true,message:`Featured specials, discounted new releases and daily picks · ${deals.length} offers · US storefront; featured selection only`};
}

export function createSteamCollector({request,normalize}:{request:(url:string)=>Promise<Response>;normalize:Normalize}){
  return async()=>parseSteamFeatured(await(await request('https://store.steampowered.com/api/featuredcategories?cc=us&l=en')).json(),normalize);
}
