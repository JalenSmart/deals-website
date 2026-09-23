import {load} from 'cheerio';
import {request, SourceError} from './retailer-core';
import {isRecentPennyLead, mergePennyLeads, pennyLeadDate, type PennyLead, type PennyLeadDate} from './penny-leads';

export const PENNY_LEAD_SOURCES = {
  pennycentral: {
    id: 'pennycentral', name: 'PennyCentral', url: 'https://www.pennycentral.com/penny-list', intervalMs: 300000,
    accessNote: 'Public HTML only; robots allows this page. Terms prohibit scraping and redistribution; this is not a licensed data feed.',
    policyUrl: 'https://www.pennycentral.com/terms-of-service',
  },
  'kcl-dollar-general': {
    id: 'kcl-dollar-general', name: 'The Krazy Coupon Lady', url: 'https://thekrazycouponlady.com/tips/store-hacks/dollar-general-penny-list', intervalMs: 900000,
    accessNote: 'Public article; robots allows this path for general crawlers. Factual product identifiers only, with source attribution.',
    policyUrl: 'https://thekrazycouponlady.com/robots.txt',
  },
} as const;
export type PennyLeadSourceId = keyof typeof PENNY_LEAD_SOURCES;
export type PennyLeadSourceState = {
  id: PennyLeadSourceId;
  status: 'ok' | 'error';
  checkedAt: string;
  lastSuccessAt: string | null;
  nextCheckAt: string;
  failures: number;
  count: number;
  message: string;
};
export type PennyLeadSnapshot = {leads: PennyLead[]; sources: PennyLeadSourceState[]};
type JsonObject = Record<string, unknown>;
const object = (value: unknown): value is JsonObject => !!value && typeof value === 'object' && !Array.isArray(value);
const compact = (value: string) => value.replace(/\s+/g, ' ').trim();
const STATES = new Set('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'.split(' '));

function base(sourceId: PennyLeadSourceId, now: number) {
  const source = PENNY_LEAD_SOURCES[sourceId];
  return {sourceId, sourceName: source.name, sourceUrl: source.url, priceCents: 1 as const, currency: 'USD' as const,
    firstSeenAt: new Date(now).toISOString(), lastSeenAt: new Date(now).toISOString(), availability: 'unknown' as const};
}

function publicItems(html: string): unknown[] {
  if (html.length > 8 * 1024 * 1024) throw new Error('PennyCentral public page exceeds size limit');
  const $ = load(html);
  let stream = '';
  $('script').each((_, element) => {
    const match = ($(element).html() ?? '').trim().match(/^self\.__next_f\.push\((\[.*\])\);?$/s);
    if (!match) return;
    try { const part = JSON.parse(match[1]); if (part[0] === 1 && typeof part[1] === 'string') stream += part[1]; } catch { /* Not a JSON flight chunk. */ }
  });
  for (const line of stream.split('\n')) {
    if (!line.includes('"initialItems"')) continue;
    try {
      const part: unknown = JSON.parse(line.slice(line.indexOf(':') + 1));
      if (Array.isArray(part) && object(part[3]) && Array.isArray(part[3].initialItems)) {
        return [...part[3].initialItems, ...(Array.isArray(part[3].hotItems) ? part[3].hotItems : [])].slice(0, 250);
      }
    } catch { /* A missing complete payload fails closed below. */ }
  }
  throw new Error('PennyCentral public item payload missing; source markup may have changed');
}

export function parsePennyCentral(html: string, now: number): PennyLead[] {
  const leads: PennyLead[] = [];
  for (const row of publicItems(html)) {
    if (!object(row) || row.price !== 0.01 || typeof row.sku !== 'string' || !/^\d{6,12}$/.test(row.sku) ||
      typeof row.name !== 'string' || compact(row.name).length < 3 || row.name.length > 500) continue;
    const reportedAt = pennyLeadDate(row.lastSeenAt, now);
    if (!reportedAt) continue;
    const firstReportedAt = pennyLeadDate(row.firstReportedAt, now);
    const locations = object(row.locations) ? Object.entries(row.locations).filter(([state, count]) => STATES.has(state) && Number.isSafeInteger(count) && Number(count) > 0) : [];
    const cities: PennyLead['cities'] = [];
    if (object(row.cityLocations)) for (const [state, values] of Object.entries(row.cityLocations)) {
      if (!STATES.has(state) || !object(values)) continue;
      for (const [city, count] of Object.entries(values)) if (city.length > 1 && city.length <= 100 && Number.isSafeInteger(count) && Number(count) > 0) cities.push({state, city, count: Number(count)});
    }
    let productUrl: string | null = null;
    try {
      const url = new URL(String(row.homeDepotUrl));
      if (url.protocol === 'https:' && url.hostname === 'www.homedepot.com' && /^\/p\/(?:[^/]+\/)?\d{9}$/.test(url.pathname)) productUrl = `${url.origin}${url.pathname}`;
    } catch { /* A source link is still supplied when a product link is absent. */ }
    const lead: PennyLead = {...base('pennycentral', now), id: `pennycentral:${row.sku}`, kind: 'community-lead',
      retailerId: 'homedepot', retailerName: 'Home Depot', title: compact(row.name), productId: row.sku, productIdType: 'sku', productUrl,
      reportedAt, ...(firstReportedAt ? {firstReportedAt} : {}), reportCount: locations.reduce((total, [, count]) => total + Number(count), 0),
      states: locations.map(([state]) => state), cities: cities.slice(0, 100),
      priceTerms: ['Community-reported penny price; store price and stock are unverified.', 'Report date is the latest report across locations, not a timestamp for each listed city.']};
    if (isRecentPennyLead(lead, now)) leads.push(lead);
  }
  return [...new Map(leads.map(lead => [lead.id, lead])).values()];
}

function articleDate(html: string, now: number): PennyLeadDate | null {
  const $ = load(html);
  const text = $('body').text();
  const match = text.match(/Updated\s+([A-Z][a-z]{2,8})\.?\s+(\d{1,2}),\s*(20\d{2})/);
  if (!match) return null;
  const at = Date.parse(`${match[1]} ${match[2]}, ${match[3]} 00:00:00 GMT`);
  return Number.isFinite(at) ? pennyLeadDate(new Date(at).toISOString().slice(0, 10), now) : null;
}

export function parseKclDollarGeneral(html: string, now: number): PennyLead[] {
  if (html.length > 8 * 1024 * 1024) throw new Error('Publisher penny page exceeds size limit');
  const $ = load(html);
  const updated = articleDate(html, now);
  const heading = $('h2').filter((_, element) => /^This Week.s Dollar General Penny List$/i.test(compact($(element).text()))).first();
  if (!updated || !heading.length) throw new Error('Publisher current penny list or update date missing');
  const section = heading.nextUntil('h2');
  const sectionText = compact(section.text());
  if (/\bno (?:new )?penny (?:items|list)\b/i.test(sectionText)) return [];
  const dateMatch = sectionText.match(/Penny Items\s+([A-Za-z]+)\.?\s+(\d{1,2})(?:,?\s+(20\d{2}))?/);
  if (!dateMatch) throw new Error('Publisher current penny list date missing');
  let year = Number(dateMatch[3] || updated.value.slice(0, 4));
  let at = Date.parse(`${dateMatch[1]} ${dateMatch[2]}, ${year} 00:00:00 GMT`);
  // A January article may still show the preceding December list.
  if (!dateMatch[3] && at - Date.parse(updated.value) > 180 * 86400000) at = Date.parse(`${dateMatch[1]} ${dateMatch[2]}, ${--year} 00:00:00 GMT`);
  const reportedAt = Number.isFinite(at) ? pennyLeadDate(new Date(at).toISOString().slice(0, 10), now) : null;
  if (!reportedAt) return [];
  const leads: PennyLead[] = [];
  section.find('li').each((_, element) => {
    const match = compact($(element).text()).match(/^(.{3,400}?)\s*[—–-]\s*(?:UPC\s*:?\s*)?(\d{8,14})$/i);
    if (!match) return;
    const lead: PennyLead = {...base('kcl-dollar-general', now), id: `kcl-dollar-general:${match[2]}`, kind: 'publisher-lead',
      retailerId: 'dollargeneral', retailerName: 'Dollar General', title: match[1], productId: match[2], productIdType: 'upc', productUrl: null,
      reportedAt, states: [], cities: [], priceTerms: ['Publisher penny-list lead; verify the exact barcode, price, and stock at your store.']};
    if (isRecentPennyLead(lead, now)) leads.push(lead);
  });
  if (!leads.length && now - at < 30 * 86400000) throw new Error('Publisher penny list contained no supported product identifiers');
  return [...new Map(leads.map(lead => [lead.id, lead])).values()];
}

export function createPennyLeadCollector(fetchPage: typeof request = request, clock = Date.now) {
  return async function collect(previous: PennyLeadSnapshot = {leads: [], sources: []}): Promise<PennyLeadSnapshot> {
    let leads = mergePennyLeads(previous.leads, [], clock());
    const sources: PennyLeadSourceState[] = [];
    // Only two bounded public requests; scheduler persistence provides the cross-worker cache.
    for (const id of Object.keys(PENNY_LEAD_SOURCES) as PennyLeadSourceId[]) {
      const now = clock();
      const source = PENNY_LEAD_SOURCES[id];
      const prior = previous.sources.find(state => state.id === id);
      if (prior && Date.parse(prior.nextCheckAt) > now) { sources.push(prior); continue; }
      try {
        const html = await (await fetchPage(source.url)).text();
        const fetchedAt = clock();
        const incoming = id === 'pennycentral' ? parsePennyCentral(html, fetchedAt) : parseKclDollarGeneral(html, fetchedAt);
        leads = mergePennyLeads(leads, incoming, fetchedAt);
        sources.push({id, status: 'ok', checkedAt: new Date(fetchedAt).toISOString(), lastSuccessAt: new Date(fetchedAt).toISOString(),
          nextCheckAt: new Date(fetchedAt + source.intervalMs).toISOString(), failures: 0, count: incoming.length,
          message: `${incoming.length} dated penny leads from the public ${id === 'pennycentral' ? 'first-page and trending results' : 'current weekly list'}; store stock unverified`});
      } catch (error) {
        const failures = Math.min((prior?.failures ?? 0) + 1, 10);
        const retry = error instanceof SourceError ? error.retryAfterMs : 0;
        const delay = Math.min(86400000, Math.max(source.intervalMs * 2 ** Math.min(failures - 1, 6), retry));
        sources.push({id, status: 'error', checkedAt: new Date(now).toISOString(), lastSuccessAt: prior?.lastSuccessAt ?? null,
          nextCheckAt: new Date(now + delay).toISOString(), failures, count: 0,
          message: error instanceof Error ? error.message.slice(0, 250) : 'Public penny lead source unavailable'});
      }
    }
    return {leads: mergePennyLeads(leads, [], clock()), sources};
  };
}

export const collectPennyLeads = createPennyLeadCollector();
