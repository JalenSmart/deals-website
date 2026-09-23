import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {retryAfterMs} from '../worker/scheduled-scanner.mjs';

export const LOCAL_LANES = Object.freeze(['penny', 'fast', 'heavy']);

export function createLocalScanner({
  fetchImpl = (url, init) => fetch(url, init),
  now = () => Date.now(),
  sleep = (ms, signal) => delay(ms, undefined, {signal}),
  log = value => console.log(JSON.stringify(value)),
} = {}) {
  return async function run({base = 'http://localhost:5173', token, sitesToken, lane, once = false, signal}) {
    if (typeof token !== 'string' || token.length < 24 || /[\r\n]/.test(token)) throw new Error('SCANNER_TOKEN is required. Run with --env-file=.dev.vars locally.');
    if (!LOCAL_LANES.includes(lane)) throw new Error('Invalid scanner lane');
    const endpoint = new URL('/api/scan', base);
    endpoint.searchParams.set('lane', lane);
    let failures = 0, succeeded = false;
    do {
      let next = now() + 15_000;
      try {
        const response = await fetchImpl(endpoint.href, {
          method: 'POST', redirect: 'manual',
          headers: {Authorization: `Bearer ${token}`, Accept: 'application/json', ...(sitesToken ? {'OAI-Sites-Authorization': `Bearer ${sitesToken}`} : {})},
          signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(110_000)]) : AbortSignal.timeout(110_000),
        });
        if (!response.ok) {
          const retry = retryAfterMs(response.headers.get('retry-after'), now());
          await response.body?.cancel();
          failures++;
          next = now() + Math.max(retry ?? 0, Math.min(300_000, 15_000 * 2 ** Math.min(failures - 1, 5)));
          log({at: new Date(now()).toISOString(), lane, error: `Scanner endpoint returned ${response.status}`, nextCheck: new Date(next).toISOString()});
          if (response.status !== 429 && response.status < 500) return false;
          succeeded = false;
        } else {
          if (!response.headers.get('content-type')?.includes('application/json')) {
            await response.body?.cancel();
            throw new Error('Invalid scanner response');
          }
          const result = await response.json();
          if (!Array.isArray(result?.sources) || !Number.isFinite(result.nextCheck) || result.nextCheck <= 0) throw new Error('Invalid scanner response');
          failures = 0;
          succeeded = true;
          // Wake periodically for newly enabled sources; only server due times
          // decide whether an upstream request is made.
          next = now() + Math.max(1_000, Math.min(30_000, result.nextCheck - now()));
          log({at: new Date(now()).toISOString(), lane, sources: result.sources.map(s => ({name: s.name, state: s.state, deals: s.count, message: s.message})), nextCheck: new Date(result.nextCheck).toISOString()});
        }
      } catch {
        if (signal?.aborted) return succeeded;
        failures++;
        succeeded = false;
        next = now() + Math.min(300_000, 15_000 * 2 ** Math.min(failures - 1, 5));
        log({at: new Date(now()).toISOString(), lane, error: 'Scanner request failed', nextCheck: new Date(next).toISOString()});
      }
      if (once || signal?.aborted) return succeeded;
      try { await sleep(Math.max(1_000, next - now()), signal); }
      catch (error) { if (signal?.aborted) return succeeded; throw error; }
    } while (!signal?.aborted);
    return succeeded;
  };
}

export async function runLocalLanes(options, run = createLocalScanner()) {
  return Promise.all(LOCAL_LANES.map(lane => run({...options, lane})));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    const results = await runLocalLanes({base: process.env.SCAN_BASE_URL, token: process.env.SCANNER_TOKEN, sitesToken: process.env.SITES_API_TOKEN, once: process.argv.includes('--once'), signal: controller.signal});
    if (results.some(ok => !ok) && !controller.signal.aborted) process.exitCode = 1;
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}
