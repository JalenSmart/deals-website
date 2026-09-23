import {z} from 'zod';
import {DB_NOW_SQL} from './public-collector-atomic.mjs';
import {mergePennyLeads} from './penny-leads';
import type {PennyLeadSnapshot} from './penny-lead-sources';

export const PENNY_LEAD_RECORD_KEY = 'penny-leads:snapshot:v1';
export const PENNY_LEAD_LOCK = 'penny-leads';
const date = z.object({value: z.string().max(40), precision: z.enum(['instant', 'day'])});
const sourceId = z.enum(['pennycentral', 'kcl-dollar-general']);
const snapshotSchema = z.object({
  leads: z.array(z.object({
    id: z.string().max(100), kind: z.enum(['community-lead', 'publisher-lead']), sourceId,
    sourceName: z.string().max(80), sourceUrl: z.string().url().max(300), retailerId: z.enum(['homedepot', 'dollargeneral']), retailerName: z.string().max(80),
    title: z.string().min(3).max(500), priceCents: z.literal(1), currency: z.literal('USD'), productId: z.string().regex(/^\d{6,14}$/),
    productIdType: z.enum(['sku', 'upc']), productUrl: z.string().url().max(300).nullable(), reportedAt: date, firstReportedAt: date.optional(),
    firstSeenAt: z.string().max(40), lastSeenAt: z.string().max(40), reportCount: z.number().int().nonnegative().optional(),
    states: z.array(z.string().regex(/^[A-Z]{2}$/)).max(51), cities: z.array(z.object({state: z.string().regex(/^[A-Z]{2}$/), city: z.string().max(100), count: z.number().int().positive()})).max(100),
    availability: z.literal('unknown'), priceTerms: z.array(z.string().max(300)).max(5),
  })).max(300),
  sources: z.array(z.object({id: sourceId, status: z.enum(['ok', 'error']), checkedAt: z.string().max(40), lastSuccessAt: z.string().max(40).nullable(),
    nextCheckAt: z.string().max(40), failures: z.number().int().min(0).max(10), count: z.number().int().nonnegative(), message: z.string().max(300)})).max(2),
});

export function decodePennyLeadSnapshot(value: unknown, now: number): PennyLeadSnapshot {
  const parsed = snapshotSchema.parse(value);
  return {leads: mergePennyLeads(parsed.leads, [], now), sources: parsed.sources};
}

export function createPennyLeadRepository(db: D1Database) {
  return {
    async read(now: number): Promise<PennyLeadSnapshot> {
      const row = await db.prepare('SELECT value FROM price_records WHERE key=? AND (expires_at IS NULL OR expires_at>?)')
        .bind(PENNY_LEAD_RECORD_KEY, now).first<{value: string}>();
      return row ? decodePennyLeadSnapshot(JSON.parse(row.value), now) : {leads: [], sources: []};
    },
    async publish(owner: string, snapshot: PennyLeadSnapshot, now: number) {
      const data = decodePennyLeadSnapshot(snapshot, now);
      const result = await db.prepare(`INSERT INTO price_records(key,kind,value,updated_at,expires_at)
        SELECT ?,'penny-leads',?,${DB_NOW_SQL},? FROM price_locks
        WHERE name=? AND owner=? AND until>${DB_NOW_SQL}
        ON CONFLICT(key) DO UPDATE SET kind=excluded.kind,value=excluded.value,updated_at=excluded.updated_at,expires_at=excluded.expires_at`)
        .bind(PENNY_LEAD_RECORD_KEY, JSON.stringify(data), now + 7 * 86400000, PENNY_LEAD_LOCK, owner).run();
      return result.meta.changes === 1;
    },
  };
}
