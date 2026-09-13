import test from 'node:test';
import assert from 'node:assert/strict';
import { createCollector, createTransport, validateConfig, prepareBatch, parseRetryAfter, LIMITS } from '../scripts/public-collector.mjs';

const TOKEN = 'collector-secret-abcdefghijklmnopqrstuvwxyz';
const LEGACY = 'legacy-secret-abcdefghijklmnopqrstuvwxyz';
const SITES = 'sites-secret-abcdefghijklmnopqrstuvwxyz';
const START = 1_800_000_000_000;
const LEASE = 'a10e154a-75a4-4a23-a1bb-5c072b4e8a23';
const CURSOR = JSON.stringify({ kind: 'public-v1', next: null, turn: 1 });
const ENV = { SCAN_BASE_URL: 'http://localhost:5173', PUBLIC_COLLECTOR_TOKEN: TOKEN };
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
});
const granted = (extra = {}) => json({ claimed: true, lease: LEASE, mode: 'public-v1', expiresAt: START + 90_000, cursor: CURSOR, ...extra });
const output = (extra = {}) => ({ deals: [{ id: 'bestbuy-12345', source: 'bestbuy', title: 'Mock observation' }], snapshot: false, cursor: CURSOR, ...extra });
function harness(responses, options = {}) {
  const calls = [], providerCalls = [], sleeps = [], providerConfigs = [];
  let clock = START;
  const getProviders = config => {
    providerConfigs.push(config);
    return [{ id: 'bestbuy', configured: true, intervalMs: 1, run: async cursor => {
      providerCalls.push({ cursor, at: clock });
      return options.provider ? options.provider(cursor, api) : output();
    } }];
  };
  const api = {
    calls, providerCalls, sleeps, providerConfigs,
    now: () => clock, advance: ms => { clock += ms; },
  };
  api.client = createCollector({ env: ENV, getProviders,
    now: () => clock, sleep: async ms => { sleeps.push(ms); clock += ms; },
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url, ...init, parsed: body, at: clock });
      if (!responses.length) throw new Error('Unexpected request');
      const value = responses.shift();
      if (value instanceof Error) throw value;
      return typeof value === 'function' ? value(body, api) : value;
    }, ...options.client,
  });
  return api;
}

test('configuration prefers dedicated token and accepts only exact approved origins', () => {
  const config = validateConfig({ ...ENV, SCANNER_TOKEN: LEGACY, SITES_API_TOKEN: SITES });
  assert.equal(config.token, TOKEN);
  assert.equal(config.endpoint, 'http://localhost:5173/api/public-collector');
  assert.equal(validateConfig({ ...ENV, PUBLIC_COLLECTOR_TOKEN: undefined, SCANNER_TOKEN: LEGACY }).token, LEGACY);
  for (const url of ['http://127.0.0.1:5173', 'http://[::1]:5173', 'https://price-deals-radar.jonathandc-dev.chatgpt.site']) {
    assert.doesNotThrow(() => validateConfig({ ...ENV, SCAN_BASE_URL: url }));
  }
  for (const url of ['https://evil.example', 'https://price-deals-radar.jonathandc-dev.chatgpt.site.evil.example',
    'http://price-deals-radar.jonathandc-dev.chatgpt.site', 'https://price-deals-radar.jonathandc-dev.chatgpt.site:444',
    'http://localhost.evil.example', 'http://localhost@evil.example', 'http://user:pass@localhost:5173',
    'http://localhost:5173/path', 'http://localhost:5173/?token=secret', 'http://localhost:5173/#token', 'ftp://localhost']) {
    assert.throws(() => validateConfig({ ...ENV, SCAN_BASE_URL: url }));
  }
  assert.throws(() => validateConfig(ENV, 'amazon'));
  assert.throws(() => validateConfig({ ...ENV, PUBLIC_COLLECTOR_TOKEN: 'short', SCANNER_TOKEN: LEGACY }));
  assert.throws(() => validateConfig({ ...ENV, PUBLIC_COLLECTOR_TOKEN: `${TOKEN}\r\nX: bad` }));
  assert.throws(() => validateConfig({ ...ENV, SITES_API_TOKEN: 'bad' }));
});

test('transport rejects a forged endpoint before sending credentials', () => {
  assert.throws(() => createTransport({ ...validateConfig(ENV), endpoint: 'https://evil.example/api/public-collector' }));
  assert.throws(() => createTransport({ ...validateConfig(ENV), endpoint: 'http://localhost:5173/other' }));
});

test('successful once claims, runs public provider with server cursor and publishes', async () => {
  const h = harness([granted(), json({ ok: true, nextCheck: START + 70_000 })]);
  const result = await h.client.run({ once: true });
  assert.equal(result.reason, 'published');
  assert.equal(result.nextCheck, START + 70_000);
  assert.deepEqual(h.providerConfigs, [{}]);
  assert.deepEqual(h.providerCalls, [{ cursor: CURSOR, at: START }]);
  assert.deepEqual(h.calls.map(c => c.parsed.action), ['claim', 'publish']);
  const call = h.calls[1];
  assert.equal(call.parsed.lease, LEASE);
  assert.equal(call.parsed.batch.snapshot, false);
  assert.equal(call.redirect, 'manual');
  assert.equal(call.headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(call.headers['OAI-Sites-Authorization'], undefined);
  assert.deepEqual(call.parsed.batch.deals, output().deals);
  assert.ok(!JSON.stringify(result).includes(TOKEN));
  assert.ok(!JSON.stringify(result).includes(LEASE));
});

test('optional Sites header is sent only to the approved endpoint', async () => {
  const h = harness([json({ claimed: false, nextCheck: START + 60_000 })], { client: { env: { ...ENV, SITES_API_TOKEN: SITES } } });
  await h.client.runOnce();
  assert.equal(h.calls[0].headers['OAI-Sites-Authorization'], `Bearer ${SITES}`);
  assert.equal(h.calls[0].url, 'http://localhost:5173/api/public-collector');
});

test('claim denied obeys server nextCheck; repeated calls cannot run upstream', async () => {
  const h = harness([json({ claimed: false, nextCheck: START + 1_800_000 })]);
  assert.equal((await h.client.runOnce()).reason, 'waiting');
  h.advance(60_000);
  assert.equal((await h.client.runOnce()).reason, 'waiting');
  assert.equal(h.calls.length, 1);
  assert.equal(h.providerCalls.length, 0);
  assert.equal(h.client.nextCheck, START + 1_800_000);
});

test('continuous mode waits until nextCheck then obtains a new lease', async () => {
  const stop = new AbortController();
  const h = harness([json({ claimed: false, nextCheck: START + 120_000 }),
    () => granted({ expiresAt: START + 210_000 }), json({ ok: true, nextCheck: START + 180_000 })]);
  const results = [];
  await h.client.run({ signal: stop.signal, onResult: result => { results.push(result); if (results.length === 2) stop.abort(); } });
  assert.deepEqual(results.map(r => r.reason), ['waiting', 'published']);
  assert.equal(h.providerCalls[0].at, START + 120_000);
  assert.equal(h.calls[1].at, START + 120_000);
  assert.equal(h.sleeps.reduce((a, b) => a + b, 0), 120_000);
});

test('success cannot cause hot looping even if server omits nextCheck', async () => {
  const h = harness([granted(), json({ ok: true })], { provider: () => output({ intervalMs: 0 }) });
  await h.client.runOnce();
  await h.client.runOnce();
  assert.equal(h.providerCalls.length, 1);
  assert.equal(h.client.nextCheck, START + LIMITS.intervalMs);
  assert.equal('intervalMs' in h.calls[1].parsed.batch, false);
});

for (const [name, claim, reason] of [
  ['expired', { expiresAt: START - 1 }, 'lease-too-short'],
  ['short', { expiresAt: START + 24_999 }, 'lease-too-short'],
  ['missing expiry', { expiresAt: undefined }, 'invalid-claim'],
  ['wrong mode', { mode: 'api-v1' }, 'invalid-claim'],
  ['missing lease', { lease: undefined }, 'invalid-claim'],
  ['invalid lease', { lease: 'hello' }, 'invalid-claim'],
  ['oversized cursor', { cursor: 'x'.repeat(2001) }, 'invalid-claim'],
  ['future nextCheck', { nextCheck: START + 60_000 }, 'claim-not-due'],
]) {
  test(`does not run on ${name} claim`, async () => {
    const h = harness([granted(claim)]);
    assert.equal((await h.client.runOnce()).reason, reason);
    assert.equal(h.providerCalls.length, 0);
    assert.equal(h.calls.length, 1);
  });
}

test('exactly 25 seconds remaining is accepted', async () => {
  const h = harness([granted({ expiresAt: START + 25_000 }), json({ ok: true })]);
  assert.equal((await h.client.runOnce()).reason, 'published');
});

test('upstream error alone becomes fail; source backoff/status/cursor are preserved', async () => {
  const error = Object.assign(new Error(`private ${TOKEN} https://retailer/?token=${SITES}`), { retryAfterMs: 1_800_000, status: 429, nextCursor: CURSOR });
  const h = harness([granted(), json({ ok: true, nextCheck: START + 1_900_000 })], { provider: () => { throw error; } });
  const result = await h.client.runOnce();
  assert.equal(result.reason, 'upstream-failed');
  assert.deepEqual(h.calls.map(c => c.parsed.action), ['claim', 'fail']);
  assert.equal(h.calls[1].parsed.error.status, 429);
  assert.equal(h.calls[1].parsed.error.retryAfterMs, 1_800_000);
  assert.equal(h.calls[1].parsed.error.nextCursor, CURSOR);
  assert.ok(!h.calls[1].body.includes(TOKEN));
  assert.ok(!h.calls[1].body.includes(SITES));
  assert.equal(result.nextCheck, START + 1_900_000);
  await h.client.runOnce();
  assert.equal(h.providerCalls.length, 1);
});

test('fail transport loss is not retried as an upstream operation', async () => {
  const h = harness([granted(), new Error('lost')], { provider: () => { throw new Error('retailer'); } });
  assert.equal((await h.client.runOnce()).reason, 'fail-transport-unavailable');
  await h.client.runOnce();
  assert.equal(h.calls.length, 2);
  assert.equal(h.providerCalls.length, 1);
});

test('source 403 cooldown survives a lost failure acknowledgement', async () => {
  const h = harness([granted(), new Error('lost')], { provider: () => {
    throw Object.assign(new Error('blocked'), { status: 403, retryAfterMs: 0 });
  } });
  await h.client.runOnce();
  assert.equal(h.client.nextCheck, START + 1_800_000);
});

test('lost publish response retries exactly identical bytes and accepts alreadyCompleted', async () => {
  const h = harness([granted(), new Error('lost after commit'), json({ ok: true, alreadyCompleted: true, nextCheck: START + 75_000 })]);
  const result = await h.client.runOnce();
  assert.equal(result.reason, 'already-completed');
  assert.equal(result.attempts, 2);
  assert.deepEqual(h.calls.map(c => c.parsed.action), ['claim', 'publish', 'publish']);
  assert.equal(h.calls[1].body, h.calls[2].body);
  assert.equal(h.providerCalls.length, 1);
});

test('two lost publish responses remain uncertain and never send fail', async () => {
  const h = harness([granted(), new Error('lost'), new Error('lost')]);
  const result = await h.client.runOnce();
  assert.equal(result.reason, 'publish-transport-unavailable');
  assert.equal(result.uncertain, true);
  assert.equal(h.calls.length, 3);
  assert.equal(h.calls[1].body, h.calls[2].body);
  await h.client.runOnce();
  assert.equal(h.providerCalls.length, 1);
});

for (const phase of ['claim', 'publish', 'fail']) {
  test(`${phase} ownership loss is terminal within the cycle`, async () => {
    const h = harness(phase === 'claim' ? [json({ error: 'lost' }, 409)] : [granted(), json({ error: 'lost' }, 409)], {
      provider: phase === 'fail' ? () => { throw new Error('upstream'); } : undefined,
    });
    assert.equal((await h.client.runOnce()).reason, `${phase}-ownership-lost`);
    await h.client.runOnce();
    assert.equal(h.calls.length, phase === 'claim' ? 1 : 2);
    assert.ok(h.calls.every(c => c.parsed.action !== (phase === 'publish' ? 'fail' : 'publish')));
  });
}

test('no publish or fail after upstream outlives lease', async () => {
  for (const throws of [false, true]) {
    const h = harness([granted()], { provider: (_cursor, api) => {
      api.advance(91_000); if (throws) throw new Error('upstream timeout'); return output();
    } });
    assert.equal((await h.client.runOnce()).reason, 'ownership-lost');
    assert.equal(h.calls.length, 1);
  }
});

test('rejects dangerous batch shapes locally without a fail action', async () => {
  for (const batch of [output({ snapshot: true }), output({ snapshot: undefined }), output({ withdraw: ['bestbuy-1'] }),
    output({ deals: Array.from({ length: 501 }, () => output().deals[0]) }),
    output({ deals: [{ source: 'amazon', id: 'amazon-1' }] }), output({ cursor: undefined })]) {
    const h = harness([granted()], { provider: () => batch });
    assert.equal((await h.client.runOnce()).reason, 'invalid-provider-batch');
    assert.equal(h.calls.length, 1);
  }
  assert.deepEqual(Object.keys(prepareBatch(output({ debug: 'private', intervalMs: 1, withdraw: [] }))), ['deals', 'snapshot', 'cursor']);
});

test('oversized request is rejected before publish transport', async () => {
  const h = harness([granted()], { provider: () => output({ deals: [{
    id: 'bestbuy-12345', source: 'bestbuy', title: 'x'.repeat(LIMITS.requestBytes),
  }] }) });
  assert.equal((await h.client.runOnce()).reason, 'invalid-provider-batch');
  assert.equal(h.calls.length, 1);
  const post = createTransport(validateConfig(ENV), { fetchImpl: () => { throw new Error('Must not send'); } });
  await assert.rejects(() => post('x'.repeat(LIMITS.requestBytes + 1)), /request-too-large/);
});

test('claim network loss never runs provider or calls fail', async () => {
  const h = harness([new Error(`network ${TOKEN}`)]);
  const result = await h.client.runOnce();
  assert.equal(result.reason, 'claim-transport-unavailable');
  assert.equal(h.providerCalls.length, 0);
  assert.ok(!JSON.stringify(result).includes(TOKEN));
});

test('redirects are never followed and authorization failures stop the loop', async () => {
  for (const status of [302, 401, 403]) {
    const h = harness([json({}, status, { Location: 'https://evil.example/' })]);
    const result = await h.client.run();
    assert.equal(result.fatal, true);
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].redirect, 'manual');
    assert.equal(h.providerCalls.length, 0);
  }
});

test('429 on publish is not blindly retried and Retry-After is respected', async () => {
  const h = harness([granted(), json({}, 429, { 'Retry-After': '1800' })]);
  assert.equal((await h.client.runOnce()).reason, 'publish-server-rate-limited');
  assert.equal(h.calls.length, 2);
  assert.equal(h.client.nextCheck, START + 1_800_000);
});

test('503 is ambiguous; retries same publish once unless Retry-After forbids it', async () => {
  const h = harness([granted(), json({}, 503), json({ ok: true })]);
  assert.equal((await h.client.runOnce()).reason, 'published');
  assert.equal(h.calls[1].body, h.calls[2].body);
  const delayed = harness([granted(), json({}, 503, { 'Retry-After': '300' })]);
  assert.equal((await delayed.client.runOnce()).uncertain, true);
  assert.equal(delayed.calls.length, 2);
  assert.equal(delayed.client.nextCheck, START + 300_000);
});

test('400 publish rejection is terminal and never misreported as retailer failure', async () => {
  const h = harness([granted(), json({}, 400)]);
  assert.equal((await h.client.runOnce()).fatal, true);
  assert.deepEqual(h.calls.map(c => c.parsed.action), ['claim', 'publish']);
});

test('completed fail acknowledgement does not produce any other request', async () => {
  const h = harness([granted(), json({ ok: true, alreadyCompleted: true })], { provider: () => { throw new Error('retailer'); } });
  assert.equal((await h.client.runOnce()).reason, 'already-completed');
  assert.deepEqual(h.calls.map(c => c.parsed.action), ['claim', 'fail']);
});

test('responses are bounded by declared and actual streamed bytes', async () => {
  for (const response of [json({}, 200, { 'Content-Length': String(LIMITS.responseBytes + 1) }),
    new Response('x'.repeat(LIMITS.responseBytes + 1), { headers: { 'Content-Type': 'application/json' } })]) {
    const h = harness([response]);
    assert.equal((await h.client.runOnce()).reason, 'claim-response-too-large');
    assert.equal(h.providerCalls.length, 0);
  }
});

test('bad JSON or HTML cannot trigger upstream; ambiguous publish JSON is retried safely', async () => {
  for (const response of [new Response('<html>private</html>'),
    new Response('{bad', { headers: { 'Content-Type': 'application/json' } }), json(null)]) {
    const h = harness([response]);
    assert.equal((await h.client.runOnce()).reason, 'claim-invalid-response');
    assert.equal(h.providerCalls.length, 0);
  }
  const h = harness([granted(), new Response('{bad', { headers: { 'Content-Type': 'application/json' } }), json({ ok: true, alreadyCompleted: true })]);
  assert.equal((await h.client.runOnce()).reason, 'already-completed');
  assert.equal(h.calls[1].body, h.calls[2].body);
});

test('timeout covers fetch and streamed body even if mocked transport ignores abort', async () => {
  for (const fetchImpl of [() => new Promise(() => {}), () => new Response(new ReadableStream({ start() {} }), { headers: { 'Content-Type': 'application/json' } })]) {
    const h = harness([], { client: { fetchImpl, requestTimeoutMs: 5 } });
    assert.equal((await h.client.runOnce()).reason, 'claim-transport-timeout');
    assert.equal(h.providerCalls.length, 0);
  }
});

test('overlapping runOnce calls cannot collect under a shared client twice', async () => {
  let finish;
  const gate = new Promise(resolve => { finish = resolve; });
  const h = harness([granted(), json({ ok: true })], { provider: async () => { await gate; return output(); } });
  const first = h.client.runOnce();
  assert.equal((await h.client.runOnce()).reason, 'already-running');
  finish();
  assert.equal((await first).reason, 'published');
  assert.equal(h.providerCalls.length, 1);
});

test('Retry-After supports seconds and dates without shortening them', () => {
  assert.equal(parseRetryAfter('120', START), 120_000);
  assert.equal(parseRetryAfter(new Date(START + 300_000).toUTCString(), START), 300_000);
  assert.equal(parseRetryAfter('nonsense', START), null);
});
