import {collectPennyLeads, PENNY_LEAD_SOURCES, type PennyLeadSnapshot} from './penny-lead-sources';
import {PENNY_LEAD_LOCK, type createPennyLeadRepository} from './penny-lead-repository';
import {digest} from './security';
import {matchesEtag} from './http';

type Repository = ReturnType<typeof createPennyLeadRepository>;
export function createPennyLeadService(deps: {
  repository: Repository; claim: (name: string, owner: string, ttl: number) => Promise<boolean>;
  release: (name: string, owner: string) => Promise<void>;
  collect?: typeof collectPennyLeads; now?: () => number;
}) {
  return async function scanPennyLeads(): Promise<PennyLeadSnapshot> {
    const clock = deps.now ?? Date.now;
    let previous = await deps.repository.read(clock());
    if (previous.sources.length === 2 && previous.sources.every(source => Date.parse(source.nextCheckAt) > clock())) return previous;
    const owner = crypto.randomUUID();
    if (!await deps.claim(PENNY_LEAD_LOCK, owner, 180000)) return previous;
    try {
      previous = await deps.repository.read(clock());
      const snapshot = await (deps.collect ?? collectPennyLeads)(previous);
      return await deps.repository.publish(owner, snapshot, clock()) ? snapshot : deps.repository.read(clock());
    } finally { await deps.release(PENNY_LEAD_LOCK, owner); }
  };
}

export function pennyLeadScanSummary(snapshot: PennyLeadSnapshot, now = Date.now()) {
  const sources = snapshot.sources.map(source => ({id: `penny-leads:${source.id}`, name: `${PENNY_LEAD_SOURCES[source.id].name} penny leads`,
    state: source.status === 'ok' ? 'live' as const : 'error' as const, count: source.count, checkedAt: source.checkedAt,
    ...(source.lastSuccessAt ? {lastSuccess: source.lastSuccessAt} : {}), message: source.message, nextCheck: Date.parse(source.nextCheckAt), failures: source.failures}));
  return {sources, nextCheck: Math.max(now + 2000, Math.min(now + 30000, ...sources.map(source => source.nextCheck)))};
}

export function createPennyLeadApi(read: (now: number) => Promise<PennyLeadSnapshot>, clock = Date.now) {
  return async function GET(request: Request) {
    const params = new URL(request.url).searchParams;
    const store = params.get('store');
    if (request.url.length > 300 || [...params.keys()].some(key => key !== 'store') || params.getAll('store').length > 1 ||
      (store !== null && store !== 'homedepot' && store !== 'dollargeneral')) {
      return Response.json({error: 'Use one optional store filter: homedepot or dollargeneral.'}, {status: 400, headers: {'Cache-Control': 'no-store'}});
    }
    try {
      const now = clock();
      const snapshot = await read(now);
      const content = {leads: snapshot.leads.filter(lead => store === null || lead.retailerId === store), sources: snapshot.sources,
        store, nextPollMs: 2000};
      const etag = `"${await digest(JSON.stringify(content))}"`;
      const headers = {'Cache-Control': 'private, no-cache', ETag: etag, 'X-Content-Type-Options': 'nosniff', 'X-Penny-Checked-At': new Date(now).toISOString()};
      if (matchesEtag(request.headers.get('if-none-match'), etag)) return new Response(null, {status: 304, headers});
      return Response.json({...content, asOf: new Date(now).toISOString()}, {headers});
    } catch {
      return Response.json({error: 'Penny leads are temporarily unavailable.'}, {status: 503, headers: {'Cache-Control': 'no-store', 'Retry-After': '5'}});
    }
  };
}
