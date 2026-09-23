import type {Deal} from './catalog';
import {PENNY_LIMIT, pennyFromDeal, pennyFromReport} from './penny-deals';
import {publicObservation, type LocalReportPublic} from './local-reports';

export const PENNY_DEALS_PREDICATE = "json_extract(data,'$.price')=0.01 AND json_extract(data,'$.currency')='USD'";
export const PENNY_REPORTS_PREDICATE = "r.state='approved' AND json_extract(r.public_json,'$.priceCents')=1 AND json_extract(r.public_json,'$.currency')='USD' AND json_extract(r.public_json,'$.outcome')='found'";
export function createPennyRepository(db: D1Database) {
  return {
    async deals(now: number, zip: string | null) {
      const deals: Deal[] = [];
      let before: {sort_key: string; id: string} | null = null;
      // Page only indexed penny candidates. Rejected unit prices must not fill the page.
      do {
        const rows: {id: string; data: string; first_seen: string; expires_at: number; sort_key: string}[] = (await db.prepare(`SELECT id,data,first_seen,expires_at,COALESCE(json_extract(data,'$.priceChangedAt'),first_seen) sort_key FROM price_deals
          WHERE ${PENNY_DEALS_PREDICATE} AND expires_at>?1
          AND COALESCE(json_extract(data,'$.availability'),'unknown')!='out-of-stock'
          AND unixepoch(first_seen,'subsec')<=?1/1000.0
          AND unixepoch(json_extract(data,'$.lastChecked'),'subsec')<=?1/1000.0
          AND (json_extract(data,'$.availableAt') IS NULL OR unixepoch(json_extract(data,'$.availableAt'),'subsec')<=?1/1000.0)
          AND (json_extract(data,'$.endsAt') IS NULL OR unixepoch(json_extract(data,'$.endsAt'),'subsec')>?1/1000.0)
          AND (?2 IS NULL OR json_extract(data,'$.sourceLocation.postalCode')=?2)
          AND (?3 IS NULL OR COALESCE(json_extract(data,'$.priceChangedAt'),first_seen)<?3 OR (COALESCE(json_extract(data,'$.priceChangedAt'),first_seen)=?3 AND id<?4))
          ORDER BY sort_key DESC,id DESC LIMIT ?5`)
          .bind(now, zip, before?.sort_key ?? null, before?.id ?? null, PENNY_LIMIT + 1)
          .all<{id: string; data: string; first_seen: string; expires_at: number; sort_key: string}>()).results;
        for (const row of rows) {
          const deal = {...JSON.parse(row.data), firstSeen: row.first_seen, validUntil: row.expires_at} as Deal;
          if (pennyFromDeal(deal, now, zip)) deals.push(deal);
          if (deals.length > PENNY_LIMIT) return deals;
        }
        if (rows.length <= PENNY_LIMIT) break;
        before = rows[rows.length - 1];
      } while (before);
      return deals;
    },
    async reports(now: number, zip: string | null) {
      const rows = (await db.prepare(`SELECT r.id,r.public_json,r.reviewed_at FROM price_local_reports r JOIN price_local_heads h ON h.identity_key=r.identity_key AND h.report_id=r.id WHERE ${PENNY_REPORTS_PREDICATE} AND r.expires_at>?1 AND r.observed_at<=?1 AND r.reviewed_at<=?1 AND unixepoch(json_extract(r.public_json,'$.observedAt'),'subsec')<=?1/1000.0 AND unixepoch(json_extract(r.public_json,'$.expiresAt'),'subsec')>?1/1000.0 AND (?2 IS NULL OR r.zip=?2) ORDER BY r.reviewed_at DESC,r.id DESC LIMIT ?3`)
        .bind(now, zip, PENNY_LIMIT + 1).all<{id: string; public_json: string; reviewed_at: number}>()).results;
      return rows.map(row => ({...publicObservation(JSON.parse(row.public_json)), id: row.id, reviewedAt: new Date(row.reviewed_at).toISOString()} as LocalReportPublic))
        .filter(report => pennyFromReport(report, now, zip) !== null);
    },
  };
}
