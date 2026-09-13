import {readDeals,getRecord,putRecord,claim,release} from './storage';
import {encodeSnapshot,decodeSnapshot,type EncodedSnapshot} from './feed-codec';
import {projectCouponCandidates,pageCouponCatalog,type CouponCandidateRow} from './coupon-catalog';
import {revision} from './scanner';

let memo:{key:string;rows:CouponCandidateRow[]}|null=null;
export async function couponFeed(params:URLSearchParams){
  const allowed=new Set(['q','retailer','page','dealIds']);
  for(const key of params.keys())if(!allowed.has(key)||params.getAll(key).length!==1)throw new TypeError('Invalid coupon query');
  const query=params.get('q')||'',retailer=params.get('retailer')||'all',pageText=params.get('page')||'1';
  if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(query))throw new TypeError('Invalid coupon search');
  if(query.length>120||!/^\d{1,5}$/.test(pageText)||Number(pageText)<1||Number(pageText)>10000||!(/^[a-z0-9][a-z0-9_-]{0,63}$/).test(retailer))throw new TypeError('Invalid coupon filters');
  const ids=params.has('dealIds')?params.get('dealIds')!.split(','):null;
  if(ids&&(ids.length>50||ids.some(id=>!/^walmart-[1-9]\d{0,19}$/.test(id))))throw new TypeError('Choose up to 50 Walmart item IDs');
  const now=Date.now(),rev=await revision(),key=`coupon-feed-v1:${Math.floor(now/30000)}:${rev}`;
  let rows=memo?.key===key?memo.rows:null;
  if(!rows){
    const stored=await getRecord<EncodedSnapshot>(key);
    if(stored)rows=await decodeSnapshot(stored) as CouponCandidateRow[];
    else{
      const owner=crypto.randomUUID();
      if(!await claim(`${key}:build`,owner,20000))throw new Error('Coupon catalog is refreshing');
      try{
        const completed=await getRecord<EncodedSnapshot>(key);
        rows=completed?await decodeSnapshot(completed) as CouponCandidateRow[]:projectCouponCandidates(await readDeals(),{now:Date.now()});
        if(!completed)await putRecord(key,'coupon-feed',await encodeSnapshot(rows),now+120000);
      }finally{await release(`${key}:build`,owner);}
    }
    if(!Array.isArray(rows))throw new Error('Coupon catalog unavailable');
    memo={key,rows};
  }
  const selected=ids?rows.filter(row=>ids.includes(row.dealId)):rows;
  return {...pageCouponCatalog(selected,{now:Date.now(),query,retailer,page:Number(pageText)}),refreshedAt:new Date(Math.floor(now/30000)*30000).toISOString()};
}
