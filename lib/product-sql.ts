import type {ProductObservation} from './product-domain';
import {shoppingSingular} from './product-search-terms';
export interface SqlStatement {sql:string;params:(string|number|null)[]}
export const PRODUCT_SCAN_LIMIT=200;
export const PRODUCT_PAGE_SIZE=12;
export const PRODUCT_WRITE_LIMIT=200;
export const MAX_PRODUCT_BATCH_BYTES=1_000_000;
export const PRODUCT_UPSERT_SQL=`
INSERT INTO price_products(listing_key,source,retailer_id,item_id,category,title,identity_json,product_json,state,conflicted,fingerprint,first_seen,observed_at,ingested_at,expires_at)
SELECT json_extract(value,'$.listingKey'),json_extract(value,'$.source'),json_extract(value,'$.retailerId'),json_extract(value,'$.itemId'),
 json_extract(value,'$.category'),json_extract(value,'$.title'),json_extract(value,'$.identityJson'),json_extract(value,'$.productJson'),
 json_extract(value,'$.state'),0,json_extract(value,'$.fingerprint'),json_extract(value,'$.observedAt'),json_extract(value,'$.observedAt'),
 json_extract(value,'$.ingestedAt'),json_extract(value,'$.expiresAt') FROM json_each(?)
WHERE json_extract(value,'$.expiresAt')>CAST(unixepoch('subsec')*1000 AS INTEGER)
 AND json_extract(value,'$.observedAt')+3600000>CAST(unixepoch('subsec')*1000 AS INTEGER)
ON CONFLICT(listing_key) DO UPDATE SET
 category=CASE WHEN excluded.observed_at>price_products.observed_at THEN excluded.category ELSE price_products.category END,
 title=CASE WHEN excluded.observed_at>price_products.observed_at THEN excluded.title ELSE price_products.title END,
 product_json=CASE WHEN excluded.observed_at>price_products.observed_at THEN excluded.product_json ELSE price_products.product_json END,
 state=CASE WHEN excluded.observed_at>price_products.observed_at THEN excluded.state ELSE price_products.state END,
 conflicted=CASE WHEN excluded.observed_at>price_products.observed_at AND excluded.identity_json=price_products.identity_json THEN 0 ELSE 1 END,
 fingerprint=CASE WHEN excluded.observed_at>price_products.observed_at THEN excluded.fingerprint ELSE price_products.fingerprint END,
 observed_at=MAX(price_products.observed_at,excluded.observed_at),
 ingested_at=MAX(price_products.ingested_at,excluded.ingested_at),
 expires_at=CASE WHEN excluded.observed_at>price_products.observed_at THEN excluded.expires_at ELSE price_products.expires_at END
WHERE excluded.observed_at>price_products.observed_at
 OR (excluded.observed_at=price_products.observed_at AND (excluded.fingerprint<>price_products.fingerprint OR excluded.identity_json<>price_products.identity_json) AND price_products.conflicted=0)`;

function safeText(value:unknown,max:number,label:string):string {
  if(typeof value!=='string'||!value||value.length>max||/[\u0000-\u001f\u007f]/u.test(value)||!value.isWellFormed())throw new Error(`Invalid ${label}`);
  return value;
}
function epoch(value:unknown,label:string):number {
  const ms=typeof value==='string'?Date.parse(value):NaN;
  if(!Number.isSafeInteger(ms)||ms<0||ms>8_000_000_000_000)throw new Error(`Invalid ${label}`);
  return ms;
}
export function buildProductWrite(observations:ReadonlyArray<{observation:ProductObservation;fingerprint:string}>,now:number):SqlStatement {
  if(!Number.isSafeInteger(now)||now<0||!observations.length||observations.length>PRODUCT_WRITE_LIMIT)throw new Error('Invalid product batch');
  const rows=observations.map(({observation:o,fingerprint})=>{
    if(o.version!==1||!['observed','out-of-stock'].includes(o.state)||(o.state==='observed')!==(o.product!==null))throw new Error('Invalid observation');
    const observedAt=epoch(o.observedAt,'observedAt'),ingestedAt=epoch(o.ingestedAt,'ingestedAt');
    if(observedAt>ingestedAt||ingestedAt>now||!Number.isSafeInteger(o.expiresAt)||o.expiresAt<=now||o.expiresAt>Math.min(observedAt,ingestedAt)+3_600_000)throw new Error('Invalid observation time');
    const identityJson=JSON.stringify(o.identity),productJson=o.product===null?null:JSON.stringify(o.product);
    if(identityJson.length>8192||(productJson?.length??0)>65536)throw new Error('Oversized product');
    return {listingKey:safeText(o.listingKey,160,'listing key'),source:safeText(o.identity.source,64,'source'),retailerId:safeText(o.identity.retailerId,64,'retailer'),itemId:safeText(o.identity.productIdentity.itemId,160,'item ID'),category:o.product?safeText(o.product.category,64,'category'):'',title:o.product?safeText(o.product.title,1000,'title'):'',identityJson,productJson,state:o.state,fingerprint:safeText(fingerprint,128,'fingerprint'),observedAt,ingestedAt,expiresAt:o.expiresAt};
  });
  const data=JSON.stringify(rows);
  if(new TextEncoder().encode(data).byteLength>MAX_PRODUCT_BATCH_BYTES)throw new Error('Oversized product batch');
  return {sql:PRODUCT_UPSERT_SQL,params:[data]};
}

export function buildProductWrites(rows:ReadonlyArray<{observation:ProductObservation;fingerprint:string}>,now:number):SqlStatement[]{
  if(rows.length>500)throw new Error('Invalid product batch');
  const output:SqlStatement[]=[];
  const append=(part:typeof rows)=>{
    try{output.push(buildProductWrite(part,now));}
    catch(error){
      if(!(error instanceof Error)||error.message!=='Oversized product batch'||part.length<2)throw error;
      const middle=Math.ceil(part.length/2);append(part.slice(0,middle));append(part.slice(middle));
    }
  };
  for(let start=0;start<rows.length;start+=PRODUCT_WRITE_LIMIT)append(rows.slice(start,start+PRODUCT_WRITE_LIMIT));
  return output;
}

export interface ProductQuery {query?:string;retailer?:string|null;category?:string|null;itemId?:string|null}
export interface ProductCursor {version:1;key:string;before:number;ceiling:number}
export interface ProductRawRow {scan_id:number;snapshot_ceiling:number;row_id:number|null;listing_key:string|null;product_json:string|null;identity_json:string|null;first_seen:number|null;observed_at:number|null;ingested_at:number|null;expires_at:number|null}
export function normalizeProductQuery(input:ProductQuery):Required<ProductQuery> {
  const query=(input.query??'').trim().normalize('NFKC');
  if(query.length>160||!query.isWellFormed()||/[\u0000-\u001f\u007f]/u.test(query))throw new Error('Invalid query');
  const clean=(v:string|null|undefined,label:string)=>v==null?null:safeText(v,160,label);
  const result={query,retailer:clean(input.retailer,'retailer'),category:clean(input.category,'category'),itemId:clean(input.itemId,'item ID')};
  if(result.itemId&&!result.retailer)throw new Error('Exact item lookup requires retailer');
  if(result.itemId&&result.query)throw new Error('Use an exact item lookup or title query');
  return result;
}
export function productFtsQuery(query:string):string {
  const tokens=query.match(/[\p{L}\p{N}]+/gu)??[];
  if(tokens.length<1||tokens.length>6||tokens.some(t=>t.length>40))throw new Error('Use one to six search words');
  return tokens.map(token=>{
    const literal='"'+token+'"*',singular=shoppingSingular(token);
    // An exact singular alternative cannot expand Banana into Bananaland.
    return singular?'('+literal+' OR "'+singular+'")':literal;
  }).join(' AND ');
}
export function productQueryKey(input:ProductQuery):string {
  const q=normalizeProductQuery(input);return JSON.stringify([2,q.query,q.retailer,q.category,q.itemId]);
}
/** Snapshot ceiling and candidates are read by the same statement. Updates are live, not historical snapshots. */
export function buildProductPage(input:ProductQuery,now:number,cursor:ProductCursor|null=null):SqlStatement {
  const q=normalizeProductQuery(input),key=productQueryKey(q);
  if(!Number.isSafeInteger(now)||now<0)throw new Error('Invalid time');
  if(cursor&&(cursor.version!==1||cursor.key!==key||!Number.isSafeInteger(cursor.before)||cursor.before<1||!Number.isSafeInteger(cursor.ceiling)||cursor.ceiling<cursor.before))throw new Error('Invalid product cursor');
  const before=cursor?.before??Number.MAX_SAFE_INTEGER,ceiling=cursor?.ceiling??Number.MAX_SAFE_INTEGER;
  const params:(string|number|null)[]=[],where=['row_id<?','row_id<=?'];
  let candidates='price_products';
  if(q.query){candidates='price_products_fts';where[0]='rowid<?';where[1]='rowid<=?';where.unshift('price_products_fts MATCH ?');params.push(productFtsQuery(q.query));}
  params.push(before,ceiling);
  const pushed=new Set<string>();
  if(!q.query){
    if(q.itemId){where.push('retailer_id=?','item_id=?');params.push(q.retailer,q.itemId);pushed.add('retailer');}
    else if(q.category){where.push('category=?');params.push(q.category);pushed.add('category');}
    else if(q.retailer){where.push('retailer_id=?');params.push(q.retailer);pushed.add('retailer');}
  }
  const row=q.query?'rowid':'row_id';
  const eligible=['p.conflicted=0',"p.state='observed'",'p.product_json IS NOT NULL','p.expires_at>?'];
  const eligibilityParams:(string|number|null)[]=[now];
  if(!pushed.has('retailer')&&q.retailer){eligible.push('p.retailer_id=?');eligibilityParams.push(q.retailer);}
  if(!pushed.has('category')&&q.category){eligible.push('p.category=?');eligibilityParams.push(q.category);}
  return {sql:`WITH candidates AS MATERIALIZED (SELECT ${row} AS scan_id FROM ${candidates} WHERE ${where.join(' AND ')} ORDER BY ${row} DESC LIMIT ${PRODUCT_SCAN_LIMIT})
SELECT c.scan_id,(SELECT COALESCE(MAX(row_id),0) FROM price_products) AS snapshot_ceiling,p.row_id,p.listing_key,p.product_json,p.identity_json,p.first_seen,p.observed_at,p.ingested_at,p.expires_at
FROM candidates c LEFT JOIN price_products p ON p.row_id=c.scan_id AND ${eligible.join(' AND ')} ORDER BY c.scan_id DESC`,params:[...params,...eligibilityParams]};
}
export function finishProductPage(rows:ProductRawRow[],input:ProductQuery,cursor:ProductCursor|null=null,limit=PRODUCT_PAGE_SIZE){
  if(rows.length>PRODUCT_SCAN_LIMIT||!Number.isInteger(limit)||limit<1||limit>24)throw new Error('Invalid product page');
  const items:ProductRawRow[]=[];let consumed=0;
  for(const row of rows){consumed++;if(row.product_json!==null){items.push(row);if(items.length===limit)break;}}
  const more=consumed<rows.length||rows.length===PRODUCT_SCAN_LIMIT;
  const ceiling=cursor?.ceiling??rows[0]?.snapshot_ceiling??0;
  const nextCursor=more&&consumed?{version:1 as const,key:productQueryKey(input),before:rows[consumed-1].scan_id,ceiling}:null;
  const observations=items.map(row=>({version:1 as const,listingKey:row.listing_key!,identity:JSON.parse(row.identity_json!) as ProductObservation['identity'],state:'observed' as const,observedAt:new Date(row.observed_at!).toISOString(),ingestedAt:new Date(row.ingested_at!).toISOString(),expiresAt:row.expires_at!,product:{...JSON.parse(row.product_json!),firstSeen:new Date(row.first_seen!).toISOString(),validUntil:row.expires_at!}}));
  return {observations,nextCursor,hasMore:!!nextCursor,scanned:consumed,total:null};
}
export function buildProductLookup(listingKey:string,now:number):SqlStatement {
  if(!Number.isSafeInteger(now)||now<0)throw new Error('Invalid time');
  return {sql:`SELECT listing_key,identity_json,product_json,state,conflicted,first_seen,observed_at,ingested_at,expires_at FROM price_products WHERE listing_key=? AND expires_at>? AND conflicted=0`,params:[safeText(listingKey,160,'listing key'),now]};
}
/** Safe only because domain validation and SQL reject every already-expired observation. */
export function buildProductCleanup(now:number):SqlStatement {
  if(!Number.isSafeInteger(now)||now<0)throw new Error('Invalid time');
  return {sql:`DELETE FROM price_products WHERE row_id IN (SELECT row_id FROM price_products WHERE observed_at<=? AND expires_at<=? ORDER BY observed_at,row_id LIMIT 500)`,params:[now-3600000,now]};
}
