// Project large scan bookkeeping and publisher bodies inside D1. The feed only
// needs public source state and each report's expiry; the full records stay stored.
export const SOURCE_SUMMARIES_SQL = `SELECT json_remove(value,'$.scopeIds','$.cursor') AS value
FROM price_records WHERE kind='source' AND (expires_at IS NULL OR expires_at>?) LIMIT 1000`;

export const PUBLISHER_EXPIRIES_SQL = `SELECT json_extract(value,'$.retailerId') AS retailer_id,
(SELECT json_group_array(CASE WHEN entry.type='object' THEN
   CASE WHEN json_type(entry.value,'$.validUntil')='text' THEN json_extract(entry.value,'$.validUntil') END END)
 FROM json_each(CASE WHEN json_type(price_records.value,'$.entries')='array'
   THEN json_extract(price_records.value,'$.entries') ELSE '[]' END) AS entry) AS expiries
FROM price_records WHERE kind='publisher-feed' AND (expires_at IS NULL OR expires_at>?) LIMIT 1000`;

export type PublisherExpiries = {retailerId:string;expiries:(string|null)[]};
export function publisherExpiryValues(entries:unknown):(string|null)[]{
  if(!Array.isArray(entries))return [];
  return entries.map(entry=>entry&&typeof entry==='object'&&!Array.isArray(entry)&&typeof entry.validUntil==='string'?entry.validUntil:null);
}
