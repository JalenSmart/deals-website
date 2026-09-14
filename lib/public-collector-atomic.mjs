const MAX_ROWS = 1000;
const MAX_PAYLOAD_BYTES = 1_800_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOURCE = /^[a-z][a-z0-9-]{0,39}$/;
export const DB_NOW_SQL = "(CAST(strftime('%s','now') AS INTEGER)*1000 + CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const safeValue = "CASE WHEN json_valid(r.value) THEN r.value ELSE '{}' END";

function requireValue(value, message) {
  if (!value) throw new TypeError(message);
}
function timestamp(value, label) {
  const result = typeof value === 'string' ? Date.parse(value) : NaN;
  requireValue(Number.isFinite(result), `${label} must be an ISO-compatible timestamp`);
  return result;
}
function encode(value, label) {
  const json = JSON.stringify(value);
  requireValue(typeof json === 'string' && new TextEncoder().encode(json).length <= MAX_PAYLOAD_BYTES, `${label} exceeds the batch bound`);
  return json;
}

/**
 * Pure D1/SQLite statement builder. Run ALL statements in ONE transaction/D1 batch.
 * revision must be a fresh server-generated UUID for each completion attempt.
 * The route owns source assignment, policy, validation, timestamps and status.
 * Success and failure both call this helper; failures normally provide no deals.
 */
/** @param {{source:string,lease:string,now:number,ttlMs:number,deals?:import('./catalog').Deal[],withdrawIds?:string[],status:import('./scanner').ScanStatus,revision:string,mode?:'public-v1'|'promotions-v1',promotionFeed?:import('./retailer-promotions').RetailerPromotionFeed}} input */
export function buildPublicCollectorCompletion({ source, lease, now, ttlMs, deals = [], withdrawIds = [], status, revision,mode='public-v1',promotionFeed }) {
  requireValue(typeof source === 'string' && SOURCE.test(source), 'Invalid source');
  requireValue(typeof lease === 'string' && UUID.test(lease), 'Invalid lease owner');
  requireValue(typeof revision === 'string' && UUID.test(revision), 'revision must be a fresh UUID');
  requireValue(Number.isSafeInteger(now) && now > 0, 'Invalid server timestamp');
  requireValue(Number.isSafeInteger(ttlMs) && ttlMs > 0 && ttlMs <= 7 * 86400000, 'Invalid server TTL');
  requireValue(Array.isArray(deals) && deals.length <= MAX_ROWS, 'Too many deals');
  requireValue(Array.isArray(withdrawIds) && withdrawIds.length <= MAX_ROWS, 'Too many withdrawals');
  requireValue(status && status.id === source && ['live', 'error'].includes(status.state), 'Status must belong to the source');
  requireValue(mode==='public-v1'||mode==='promotions-v1','Invalid collector mode');
  if(mode==='promotions-v1'){
    requireValue(['officedepot','jcpenney','kohls'].includes(source)&&deals.length===0&&withdrawIds.length===0&&ttlMs===1800000,'Invalid promotion completion');
    requireValue(status.state==='live'?!!promotionFeed:promotionFeed===undefined,'Promotion success requires a complete feed');
  }else requireValue(promotionFeed===undefined,'Product mode cannot publish promotions');
  const promotionJson=promotionFeed===undefined?'':encode(promotionFeed,'Promotions');
  const promotionExpires=promotionFeed?timestamp(promotionFeed.observedAt,'observedAt')+ttlMs:0;
  if(promotionFeed)requireValue(promotionFeed.retailerId===source&&Array.isArray(promotionFeed.entries)&&promotionFeed.entries.length<=50&&promotionFeed.entries.every(row=>row.retailerId===source&&row.observedAt===promotionFeed.observedAt)&&new TextEncoder().encode(promotionJson).length<=250000,'Invalid promotion feed');

  const ids = new Set();
  const lastSeen = new Date(now).toISOString();
  const rows = deals.map(deal => {
    requireValue(deal && typeof deal.id === 'string' && deal.id.startsWith(source + '-') && deal.id.length <= 200, 'Invalid source deal ID');
    requireValue(deal.source === source && deal.retailerId === source, 'Cross-source deal');
    requireValue(!ids.has(deal.id), 'Duplicate deal ID');
    ids.add(deal.id);
    requireValue(Number.isFinite(deal.price) && deal.price >= 0, 'Invalid normalized price');
    requireValue(deal.originalPrice === null || Number.isFinite(deal.originalPrice), 'Invalid normalized reference');
    timestamp(deal.firstSeen, 'firstSeen');
    const observedAt = timestamp(deal.lastChecked, 'lastChecked');
    const endsAt = deal.endsAt ? timestamp(deal.endsAt, 'endsAt') : Infinity;
    return {
      id: deal.id,
      data: JSON.stringify(deal),
      first_seen: deal.firstSeen,
      last_seen: lastSeen,
      expires_at: Math.min(now + ttlMs, observedAt + ttlMs, endsAt),
    };
  });
  const withdraw = [...new Set(withdrawIds)];
  for (const id of withdraw) {
    requireValue(typeof id === 'string' && id.startsWith(source + '-') && id.length <= 200, 'Invalid source withdrawal ID');
    requireValue(!ids.has(id), 'A deal cannot be published and withdrawn together');
  }
  const rowsJson = encode(rows, 'Deals');
  const withdrawJson = encode(withdraw, 'Withdrawals');
  const statusJson = encode(status, 'Status');
  requireValue(new TextEncoder().encode(rowsJson + withdrawJson + statusJson + promotionJson).length <= MAX_PAYLOAD_BYTES, 'Combined completion exceeds the batch bound');

  const lockName = `scanner:${source}`;
  const leaseKey = `collector:public:${source}:lease`;
  const statements = [];
  const add = (sql, params) => statements.push({ sql, params });

  // This first write acquires the SQLite transaction's writer lock. A queued
  // completion must pass the DATABASE clock after it obtains that lock.
  add(`WITH clock AS (SELECT ${DB_NOW_SQL} AS now)
UPDATE price_records AS r
SET value=json_set(${safeValue}, '$.finalizationNonce', ?, '$.transactionNow', (SELECT now FROM clock)),
    updated_at=(SELECT now FROM clock)
WHERE r.key=? AND r.kind='private'
  AND r.expires_at>(SELECT now FROM clock)
  AND json_extract(${safeValue}, '$.lease')=?
  AND json_extract(${safeValue}, '$.source')=?
  AND json_extract(${safeValue}, '$.mode')=?
  AND COALESCE(json_extract(${safeValue}, '$.consumed'),0)=0
  AND json_extract(${safeValue}, '$.finalizationNonce') IS NULL
  AND EXISTS(SELECT 1 FROM price_locks l WHERE l.name=? AND l.owner=? AND l.until>(SELECT now FROM clock))
  AND NOT EXISTS(SELECT 1 FROM json_each(?) AS j JOIN price_deals d ON d.id=json_extract(j.value,'$.id')
    WHERE json_extract(CASE WHEN json_valid(d.data) THEN d.data ELSE '{}' END,'$.source') IS NOT ?)`,
  [revision, leaseKey, lease, source, mode, lockName, lease, rowsJson, source]);

  const guard = `EXISTS(
  SELECT 1 FROM price_locks l JOIN price_records r ON r.key=?
  WHERE l.name=? AND l.owner=? AND r.kind='private'
    AND json_extract(${safeValue}, '$.lease')=?
    AND json_extract(${safeValue}, '$.source')=?
    AND json_extract(${safeValue}, '$.finalizationNonce')=?
    AND COALESCE(json_extract(${safeValue}, '$.consumed'),0)=0
)`;
  const guardParams = [leaseKey, lockName, lease, lease, source, revision];
  const transactionNow = `(SELECT json_extract(value,'$.transactionNow') FROM price_records WHERE key=?)`;

  if (rows.length) add(`INSERT INTO price_deals(id,data,first_seen,last_seen,expires_at)
SELECT json_extract(j.value,'$.id'),json_extract(j.value,'$.data'),json_extract(j.value,'$.first_seen'),json_extract(j.value,'$.last_seen'),json_extract(j.value,'$.expires_at')
FROM json_each(?) AS j WHERE ${guard}
ON CONFLICT(id) DO UPDATE SET
  data=json_set(excluded.data,'$.priceChangedAt',CASE
    WHEN json_extract(price_deals.data,'$.price')<>json_extract(excluded.data,'$.price') OR price_deals.expires_at<=${transactionNow}
      THEN excluded.last_seen
    ELSE COALESCE(json_extract(price_deals.data,'$.priceChangedAt'),price_deals.first_seen) END),
  last_seen=excluded.last_seen,expires_at=excluded.expires_at
WHERE json_extract(price_deals.data,'$.source')=?`,
  [rowsJson, ...guardParams, leaseKey, source]);

  if (withdraw.length) add(`UPDATE price_deals
SET expires_at=${transactionNow}
WHERE id IN (SELECT value FROM json_each(?))
  AND json_extract(data,'$.source')=? AND ${guard}`,
  [leaseKey, withdrawJson, source, ...guardParams]);

  if(promotionFeed)add(`INSERT INTO price_records(key,kind,value,updated_at,expires_at)
SELECT ?,'retailer-promotions',?,${transactionNow},? WHERE ${guard}
ON CONFLICT(key) DO UPDATE SET kind=excluded.kind,value=excluded.value,updated_at=excluded.updated_at,expires_at=excluded.expires_at`,
  [`retailer-promotions:${source}`,promotionJson,leaseKey,promotionExpires,...guardParams]);

  add(`INSERT INTO price_records(key,kind,value,updated_at,expires_at)
SELECT ?,'source',?,${transactionNow},NULL WHERE ${guard}
ON CONFLICT(key) DO UPDATE SET kind=excluded.kind,value=excluded.value,updated_at=excluded.updated_at,expires_at=NULL`,
  [`source:${source}`, statusJson, leaseKey, ...guardParams]);

  add(`INSERT INTO price_records(key,kind,value,updated_at,expires_at)
SELECT 'catalog:revision','system',?,${transactionNow},NULL WHERE ${guard}
ON CONFLICT(key) DO UPDATE SET kind=excluded.kind,value=excluded.value,updated_at=excluded.updated_at,expires_at=NULL`,
  [JSON.stringify({ value: revision }), leaseKey, ...guardParams]);

  // Leave the owner/nonce as a private receipt. Deleting the owned scanner lock
  // below is the one-shot fence; this consumed receipt also blocks a fresh gate.
  add(`UPDATE price_records
SET value=json_set(value,'$.consumed',json('true'),'$.consumedAt',json_extract(value,'$.transactionNow'),'$.completionState',?),
    updated_at=json_extract(value,'$.transactionNow')
WHERE key=? AND ${guard}`, [status.state, leaseKey, ...guardParams]);

  add(`DELETE FROM price_locks
WHERE name=? AND owner=?
  AND EXISTS(SELECT 1 FROM price_records r WHERE r.key=? AND r.kind='private'
    AND json_extract(${safeValue},'$.lease')=?
    AND json_extract(${safeValue},'$.source')=?
    AND json_extract(${safeValue},'$.finalizationNonce')=?
    AND json_extract(${safeValue},'$.consumed')=1)`,
  [lockName, lease, leaseKey, lease, source, revision]);

  return { statements, completionIndex: statements.length - 1 };
}

export function publicCollectorCompletionWon(results, completionIndex = results.length - 1) {
  const changes = results[completionIndex]?.meta?.changes ?? results[completionIndex]?.changes;
  return changes === 1 || changes === 1n;
}
