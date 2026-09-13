import {env} from 'cloudflare:workers';
import {validateProductObservation,observationFingerprint,PRODUCT_BATCH_LIMIT,type ProductObservation} from './product-domain';
import {buildProductWrites,buildProductPage,finishProductPage,buildProductLookup,buildProductCleanup,type ProductCursor,type ProductQuery,type ProductRawRow} from './product-sql';

function database(){const db=(env as unknown as {DB?:D1Database}).DB;if(!db)throw new Error('Product storage is not connected');return db;}
export async function writeProductObservations(input:readonly ProductObservation[]){
  if(!Array.isArray(input)||input.length>PRODUCT_BATCH_LIMIT)throw new Error('Invalid product observation batch');
  if(!input.length)return;
  const now=Date.now(),rows=await Promise.all(input.map(async value=>{const observation=await validateProductObservation(value,{now});return {observation,fingerprint:await observationFingerprint(observation)};}));
  const db=database(),statements=buildProductWrites(rows,now).map(statement=>db.prepare(statement.sql).bind(...statement.params));
  // Every product in one observed source page commits or rolls back together.
  await db.batch(statements);
  await cleanupProducts().catch(()=>undefined);
}
export async function readProductPage(query:ProductQuery,cursor:ProductCursor|null,limit:number,now=Date.now()){
  const statement=buildProductPage(query,now,cursor),result=await database().prepare(statement.sql).bind(...statement.params).all<ProductRawRow>();
  const page=finishProductPage(result.results,query,cursor,limit);
  const observations=await Promise.all(page.observations.map(value=>validateProductObservation(value,{now})));
  return {...page,observations};
}
export async function readProductObservation(key:string,now=Date.now()):Promise<ProductObservation|null>{
  if(!/^wm1_[a-f0-9]{64}$/.test(key))throw new TypeError('Invalid product listing');
  const statement=buildProductLookup(key,now),row=await database().prepare(statement.sql).bind(...statement.params).first<Record<string,unknown>>();
  if(!row||row.state!=='observed'||!row.product_json)return null;
  return validateProductObservation({version:1,listingKey:row.listing_key,identity:JSON.parse(row.identity_json as string),state:'observed',product:{...JSON.parse(row.product_json as string),firstSeen:new Date(row.first_seen as number).toISOString()},observedAt:new Date(row.observed_at as number).toISOString(),ingestedAt:new Date(row.ingested_at as number).toISOString(),expiresAt:row.expires_at},{now});
}
export async function readProductObservations(keys:readonly string[],now=Date.now()){
  if(keys.length>50||keys.some(key=>!/^wm1_[a-f0-9]{64}$/.test(key)))throw new TypeError('Choose up to 50 product listings');
  if(!keys.length)return [];
  const result=await database().prepare(`SELECT listing_key,identity_json,product_json,first_seen,observed_at,ingested_at,expires_at FROM price_products WHERE listing_key IN (${keys.map(()=>'?').join(',')}) AND expires_at>? AND conflicted=0 AND state='observed' AND product_json IS NOT NULL`).bind(...keys,now).all<Record<string,unknown>>();
  return Promise.all(result.results.map(row=>validateProductObservation({version:1,listingKey:row.listing_key,identity:JSON.parse(row.identity_json as string),state:'observed',product:{...JSON.parse(row.product_json as string),firstSeen:new Date(row.first_seen as number).toISOString()},observedAt:new Date(row.observed_at as number).toISOString(),ingestedAt:new Date(row.ingested_at as number).toISOString(),expiresAt:row.expires_at},{now})));
}
export async function cleanupProducts(){const statement=buildProductCleanup(Date.now());await database().prepare(statement.sql).bind(...statement.params).run();}
