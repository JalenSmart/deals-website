import {DB_NOW_SQL} from './public-collector-atomic.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const allowed=source=>['officedepot','jcpenney','kohls'].includes(source);
const validOwner=value=>typeof value==='string'&&UUID.test(value);

/** @param {{active:import('./public-collector').PublicLease,expiresAt:number,nonce:string,name:string}} input */
export function buildPromotionCollectorBegin({active,expiresAt,nonce,name}){
  const {source,lease}=active;
  if(!allowed(source)||active.mode!=='promotions-v1'||active.cursor!==undefined||active.consumed||!validOwner(lease)||!validOwner(nonce)||!Number.isSafeInteger(expiresAt)||!Number.isSafeInteger(active.claimedAt)||typeof name!=='string'||name.length>200)throw new TypeError('Invalid promotion claim');
  const key=`collector:public:${source}:lease`,lock=`scanner:${source}`,sourceKey=`source:${source}`;
  const fallback=JSON.stringify({id:source,name,state:'pending',count:0,checkedAt:null,failures:0,nextCheck:0,message:'Waiting for first coupon check'});
  const guard=`EXISTS(SELECT 1 FROM price_records r JOIN price_locks l ON l.name=? WHERE r.key=? AND r.kind='private' AND l.owner=? AND json_extract(r.value,'$.beginNonce')=? AND json_extract(r.value,'$.lease')=? AND json_extract(r.value,'$.source')=?)`;
  const guardParams=[lock,key,lease,nonce,lease,source];
  return {statements:[{
    sql:`INSERT INTO price_records(key,kind,value,updated_at,expires_at)
SELECT ?,'private',json_set(?,'$.beginNonce',?,'$.reservationAt',${DB_NOW_SQL}),${DB_NOW_SQL},MIN(?,l.until) FROM price_locks l
WHERE l.name=? AND l.owner=? AND l.until>${DB_NOW_SQL} AND ?>${DB_NOW_SQL}
AND NOT EXISTS(SELECT 1 FROM price_records s WHERE s.key=? AND json_extract(CASE WHEN json_valid(s.value) THEN s.value ELSE '{}' END,'$.nextCheck')>${DB_NOW_SQL})
AND NOT EXISTS(SELECT 1 FROM price_records s WHERE s.key=? AND (s.kind<>'source' OR s.expires_at IS NOT NULL OR NOT json_valid(s.value)
OR json_type(CASE WHEN json_valid(s.value) THEN s.value ELSE '{}' END)<>'object'
OR json_extract(CASE WHEN json_valid(s.value) THEN s.value ELSE '{}' END,'$.id') IS NOT ?
OR (json_type(CASE WHEN json_valid(s.value) THEN s.value ELSE '{}' END,'$.nextCheck') IS NOT NULL AND
(json_type(CASE WHEN json_valid(s.value) THEN s.value ELSE '{}' END,'$.nextCheck')<>'integer' OR json_extract(CASE WHEN json_valid(s.value) THEN s.value ELSE '{}' END,'$.nextCheck')<0))))
ON CONFLICT(key) DO UPDATE SET kind=excluded.kind,value=excluded.value,updated_at=excluded.updated_at,expires_at=excluded.expires_at`,
    params:[key,JSON.stringify(active),nonce,expiresAt,lock,lease,expiresAt,sourceKey,sourceKey,source],
  },{
    sql:`INSERT INTO price_records(key,kind,value,updated_at,expires_at)
SELECT ?,'source',json_set(COALESCE((SELECT value FROM price_records WHERE key=?),?), '$.nextCheck',(SELECT json_extract(value,'$.reservationAt') FROM price_records WHERE key=?)+1800000),
(SELECT json_extract(value,'$.reservationAt') FROM price_records WHERE key=?),NULL WHERE ${guard}
ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`,
    params:[sourceKey,sourceKey,fallback,key,key,...guardParams],
  }],completionIndex:1};
}

/** @param {{source:string,owner:string,revision:string,status:import('./scanner').ScanStatus,promotionFeed?:import('./retailer-promotions').RetailerPromotionFeed}} input */
export function buildHostedPromotionCompletion({source,owner,revision,status,promotionFeed}){
  if(!allowed(source)||!validOwner(owner)||!validOwner(revision)||owner===revision||status.id!==source||!['live','error'].includes(status.state)||
    (status.state==='live'?!promotionFeed:promotionFeed!==undefined))throw new TypeError('Invalid hosted promotion completion');
  const serialized=JSON.stringify(promotionFeed),at=promotionFeed?Date.parse(promotionFeed.observedAt):0;
  if(promotionFeed&&(!Number.isSafeInteger(at)||promotionFeed.retailerId!==source||promotionFeed.entries.length>50||new TextEncoder().encode(serialized).length>250000||promotionFeed.entries.some(row=>row.retailerId!==source||row.observedAt!==promotionFeed.observedAt)))throw new TypeError('Invalid hosted promotion feed');
  const lock=`scanner:${source}`,guard='EXISTS(SELECT 1 FROM price_locks WHERE name=? AND owner=?)';
  const statements=[{sql:`UPDATE price_locks SET owner=? WHERE name=? AND owner=? AND until>${DB_NOW_SQL}`,params:[revision,lock,owner]}];
  const record=(key,kind,value,expiry)=>statements.push({sql:`INSERT INTO price_records(key,kind,value,updated_at,expires_at)
SELECT ?,?,?,${DB_NOW_SQL},? WHERE ${guard}
ON CONFLICT(key) DO UPDATE SET kind=excluded.kind,value=excluded.value,updated_at=excluded.updated_at,expires_at=excluded.expires_at`,params:[key,kind,value,expiry,lock,revision]});
  if(promotionFeed)record(`retailer-promotions:${source}`,'retailer-promotions',serialized,at+1800000);
  record(`source:${source}`,'source',JSON.stringify(status),null);
  record('catalog:revision','system',JSON.stringify({value:revision}),null);
  statements.push({sql:'DELETE FROM price_locks WHERE name=? AND owner=?',params:[lock,revision]});
  return {statements,completionIndex:statements.length-1};
}
