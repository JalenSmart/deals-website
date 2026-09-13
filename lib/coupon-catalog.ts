import {isCatalogListingId} from './cart-identity';
import {validProductIdentity} from './product-identity.js';
import type { Deal } from './catalog';
import { discoverPromotions } from './coupons';

export const COUPON_PAGE_SIZE = 24;
// Raw input matches the public feed bound; output limits remain independent.
export const MAX_COUPON_CATALOG_DEALS = 100_000;
export const MAX_COUPON_DEALS = 20_000;
export const MAX_COUPON_ROWS = 50_000;
const MAX_PER_DEAL = 10;
const DEFAULT_MAX_AGE = 12 * 60 * 60 * 1_000;
const GENERIC_REQUIREMENT = 'Applies only to this listed product. Confirm the exact variant, seller, fulfillment, account eligibility and offer terms at checkout; stacking is not verified.';

export type NormalizedCouponCandidate = {
  id: string;
  title: string;
  code: string | null;
  requirements: string[];
  expiresAt?: string;
  additionalSavingCents?: number;
  sourceLabel?: string;
};

export type CouponCandidateRow = {
  catalogListingId?:string; // Separate exact observed-listing scope; not a retailer offer ID.
  productIdentity?:Deal['productIdentity'];
  id: string;
  candidateId: string;
  dealId: string;
  source: string;
  retailerId: string;
  retailer: string;
  title: string;
  category: Deal['category'];
  price: number;
  currency: string;
  checkedAt: string;
  expiresAt: string | null;
  validUntil: number;
  code: string | null;
  label: string;
  requirements: string[];
  scope: 'deal';
  evidence: 'needs-verification';
  origin: 'promotion' | 'coupon-text' | 'source-candidate';
  offerType: 'percent' | 'amount' | 'text';
  value: number | null;
  additionalSavingCents: number | null;
  sourceLabel: string | null;
};

export type CouponProjectionOptions = {
  now: number;
  storageExpiresAt?: ReadonlyMap<string, number>;
  maxAgeMs?: number;
};

export type CouponPageOptions = { now: number; query?: string; retailer?: string; page?: number };
export type CouponCatalogPage = {
  rows: CouponCandidateRow[];
  total: number;
  queryTotal: number;
  page: number;
  pageSize: 24;
  totalPages: number;
  nextPage: number | null;
  retailers: { id: string; name: string; count: number }[];
  validUntil: number | null;
};

const fold = (value: string) => value.normalize('NFKC').toLowerCase();
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const millis = (value: unknown) => typeof value === 'string' && value.length <= 64 ? Date.parse(value) : NaN;
const timestamp = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0 && (value as number) <= 8_640_000_000_000_000;
function boundedText(value: unknown, max: number, allowEmpty = false): value is string {
  return typeof value === 'string' && value.length <= max && (allowEmpty || value.trim().length > 0) && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
}
function identity(value: unknown, max = 200): value is string {
  if (!boundedText(value, max) || /[\r\n\t]/.test(value)) return false;
  try { encodeURIComponent(value); return true; } catch { return false; }
}
function retailerId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(value);
}
function validCode(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value));
}
function validRequirements(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 10 && value.every(item => boundedText(item, 400));
}
function validateNow(now: number): void {
  if (!timestamp(now)) throw new RangeError('Invalid coupon catalog time');
}
function validProjectedRow(row: CouponCandidateRow): boolean {
  return !!row && typeof row === 'object' && boundedText(row.id, 4_000) && identity(row.candidateId, 300) && identity(row.dealId)
    && retailerId(row.source) && retailerId(row.retailerId) && boundedText(row.retailer, 100) && boundedText(row.title, 1_000)
    && (row.catalogListingId === undefined || isCatalogListingId(row.catalogListingId))
    && (row.productIdentity === undefined || validProductIdentity(row.productIdentity))
    && retailerId(row.category) && boundedText(row.label, 500) && validCode(row.code)
    && Number.isFinite(row.price) && row.price >= 0 && row.price < 1_000_000 && typeof row.currency === 'string' && /^[A-Z]{3}$/.test(row.currency)
    && Array.isArray(row.requirements) && row.requirements.length <= 11 && row.requirements.every(value => boundedText(value, 400))
    && row.scope === 'deal' && row.evidence === 'needs-verification'
    && ['promotion','coupon-text','source-candidate'].includes(row.origin) && ['percent','amount','text'].includes(row.offerType)
    && (row.value === null || (Number.isFinite(row.value) && row.value > 0 && row.value <= 1_000_000 && (row.offerType !== 'percent' || row.value < 100)))
    && (row.additionalSavingCents === null || (Number.isSafeInteger(row.additionalSavingCents) && row.additionalSavingCents >= 0 && row.additionalSavingCents <= 100_000_000))
    && (row.sourceLabel === null || boundedText(row.sourceLabel, 120));
}
function deadline(deal: Deal, options: CouponProjectionOptions): number | null {
  const observed = millis(deal.lastChecked);
  if (!Number.isFinite(observed) || observed > options.now) return null;
  const fromMap = options.storageExpiresAt?.get(deal.id);
  if (options.storageExpiresAt && fromMap === undefined) return null;
  if (fromMap !== undefined && !timestamp(fromMap)) return null;
  if (deal.validUntil !== undefined && !timestamp(deal.validUntil)) return null;
  if (fromMap === undefined && deal.validUntil === undefined) return null;
  const end = deal.endsAt === null ? Infinity : millis(deal.endsAt);
  if (!Number.isFinite(end) && end !== Infinity) return null;
  const until = Math.min(fromMap ?? Infinity, deal.validUntil ?? Infinity, end, observed + (options.maxAgeMs ?? DEFAULT_MAX_AGE));
  return timestamp(until) && until > options.now ? until : null;
}

type SourceEntry = {
  id: string; label: string; code: string | null; requirements: string[];
  expiresAt?: string; origin: CouponCandidateRow['origin'];
  offerType: CouponCandidateRow['offerType']; value: number | null;
  additionalSavingCents?: number; sourceLabel?: string;
};

function entriesFor(deal: Deal): SourceEntry[] {
  const entries: SourceEntry[] = [];
  const normalized = (deal as Deal & { couponCandidates?: NormalizedCouponCandidate[] }).couponCandidates;
  if (normalized !== undefined) {
    if (!Array.isArray(normalized) || normalized.length > MAX_PER_DEAL) return [];
    for (const candidate of normalized) {
      if (!candidate || !identity(candidate.id, 300) || !boundedText(candidate.title, 500) || !validCode(candidate.code) || !validRequirements(candidate.requirements)) continue;
      if (candidate.additionalSavingCents !== undefined && (!Number.isSafeInteger(candidate.additionalSavingCents) || candidate.additionalSavingCents < 0 || candidate.additionalSavingCents > 100_000_000)) continue;
      if (candidate.sourceLabel !== undefined && !boundedText(candidate.sourceLabel, 120)) continue;
      entries.push({ id: candidate.id, label: candidate.title, code: candidate.code, requirements: candidate.requirements, expiresAt: candidate.expiresAt, origin: 'source-candidate', offerType: 'text', value: null, additionalSavingCents: candidate.additionalSavingCents, sourceLabel: candidate.sourceLabel });
    }
  }
  if (deal.promotions !== undefined) {
    if (!Array.isArray(deal.promotions) || deal.promotions.length > MAX_PER_DEAL) return [];
    for (const promotion of deal.promotions) {
      if (!promotion || !identity(promotion.id) || !boundedText(promotion.label, 500) || !validCode(promotion.code) || !validRequirements(promotion.requirements)) continue;
      if (!['percent', 'amount'].includes(promotion.type) || !Number.isFinite(promotion.value) || promotion.value <= 0 || promotion.value > 1_000_000 || (promotion.type === 'percent' && promotion.value >= 100)) continue;
      entries.push({ id: promotion.id, label: promotion.label, code: promotion.code, requirements: promotion.requirements, expiresAt: promotion.expiresAt, origin: 'promotion', offerType: promotion.type, value: promotion.value });
    }
  } else if (normalized === undefined && boundedText(deal.coupon, 500)) {
    const text = deal.coupon.trim();
    if (!/^(?:none|n\/?a|no (?:coupon|promo|offer)|(?:coupon|promo|offer) (?:unavailable|expired))\b/i.test(text)) {
      const discovered = discoverPromotions(deal.source, text);
      if (discovered.length) {
        for (const promotion of discovered) entries.push({ id: promotion.id, label: promotion.label, code: promotion.code, requirements: promotion.requirements, expiresAt: promotion.expiresAt, origin: 'coupon-text', offerType: promotion.type, value: promotion.value });
      } else if (/\b(coupon|promo|clip|cash|cashback|reward|off|save|free)\b/i.test(text) || /\bcode\s*:?\s*[A-Za-z0-9_-]{2,}/i.test(text)) {
        // Preserve supplied coupon text without interpreting notes, amounts or codes.
        entries.push({ id: 'supplied-coupon-text', label: text, code: null, requirements: [], origin: 'coupon-text', offerType: 'text', value: null });
      }
    }
  }
  // Never truncate eligibility requirements or arbitrarily discard competing offers.
  return entries.length <= MAX_PER_DEAL ? entries : [];
}

export function projectCouponCandidates(deals: readonly Deal[], options: CouponProjectionOptions): CouponCandidateRow[] {
  validateNow(options.now);
  const maxAge = options.maxAgeMs ?? DEFAULT_MAX_AGE;
  if (!Number.isSafeInteger(maxAge) || maxAge < 1 || maxAge > DEFAULT_MAX_AGE) throw new RangeError('Invalid coupon maximum age');
  if (!Array.isArray(deals) || deals.length > MAX_COUPON_CATALOG_DEALS) throw new RangeError('Coupon deal input exceeds bounds');

  // Prefer the newest observation even if that newer observation withdraws offers.
  const latest = new Map<string, Deal>();
  const conflicted = new Set<string>();
  for (const deal of deals) {
    if (!deal || !identity(deal.id) || !Number.isFinite(millis(deal.lastChecked))) continue;
    const previous = latest.get(deal.id);
    if (!previous || millis(deal.lastChecked) > millis(previous.lastChecked)) { latest.set(deal.id, deal); conflicted.delete(deal.id); }
    else if (millis(deal.lastChecked) === millis(previous.lastChecked) && deal !== previous) {
      // Equal-time duplicate identities are ambiguous; do not pick by input order.
      conflicted.add(deal.id);
    }
  }
  const output: CouponCandidateRow[] = [];
  let couponDeals = 0;
  for (const deal of latest.values()) {
    if (conflicted.has(deal.id) || !retailerId(deal.source) || !retailerId(deal.retailerId) || !boundedText(deal.retailer, 100) || !boundedText(deal.title, 1_000) || !retailerId(deal.category)) continue;
    if (!Number.isFinite(deal.price) || deal.price < 0 || deal.price >= 1_000_000 || !/^[A-Z]{3}$/.test(deal.currency) || !['in-stock','unknown'].includes(deal.availability)) continue;
    if (deal.availableAt !== null && (!Number.isFinite(millis(deal.availableAt)) || millis(deal.availableAt) > options.now)) continue;
    const baseUntil = deadline(deal, options);
    if (baseUntil === null) continue;
    let projectedDeal = false;
    const rowIds = new Set<string>();
    const entryIds = new Map<string, number>();
    const entries = entriesFor(deal);
    for (const entry of entries) entryIds.set(entry.id, (entryIds.get(entry.id) ?? 0) + 1);
    for (const entry of entries) {
      if (entryIds.get(entry.id)! > 1) continue;
      const expiry = entry.expiresAt === undefined ? Infinity : millis(entry.expiresAt);
      if ((!Number.isFinite(expiry) && expiry !== Infinity) || expiry <= options.now) continue;
      const sourceExpiry = Math.min(expiry, deal.endsAt === null ? Infinity : millis(deal.endsAt));
      const validUntil = Math.min(baseUntil, expiry);
      if (validUntil <= options.now) continue;
      const id = `${encodeURIComponent(deal.id)}:${entry.origin}:${encodeURIComponent(entry.id)}`;
      if (rowIds.has(id)) continue;
      rowIds.add(id);
      const productIdentity=validProductIdentity(deal.productIdentity)&&/^[1-9]\d{0,19}$/.test(deal.productIdentity!.itemId)?{...deal.productIdentity!}:undefined;
      if(deal.productIdentity!==undefined&&!productIdentity)continue;
      // Count only resolved deals that contribute a valid current coupon row.
      if (!projectedDeal) {
        if (++couponDeals > MAX_COUPON_DEALS) throw new RangeError('Coupon-bearing deal projection exceeds bounds');
        projectedDeal = true;
      }
      output.push({ id, candidateId: entry.id, dealId: deal.id, source: deal.source, retailerId: deal.retailerId, retailer: deal.retailer, title: deal.title, category: deal.category, price: deal.price, currency: deal.currency, checkedAt: new Date(millis(deal.lastChecked)).toISOString(), expiresAt: sourceExpiry === Infinity ? null : new Date(sourceExpiry).toISOString(), validUntil, code: entry.code, label: entry.label, requirements: [...new Set([GENERIC_REQUIREMENT, ...entry.requirements])], scope: 'deal', evidence: 'needs-verification', origin: entry.origin, offerType: entry.offerType, value: entry.value, additionalSavingCents: entry.additionalSavingCents ?? null, sourceLabel: entry.sourceLabel ?? null,...(productIdentity?{productIdentity}:{}) });
      if (output.length > MAX_COUPON_ROWS) throw new RangeError('Coupon projection exceeds bounds');
    }
  }
  return output.sort((a, b) => compare(b.checkedAt, a.checkedAt) || compare(fold(a.retailer), fold(b.retailer)) || compare(fold(a.title), fold(b.title)) || compare(a.id, b.id));
}

export function pageCouponCatalog(rows: readonly CouponCandidateRow[], options: CouponPageOptions): CouponCatalogPage {
  validateNow(options.now);
  if (!Array.isArray(rows) || rows.length > MAX_COUPON_ROWS) throw new RangeError('Coupon row input exceeds bounds');
  const query = options.query ?? '';
  if (!boundedText(query, 120, true)) throw new RangeError('Invalid coupon query');
  const selectedRetailer = options.retailer ?? 'all';
  if (selectedRetailer !== 'all' && !retailerId(selectedRetailer)) throw new RangeError('Invalid coupon retailer');
  if (options.page !== undefined && (!Number.isSafeInteger(options.page) || options.page < 1 || options.page > 10_000)) throw new RangeError('Invalid coupon page');
  const tokens = fold(query).trim().split(/\s+/).filter(Boolean);
  const matching = rows.filter(row => validProjectedRow(row) && timestamp(row.validUntil) && row.validUntil > options.now && millis(row.checkedAt) <= options.now && (row.expiresAt === null || millis(row.expiresAt) > options.now) && tokens.every(token => fold(`${row.title} ${row.label} ${row.code ?? ''} ${row.retailer} ${row.source} ${row.category} ${row.requirements.join(' ')}`).includes(token)));
  const counts = new Map<string, { id: string; name: string; count: number }>();
  let validUntil: number | null = null;
  for (const row of matching) {
    const previous = counts.get(row.retailerId);
    if (previous) { previous.count++; if (compare(row.retailer, previous.name) < 0) previous.name = row.retailer; }
    else counts.set(row.retailerId, { id: row.retailerId, name: row.retailer, count: 1 });
    validUntil = Math.min(validUntil ?? Infinity, row.validUntil);
  }
  const filtered = matching.filter(row => selectedRetailer === 'all' || row.retailerId === selectedRetailer).sort((a, b) => compare(b.checkedAt, a.checkedAt) || compare(fold(a.retailer), fold(b.retailer)) || compare(fold(a.title), fold(b.title)) || compare(a.id, b.id));
  const totalPages = Math.ceil(filtered.length / COUPON_PAGE_SIZE);
  const page = Math.min(options.page ?? 1, Math.max(1, totalPages));
  return { rows: filtered.slice((page - 1) * COUPON_PAGE_SIZE, page * COUPON_PAGE_SIZE), total: filtered.length, queryTotal: matching.length, page, pageSize: COUPON_PAGE_SIZE, totalPages, nextPage: page < totalPages ? page + 1 : null, retailers: [...counts.values()].sort((a,b) => compare(fold(a.name), fold(b.name)) || compare(a.id,b.id)), validUntil };
}

export function buildCouponCatalog(deals: readonly Deal[], options: CouponProjectionOptions & CouponPageOptions): CouponCatalogPage {
  return pageCouponCatalog(projectCouponCandidates(deals, options), options);
}
