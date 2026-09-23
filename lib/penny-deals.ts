import type {Condition, Deal, SourceStatus} from './catalog';
import type {LocalReportPublic} from './local-reports';

export const PENNY_POLL_MS = 2000;
export const PENNY_LIMIT = 200;
export type PennyEntry = {
  id: string; kind: 'advertised' | 'local-report'; retailerId: string; retailerName: string;
  title: string; priceCents: 1; currency: 'USD'; observedAt: string; discoveredAt: string;
  expiresAt: string | null; availability: 'in-stock' | 'unknown'; condition: Condition;
  productId?: string; branchName?: string; branchId?: string; address?: string; zip?: string;
  aisle?: string; priceTerms: string[]; url: string | null; dealId?: string; source: string;
};
export type PennyFeed = {
  entries: PennyEntry[]; sources: SourceStatus[]; asOf: string; nextPollMs: number;
  hasMore: boolean; localStatus: 'available' | 'unavailable'; sourceZip: string | null;
};
export function isExactPenny(price: number, currency: string) {
  return currency === 'USD' && price === 0.01;
}
function validTime(value: string, now: number) {
  const at = Date.parse(value);
  return Number.isFinite(at) && at <= now;
}
export function pennyFromDeal(deal: Deal, now: number, zip: string | null = null): PennyEntry | null {
  if (!isExactPenny(deal.price, deal.currency) || deal.availability === 'out-of-stock' ||
    !validTime(deal.lastChecked, now) || !validTime(deal.firstSeen, now) ||
    (deal.availableAt !== null && !validTime(deal.availableAt, now)) ||
    (deal.endsAt !== null && !(Date.parse(deal.endsAt) > now)) ||
    (deal.validUntil !== undefined && !(deal.validUntil > now)) ||
    (zip !== null && deal.sourceLocation?.postalCode !== zip)) return null;
  // A unit price per weight is not the price of a whole item.
  if (deal.priceUnit && /(?:\bper\b|\/)\s*(?:\d+(?:\.\d+)?\s*)?(?:(?:sq\.?|square|linear|lin\.?)\s*)?(?:lbs?|oz|ounces?|pounds?|kg|kilograms?|g|grams?|ml|milliliters?|millilitres?|l|liters?|litres?|gallons?|ft|feet|foot|in|inch(?:es)?|yd|yards?|m|meters?|metres?|cm|centimeters?|centimetres?)\b/i.test(deal.priceUnit)) return null;
  const expiry = Math.min(deal.validUntil ?? Infinity, deal.endsAt ? Date.parse(deal.endsAt) : Infinity);
  const terms = [deal.membershipRequired ? 'Membership required' : null, deal.priceUnit,
    deal.coupon ? `Source coupon terms: ${deal.coupon}` : null, deal.note,
    ...(deal.publisherOffer ? ['Publisher-reported price; retailer checkout has not been verified.'] : [])]
    .filter((value): value is string => typeof value === 'string' && value.length > 0);
  return {
    id: `deal:${deal.id}`, kind: 'advertised', dealId: deal.id, retailerId: deal.retailerId,
    retailerName: deal.retailer, title: deal.title, priceCents: 1, currency: 'USD',
    observedAt: deal.lastChecked, discoveredAt: deal.priceChangedAt && validTime(deal.priceChangedAt, now) ? deal.priceChangedAt : deal.firstSeen,
    expiresAt: Number.isFinite(expiry) ? new Date(expiry).toISOString() : null,
    availability: deal.availability, condition: deal.condition, productId: deal.productIdentity?.itemId,
    branchId: deal.sourceLocation?.storeId, zip: deal.sourceLocation?.postalCode,
    priceTerms: terms, url: `/out/${encodeURIComponent(deal.id)}`, source: deal.source,
  };
}
export function pennyFromReport(report: LocalReportPublic, now: number, zip: string | null = null): PennyEntry | null {
  if (report.currency !== 'USD' || report.priceCents !== 1 || report.outcome !== 'found' ||
    !validTime(report.observedAt, now) || !validTime(report.reviewedAt, now) ||
    !(Date.parse(report.expiresAt) > now) || (zip !== null && report.zip !== zip)) return null;
  return {
    id: `local:${report.id}`, kind: 'local-report', retailerId: report.retailerId, retailerName: report.retailerName,
    title: report.title, priceCents: 1, currency: 'USD', observedAt: report.observedAt,
    discoveredAt: report.reviewedAt, expiresAt: report.expiresAt, availability: 'unknown', condition: report.condition,
    productId: report.productId, branchId: report.branchId, branchName: report.branchName,
    address: report.address, zip: report.zip, aisle: report.aisle ?? undefined,
    priceTerms: [...report.priceTerms], url: report.productUrl, source: 'Reviewed local report',
  };
}
export function pennyEntries(deals: readonly Deal[], reports: readonly LocalReportPublic[], now: number, zip: string | null = null) {
  const rows = [...deals.map(deal => pennyFromDeal(deal, now, zip)), ...reports.map(report => pennyFromReport(report, now, zip))]
    .filter((row): row is PennyEntry => row !== null);
  return [...new Map(rows.map(row => [row.id, row])).values()]
    .sort((a, b) => Date.parse(b.discoveredAt) - Date.parse(a.discoveredAt) || b.id.localeCompare(a.id));
}
export function pennyQuery(params: URLSearchParams) {
  for (const key of params.keys()) if (key !== 'zip' || params.getAll(key).length !== 1) throw new Error('Use only one optional ZIP filter.');
  const zip = params.get('zip');
  if (zip !== null && !/^\d{5}$/.test(zip)) throw new Error('Use a five-digit ZIP.');
  return zip;
}
