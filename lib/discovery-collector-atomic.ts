import {DB_NOW_SQL} from './public-collector-atomic.mjs';
import {OFFICIAL_DISCOVERY_KIND,officialDiscoveryKey,validateOfficialDiscoveryFeed,type OfficialDiscoveryFeed} from './official-coupon-discoveries';
import type {ScanStatus} from './scanner';

export type DiscoveryCompletion={source:string;owner:string;revision:string;status:ScanStatus;discoveryFeeds?:OfficialDiscoveryFeed[]};
const uuid=(value:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export function buildHostedDiscoveryCompletion({source,owner,revision,status,discoveryFeeds}:DiscoveryCompletion,now=Date.now()){
  if(source!=='harborfreight'||!uuid(owner)||!uuid(revision)||owner===revision||status.id!==source||status.count!==0||!['live','error'].includes(status.state)||
    (status.state==='live'?(!discoveryFeeds?.length||discoveryFeeds.length>3):discoveryFeeds!==undefined))throw new TypeError('Invalid coupon discovery completion');
  const feeds=(discoveryFeeds||[]).map(feed=>validateOfficialDiscoveryFeed(feed,now));
  if(new Set(feeds.map(officialDiscoveryKey)).size!==feeds.length)throw new TypeError('Duplicate coupon campaigns');
  const lock=`scanner:${source}`,guard='EXISTS(SELECT 1 FROM price_locks WHERE name=? AND owner=?)';
  const earliestExpiry=feeds.length?Math.min(...feeds.flatMap(feed=>feed.entries.map(row=>row.validUntil))):Number.MAX_SAFE_INTEGER;
  const statements:{sql:string;params:(string|number|null)[]}[]=[{
    sql:`UPDATE price_locks SET owner=? WHERE name=? AND owner=? AND until>${DB_NOW_SQL} AND ?>${DB_NOW_SQL}`,
    params:[revision,lock,owner,earliestExpiry]
  }];
  const record=(key:string,kind:string,value:unknown,expiry:number|null)=>statements.push({
    sql:`INSERT INTO price_records(key,kind,value,updated_at,expires_at)
SELECT ?,?,?,${DB_NOW_SQL},? WHERE ${guard}
ON CONFLICT(key) DO UPDATE SET kind=excluded.kind,value=excluded.value,updated_at=excluded.updated_at,expires_at=excluded.expires_at`,
    params:[key,kind,JSON.stringify(value),expiry,lock,revision]
  });
  for(const feed of feeds)record(officialDiscoveryKey(feed),OFFICIAL_DISCOVERY_KIND,feed,Math.max(...feed.entries.map(row=>row.validUntil)));
  record(`source:${source}`,'source',status,null);
  record('catalog:revision','system',{value:revision},null);
  statements.push({sql:'DELETE FROM price_locks WHERE name=? AND owner=?',params:[lock,revision]});
  return {statements,completionIndex:statements.length-1};
}

export const DISCOVERY_RECORD_LIMIT=16;
export const DISCOVERY_RECORDS_SQL=`SELECT CASE WHEN length(CAST(value AS BLOB))<=250000 THEN value ELSE NULL END AS value
FROM price_records WHERE kind=? AND expires_at>? ORDER BY updated_at DESC,key LIMIT ${DISCOVERY_RECORD_LIMIT+1}`;
export function decodeDiscoveryRecords(rows:{value:string|null}[]):unknown[]{
  if(rows.length>DISCOVERY_RECORD_LIMIT||rows.some(row=>row.value===null))throw new Error('Saved coupon discovery capacity exceeded');
  return rows.map(row=>JSON.parse(row.value!));
}
