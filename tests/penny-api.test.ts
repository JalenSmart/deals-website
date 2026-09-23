import test from 'node:test';
import assert from 'node:assert/strict';
import {createPennyApi} from '../lib/penny-api';
import {PENNY_LIMIT, PENNY_POLL_MS, type PennyFeed} from '../lib/penny-deals';
import {deal, report, source, NOW, iso} from './penny-fixtures';

const request = (query = '', etag?: string) => new Request('https://example.test/api/penny' + query,
  {headers: etag ? {'If-None-Match': etag} : {}});
const dependencies = () => ({now: () => NOW, deals: async () => [deal()], reports: async () => [report()], sources: async () => [source]});
const readFeed = async (response: Response) => await response.json() as PennyFeed;

test('penny endpoint publishes exact entries and a rapid poll interval with a stable conditional validator', async () => {
  let now = NOW;
  const api = createPennyApi({...dependencies(), now: () => now});
  const first = await api(request()), data = await readFeed(first);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'private, no-cache');
  assert.equal(first.headers.get('vary'), 'Cookie');
  assert.equal(data.entries.length, 2);
  assert.equal(data.nextPollMs, PENNY_POLL_MS);
  assert.equal(data.asOf, iso(NOW));
  assert.equal(data.localStatus, 'available');
  const etag = first.headers.get('etag')!;
  now += 1000;
  const unchanged = await api(request('', `"other", W/${etag}`));
  assert.equal(unchanged.status, 304);
  assert.equal(await unchanged.text(), '');
  assert.equal(unchanged.headers.get('x-penny-checked-at'), iso(now));
  assert.equal(unchanged.headers.get('etag'), etag);
});

test('conditional reads recompute expiry and removals instead of reusing stale pennies', async () => {
  let now = NOW;
  const api = createPennyApi({...dependencies(), now: () => now});
  const first = await api(request()), etag = first.headers.get('etag')!;
  now += 60000;
  const expired = await api(request('', etag));
  assert.equal(expired.status, 200);
  assert.deepEqual((await readFeed(expired)).entries, []);
  assert.notEqual(expired.headers.get('etag'), etag);
});

test('source freshness and local availability changes invalidate conditional responses', async () => {
  let localFailure = false, checkedAt = source.checkedAt;
  const api = createPennyApi({...dependencies(),
    reports: async () => {if (localFailure) throw Error('PRIVATE internal reason'); return [report()];},
    sources: async () => [{...source, checkedAt}]});
  const initial = await api(request());
  checkedAt = iso(NOW);
  const advanced = await api(request('', initial.headers.get('etag')!));
  assert.equal(advanced.status, 200);
  localFailure = true;
  const partial = await api(request('', advanced.headers.get('etag')!)), body = await readFeed(partial);
  assert.equal(partial.status, 200);
  assert.equal(body.localStatus, 'unavailable');
  assert.equal(body.entries.length, 1);
  assert.ok(!JSON.stringify(body).includes('PRIVATE'));
});

test('invalid queries fail before repositories and expose no internal exception', async () => {
  let calls = 0;
  const api = createPennyApi({...dependencies(), deals: async () => {calls++; return [];}});
  for (const query of ['?zip=01001&zip=10001', '?limit=1', '?zip=12', '?zip=' + '1'.repeat(300)]) {
    const res = await api(request(query));
    assert.equal(res.status, 400);
    assert.equal(res.headers.get('cache-control'), 'no-store');
  }
  assert.equal(calls, 0);
});

test('backend failures return retryable errors without stale content or private details', async () => {
  for (const failed of ['deals', 'sources'] as const) {
    const api = createPennyApi({...dependencies(), [failed]: async () => {throw Error('PRIVATE credential and endpoint');}});
    const res = await api(request('', '*'));
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('retry-after'), '5');
    assert.ok(!(await res.text()).includes('PRIVATE'));
  }
});

test('ZIP scope is passed to both repositories, applied again and included in the validator', async () => {
  const calls: unknown[] = [];
  const api = createPennyApi({...dependencies(),
    deals: async (now, zip) => {calls.push([now, zip]); return [deal(), deal({id: 'branch', sourceLocation: {postalCode: '01001'}})];},
    reports: async (now, zip) => {calls.push([now, zip]); return [report()];}});
  const scoped = await api(request('?zip=01001')), body = await readFeed(scoped);
  assert.equal(body.sourceZip, '01001');
  assert.deepEqual(body.entries.map((row: {id: string}) => row.id), ['local:local-penny', 'deal:branch']);
  assert.deepEqual(calls, [[NOW, '01001'], [NOW, '01001']]);
  const different = await api(request('?zip=10001', scoped.headers.get('etag')!));
  assert.equal(different.status, 200);
  assert.deepEqual((await readFeed(different)).entries, []);
});

test('penny response bounds valid results and does not claim more pennies because fallback catalog is large', async () => {
  const api = createPennyApi({...dependencies(), reports: async () => [],
    deals: async () => Array.from({length: PENNY_LIMIT + 1}, (_, i) => deal({id: String(i)}))});
  const data = await readFeed(await api(request()));
  assert.equal(data.entries.length, PENNY_LIMIT);
  assert.equal(data.hasMore, true);
  const fallback = createPennyApi({...dependencies(), reports: async () => [],
    deals: async () => Array.from({length: PENNY_LIMIT + 1}, (_, i) => deal({id: String(i), price: 10}))});
  const empty = await readFeed(await fallback(request()));
  assert.equal(empty.entries.length, 0);
  assert.equal(empty.hasMore, false);
});

test('public penny projection omits extra deal, report and source fields', async () => {
  const api = createPennyApi({...dependencies(),
    deals: async () => [{...deal(), secret: 'PRIVATE DEAL'}],
    reports: async () => [{...report(), evidenceNote: 'PRIVATE EVIDENCE', reason: 'PRIVATE REVIEW'}],
    sources: async () => [{...source, secret: 'PRIVATE SOURCE'}]});
  assert.ok(!(await (await api(request())).text()).includes('PRIVATE'));
});
