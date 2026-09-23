export const SCAN_URL = 'https://price-deals-radar.jonathandc-dev.chatgpt.site/api/scan';
export const LANE_CALL_LIMITS = Object.freeze({ all: 12, penny: 4, fast: 12, heavy: 4 });
export const BOUNDS = Object.freeze({ pollWindowMs: 55_000, hardDeadlineMs: 70_000, requestTimeoutMs: 70_000, minPollMs: 1_000, maxCalls: 12, maxFailures: 3, maxBodyBytes: 131_072 });

function secret(value) {
  return typeof value === 'string' && value.length >= 16 && value.length <= 8192 && !/[\r\n]/.test(value) ? value : null;
}

export function retryAfterMs(value, now) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim();
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const milliseconds = Number(text) * 1000;
    return Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : null;
  }
  const date = Date.parse(text);
  return Number.isFinite(date) ? Math.max(0, date - now) : null;
}

async function readJson(response) {
  if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    await response.body?.cancel();
    throw new Error('invalid-response');
  }
  const declared = Number(response.headers.get('content-length'));
  if (declared > BOUNDS.maxBodyBytes) {
    await response.body?.cancel();
    throw new Error('response-too-large');
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('invalid-response');
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > BOUNDS.maxBodyBytes) {
      await reader.cancel();
      throw new Error('response-too-large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new Error('invalid-response'); }
}

export function createRunner({
  fetchImpl = (input, init) => fetch(input, init),
  now = () => Date.now(),
  sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
  setTimer = (callback, milliseconds) => setTimeout(callback, milliseconds),
  clearTimer = timer => clearTimeout(timer),
} = {}) {
  return async function run(env, lane = "all") {
    const start = now(), pollUntil = start + BOUNDS.pollWindowMs, hardUntil = start + BOUNDS.hardDeadlineMs;
    let calls = 0, failures = 0, scans = 0, sourceErrors = 0, lastHttpStatus = null, nextCheck = null;
    const result = (ok, reason) => ({ ok, reason, calls, scans, sourceErrors, lastHttpStatus, nextCheck, durationMs: Math.max(0, now() - start) });
    if (lane !== 'all' && lane !== 'penny' && lane !== 'fast' && lane !== 'heavy') return result(false, 'invalid-lane');
    const maxCalls = LANE_CALL_LIMITS[lane];
    const scanUrl = lane === 'all' ? SCAN_URL : `${SCAN_URL}?lane=${lane}`;
    const scannerToken = secret(env.SCANNER_TOKEN), sitesToken = secret(env.SITES_API_TOKEN);
    if (!scannerToken || !sitesToken) return result(false, 'missing-or-invalid-secret');
    let nextRequestAt = start;
    while (calls < maxCalls && now() < pollUntil) {
      if (nextRequestAt >= pollUntil) return result(scans > 0 && failures === 0, failures === 0 ? 'next-check-outside-window' : 'backoff-outside-window');
      const wait = Math.max(0, nextRequestAt - now());
      if (wait > 0) await sleep(wait);
      if (now() >= pollUntil) break;
      const controller = new AbortController();
      const timeout = Math.max(1, Math.min(BOUNDS.requestTimeoutMs, hardUntil - now()));
      const timer = setTimer(() => controller.abort(), timeout);
      let retryDelay = null;
      calls++;
      try {
        const response = await fetchImpl(scanUrl, {
          method: 'POST', redirect: 'manual', signal: controller.signal,
          headers: {
            Authorization: `Bearer ${scannerToken}`,
            'OAI-Sites-Authorization': `Bearer ${sitesToken}`,
            Accept: 'application/json',
            'User-Agent': 'PriceDealsScheduledScanner/1.0',
          },
        });
        lastHttpStatus = response.status;
        if (!response.ok) {
          retryDelay = retryAfterMs(response.headers.get('retry-after'), now());
          await response.body?.cancel();
          if (response.status === 401 || response.status === 403) return result(false, 'authorization-failed');
          if (response.status >= 300 && response.status < 400) return result(false, 'redirect-rejected');
          if (response.status !== 429 && response.status < 500) return result(false, 'request-rejected');
          failures++;
          if (failures >= BOUNDS.maxFailures) return result(false, 'upstream-unavailable');
          retryDelay = Math.max(BOUNDS.minPollMs, retryDelay ?? 15_000 * 2 ** (failures - 1));
          nextCheck = now() + retryDelay;
          nextRequestAt = nextCheck;
          continue;
        }
        const data = await readJson(response);
        if (!data || typeof data !== 'object' || !Array.isArray(data.sources) || data.sources.length > 100 || typeof data.nextCheck !== 'number' || !Number.isFinite(data.nextCheck) || data.nextCheck <= 0) return result(false, 'invalid-response');
        scans++;
        failures = 0;
        sourceErrors = data.sources.filter(source => source && source.state === 'error').length;
        nextCheck = data.nextCheck;
        nextRequestAt = Math.max(now() + BOUNDS.minPollMs, nextCheck);
      } catch (error) {
        // Do not log raw exceptions or response bodies: upstream text may contain credentials.
        if (controller.signal.aborted || error?.name === 'AbortError' || error?.name === 'TimeoutError') return result(false, 'request-timeout');
        if (error?.message === 'response-too-large' || error?.message === 'invalid-response') return result(false, error.message);
        return result(false, 'network-or-redirect-error');
      } finally {
        clearTimer(timer);
      }
    }
    return result(scans > 0, calls >= maxCalls ? 'call-limit' : 'poll-window-ended');
  };
}

export const runScheduled = createRunner();
export async function runScheduledLanes(env, run = runScheduled) {
  const outcomes = await Promise.all(['penny', 'fast', 'heavy'].map(async lane => {
    try { return { lane, ...await run(env, lane) }; }
    catch { return { lane, ok: false, reason: 'runner-failed', calls: 0, scans: 0 }; }
  }));
  return { ok: outcomes.every(outcome => outcome.ok), calls: outcomes.reduce((sum, outcome) => sum + outcome.calls, 0), outcomes };
}

export default {
  fetch() {
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' } });
  },
  async scheduled(controller, env) {
    controller.noRetry();
    const cycle = await runScheduledLanes(env);
    for (const outcome of cycle.outcomes) console.log(JSON.stringify({ event: 'scanner-cycle', ...outcome }));
    if (!cycle.ok) throw new Error('Scanner cycle failed');
  },
};
