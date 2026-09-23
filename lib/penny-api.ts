import type {Deal, SourceStatus} from './catalog';
import type {LocalReportPublic} from './local-reports';
import {digest} from './security';
import {matchesEtag} from './http';
import {PENNY_LIMIT, PENNY_POLL_MS, pennyEntries, pennyQuery, type PennyFeed} from './penny-deals';

type Dependencies = {
  deals: (now: number, zip: string | null) => Promise<Deal[]>;
  reports: (now: number, zip: string | null) => Promise<LocalReportPublic[]>;
  sources: () => Promise<SourceStatus[]>;
  now?: () => number;
};
export function createPennyApi(deps: Dependencies) {
  return async function GET(request: Request) {
    let zip: string | null;
    try {
      if (request.url.length > 300) throw new Error('Query is too long.');
      zip = pennyQuery(new URL(request.url).searchParams);
    } catch (error) {
      return Response.json({error: (error as Error).message}, {status: 400, headers: {'Cache-Control': 'no-store'}});
    }
    try {
      const now = (deps.now ?? Date.now)();
      const results = await Promise.allSettled([deps.deals(now, zip), deps.reports(now, zip), deps.sources()] as const);
      const [dealResult, reportResult, sourceResult] = results;
      if (dealResult.status === 'rejected' || sourceResult.status === 'rejected') throw new Error('Penny feed unavailable');
      const localStatus = reportResult.status === 'fulfilled' ? 'available' : 'unavailable';
      const reports = reportResult.status === 'fulfilled' ? reportResult.value : [];
      const all = pennyEntries(dealResult.value, reports, now, zip);
      const sources = sourceResult.value.map(({id, name, state, count, checkedAt, lastSuccess, message}) => ({id, name, state, count, checkedAt, lastSuccess, message}));
      const content = {entries: all.slice(0, PENNY_LIMIT), sources, nextPollMs: PENNY_POLL_MS,
        hasMore: all.length > PENNY_LIMIT,
        localStatus, sourceZip: zip};
      const etag = `"${await digest(JSON.stringify(content))}"`;
      const headers = {'Cache-Control': 'private, no-cache', ETag: etag, Vary: 'Cookie',
        'X-Content-Type-Options': 'nosniff', 'X-Penny-Checked-At': new Date(now).toISOString()};
      if (matchesEtag(request.headers.get('if-none-match'), etag)) return new Response(null, {status: 304, headers});
      const data: PennyFeed = {...content, localStatus, asOf: new Date(now).toISOString()};
      return Response.json(data, {headers});
    } catch {
      return Response.json({error: 'The penny feed is temporarily unavailable. Retrying shortly.'},
        {status: 503, headers: {'Cache-Control': 'no-store', 'Retry-After': '5'}});
    }
  };
}
