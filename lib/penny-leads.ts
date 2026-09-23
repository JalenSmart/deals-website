export type PennyLeadDate = {value: string; precision: 'instant' | 'day'};
export type PennyLead = {
  id: string;
  kind: 'community-lead' | 'publisher-lead';
  sourceId: string;
  sourceName: string;
  sourceUrl: string;
  retailerId: string;
  retailerName: string;
  title: string;
  priceCents: 1;
  currency: 'USD';
  productId: string;
  productIdType: 'sku' | 'upc';
  productUrl: string | null;
  reportedAt: PennyLeadDate;
  firstReportedAt?: PennyLeadDate;
  firstSeenAt: string;
  lastSeenAt: string;
  reportCount?: number;
  states: string[];
  cities: {state: string; city: string; count: number}[];
  availability: 'unknown';
  priceTerms: string[];
};

export const PENNY_LEAD_MAX_AGE_MS = 30 * 86400000;
export const PENNY_LEAD_CACHE_TTL_MS = 24 * 3600000;

export function pennyLeadDate(value: unknown, now: number): PennyLeadDate | null {
  if (typeof value !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const at = Date.parse(`${value}T00:00:00.000Z`);
    if (!Number.isFinite(at) || new Date(at).toISOString().slice(0, 10) !== value ||
      value > new Date(now).toISOString().slice(0, 10)) return null;
    return {value, precision: 'day'};
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const calendar = Date.parse(`${value.slice(0, 10)}T00:00:00.000Z`);
  if (!Number.isFinite(calendar) || new Date(calendar).toISOString().slice(0, 10) !== value.slice(0, 10) ||
    Number(value.slice(11, 13)) > 23 || Number(value.slice(14, 16)) > 59 || Number(value.slice(17, 19)) > 59) return null;
  const at = Date.parse(value);
  return Number.isFinite(at) && at <= now ? {value, precision: 'instant'} : null;
}

export function isRecentPennyLead(lead: PennyLead, now: number) {
  const reported = pennyLeadDate(lead.reportedAt?.value, now);
  const lastSeen = Date.parse(lead.lastSeenAt);
  const firstSeen = Date.parse(lead.firstSeenAt);
  return !!reported && reported.precision === lead.reportedAt.precision &&
    now - Date.parse(reported.value) < PENNY_LEAD_MAX_AGE_MS &&
    Number.isFinite(lastSeen) && lastSeen <= now && now - lastSeen < PENNY_LEAD_CACHE_TTL_MS &&
    Number.isFinite(firstSeen) && firstSeen <= lastSeen && lead.priceCents === 1 && lead.currency === 'USD';
}

// A partial public page is not proof that previously observed products were withdrawn.
export function mergePennyLeads(previous: readonly PennyLead[], incoming: readonly PennyLead[], now: number) {
  const rows = new Map(previous.filter(row => isRecentPennyLead(row, now)).map(row => [row.id, row]));
  for (const lead of incoming) {
    if (!isRecentPennyLead(lead, now)) continue;
    const prior = rows.get(lead.id);
    rows.set(lead.id, {...lead, firstSeenAt: prior?.firstSeenAt ?? lead.firstSeenAt});
  }
  return [...rows.values()].sort((a, b) => Date.parse(b.reportedAt.value) - Date.parse(a.reportedAt.value) || a.id.localeCompare(b.id)).slice(0, 300);
}
