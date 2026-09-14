import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';

export const TRUSTED_PRODUCTION_ORIGINS = Object.freeze([
  'https://price-deals-radar.jonathandc-dev.chatgpt.site',
]);
export const ALLOWED_SOURCES = Object.freeze(['bestbuy','officedepot','jcpenney','kohls']);
const PROMOTION_RETRY_MS=30*60_000;
export const LIMITS = Object.freeze({
  responseBytes: 131_072, requestBytes: 1_200_000, requestTimeoutMs: 20_000,
  minimumLeaseMs: 25_000, intervalMs: 60_000, retryMs: 60_000,
  maximumRetryAfterMs: 7 * 86_400_000, maximumDeals: 500,
});

function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function timestamp(value) { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null; }
function secret(value, minimum) {
  return typeof value === 'string' && value.length >= minimum && value.length <= 8192 && !/[\s\x00-\x1f\x7f]/.test(value);
}

export function validateConfig(env = process.env, source = 'bestbuy') {
  if (!ALLOWED_SOURCES.includes(source)) throw new Error('Unsupported collector source');
  let base;
  try { base = new URL(env.SCAN_BASE_URL || 'http://localhost:5173'); }
  catch { throw new Error('Invalid SCAN_BASE_URL'); }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if (base.username || base.password || base.search || base.hash || base.pathname !== '/' ||
      !['https:', 'http:'].includes(base.protocol) || (base.protocol === 'http:' && !loopback) ||
      (!loopback && !TRUSTED_PRODUCTION_ORIGINS.includes(base.origin))) {
    throw new Error('SCAN_BASE_URL must be an approved Site origin or loopback origin');
  }
  // Legacy name is a client-side alias only; the server still checks its dedicated token.
  const token = env.PUBLIC_COLLECTOR_TOKEN ?? env.SCANNER_TOKEN;
  if (!secret(token, 24)) throw new Error('Missing or invalid PUBLIC_COLLECTOR_TOKEN');
  if (env.SITES_API_TOKEN !== undefined && !secret(env.SITES_API_TOKEN, 16)) throw new Error('Invalid SITES_API_TOKEN');
  return Object.freeze({ endpoint: new URL('/api/public-collector', base).href, source, token, sitesToken: env.SITES_API_TOKEN });
}

export function parseRetryAfter(value, now) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim();
  const delay = /^\d+(?:\.\d+)?$/.test(text) ? Number(text) * 1000 : Date.parse(text) - now;
  return Number.isFinite(delay) ? Math.max(0, delay) : null;
}

class RequestError extends Error {
  constructor(code, { status, retryAt, uncertain = false, fatal = false } = {}) {
    super(code); Object.assign(this, { code, status, retryAt, uncertain, fatal });
  }
}

function cancel(body) { if (body) void body.cancel().catch(() => {}); }

async function readJson(response) {
  if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    cancel(response.body); throw new RequestError('invalid-response', { uncertain: true });
  }
  const declared = Number(response.headers.get('content-length'));
  if (declared > LIMITS.responseBytes) {
    cancel(response.body); throw new RequestError('response-too-large', { uncertain: true });
  }
  const reader = response.body?.getReader();
  if (!reader) throw new RequestError('invalid-response', { uncertain: true });
  const chunks = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > LIMITS.responseBytes) {
        void reader.cancel().catch(() => {});
        throw new RequestError('response-too-large', { uncertain: true });
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!object(data)) throw new Error();
    return data;
  } catch { throw new RequestError('invalid-response', { uncertain: true }); }
}

export function createTransport(config, {
  fetchImpl = (url, init) => fetch(url, init), now = () => Date.now(),
  setTimer = (callback, ms) => setTimeout(callback, ms), clearTimer = timer => clearTimeout(timer),
  requestTimeoutMs = LIMITS.requestTimeoutMs,
} = {}) {
  // Revalidate the full destination even when this helper is used independently.
  const checked = validateConfig({ SCAN_BASE_URL: new URL(config.endpoint).origin,
    PUBLIC_COLLECTOR_TOKEN: config.token, SITES_API_TOKEN: config.sitesToken }, config.source);
  if (checked.endpoint !== config.endpoint) throw new Error('Invalid collector endpoint');
  return async function post(serialized) {
    if (typeof serialized !== 'string' || Buffer.byteLength(serialized) > LIMITS.requestBytes) throw new RequestError('request-too-large', { fatal: true });
    const controller = new AbortController(); let timer;
    const timeout = new Promise((_, reject) => { timer = setTimer(() => {
      controller.abort(); reject(new RequestError('transport-timeout', { uncertain: true }));
    }, requestTimeoutMs); });
    const send = async () => {
      let response;
      try {
        response = await fetchImpl(config.endpoint, {
          method: 'POST', redirect: 'manual', signal: controller.signal,
          headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json',
            Accept: 'application/json', 'User-Agent': 'PriceDealsPublicCollector/1.0',
            ...(config.sitesToken ? { 'OAI-Sites-Authorization': `Bearer ${config.sitesToken}` } : {}) },
          body: serialized,
        });
      } catch { throw new RequestError('transport-unavailable', { uncertain: true }); }
      if (!response.ok) {
        const status = response.status;
        const delay = parseRetryAfter(response.headers.get('retry-after'), now());
        cancel(response.body);
        if (status >= 300 && status < 400) throw new RequestError('redirect-rejected', { status, fatal: true });
        if (status === 409) throw new RequestError('ownership-lost', { status });
        if (status === 401 || status === 403) throw new RequestError('authorization-failed', { status, fatal: true });
        throw new RequestError(status === 429 ? 'server-rate-limited' : 'server-rejected', {
          status, retryAt: delay === null ? undefined : now() + delay,
          uncertain: status >= 500 || status === 408, fatal: status < 500 && status !== 429 && status !== 408,
        });
      }
      return await readJson(response);
    };
    try { return await Promise.race([send(), timeout]); }
    catch (error) {
      if (error instanceof RequestError) throw error;
      throw new RequestError('transport-unavailable', { uncertain: true });
    } finally { clearTimer(timer); }
  };
}

export function prepareBatch(output) {
  if (!object(output) || !Array.isArray(output.deals) || output.deals.length > LIMITS.maximumDeals ||
      output.snapshot !== false || (output.withdraw !== undefined && (!Array.isArray(output.withdraw) || output.withdraw.length)) ||
      typeof output.cursor !== 'string' || output.cursor.length > 2000 ||
      output.deals.some(d => !object(d) || d.source !== 'bestbuy' || !/^bestbuy-\d{1,20}$/.test(d.id))) {
    throw new Error('Provider returned an invalid public batch');
  }
  // The server owns interval and observation validation. Unknown batch fields never cross the boundary.
  const batch = { deals: output.deals, snapshot: false, cursor: output.cursor };
  if (typeof output.message === 'string') batch.message = output.message.slice(0, 1000);
  return batch;
}

export function preparePromotionFeed(output,source){
  const feed=output?.promotionFeed;
  if(!object(output)||!Array.isArray(output.deals)||output.deals.length||output.cursor!==undefined||output.withdraw?.length||output.productObservations||output.publisherFeed||
    !object(feed)||feed.retailerId!==source||!Array.isArray(feed.entries)||feed.entries.length>50||Buffer.byteLength(JSON.stringify(feed))>250000)throw new Error('Invalid promotion batch');
  return feed;
}

export function configuredSources(env){
  const sources=(env.PUBLIC_COLLECTOR_SOURCES||'bestbuy').split(',').map(value=>value.trim());
  if(!sources.length||sources.length>ALLOWED_SOURCES.length||new Set(sources).size!==sources.length||sources.some(source=>!ALLOWED_SOURCES.includes(source)))throw new Error('Invalid collector source list');
  return sources;
}

export function cooldownStore(path){
  let state={};
  if(existsSync(path)){
    const raw=readFileSync(path,'utf8');if(Buffer.byteLength(raw)>4096)throw new Error('Invalid collector cooldown file');
    state=JSON.parse(raw);
    if(!object(state)||Object.entries(state).some(([source,at])=>!ALLOWED_SOURCES.includes(source)||!Number.isSafeInteger(at)||at<0))throw new Error('Invalid collector cooldown file');
  }
  return {read:source=>state[source]||0,write:(source,at)=>{
    if(!ALLOWED_SOURCES.includes(source)||!Number.isSafeInteger(at)||at<0)throw new Error('Invalid collector cooldown');
    const next={...state,[source]:at};mkdirSync(dirname(path),{recursive:true});
    writeFileSync(path+'.tmp',JSON.stringify(next));renameSync(path+'.tmp',path);state=next;
  }};
}

export function failurePayload(error, source, lease) {
  // Never forward an arbitrary exception message or URL, which may contain query credentials.
  const details = { message: 'Public retailer request or parsing failed', retryAfterMs: 0 };
  if (typeof error?.retryAfterMs === 'number' && Number.isFinite(error.retryAfterMs)) {
    details.retryAfterMs = Math.min(LIMITS.maximumRetryAfterMs, Math.max(0, error.retryAfterMs));
  }
  if (Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599) details.status = error.status;
  if (source==='bestbuy'&&typeof error?.nextCursor === 'string' && error.nextCursor.length <= 2000) details.nextCursor = error.nextCursor;
  return { action: 'fail', source, lease, error: details };
}

export function createCollector({ env = process.env, source = 'bestbuy', getProviders,
  now = () => Date.now(), sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  initialNotBefore=0,onCooldown=()=>{},
  ...transportOptions
} = {}) {
  const config = validateConfig(env, source);
  if (typeof getProviders !== 'function') throw new Error('getProviders is required');
  const provider = getProviders({}).find(p => p.id === config.source);
  if (!provider?.configured || typeof provider.run !== 'function') throw new Error('Public provider unavailable');
  const post = createTransport(config, { now, ...transportOptions });
  const promotion=source!=='bestbuy';
  let notBefore = initialNotBefore, inFlight = false;
  if(!Number.isSafeInteger(notBefore)||notBefore<0)throw new Error('Invalid initial cooldown');
  const outcome = (reason, values = {}) => ({ source, reason, ok: ['published', 'already-completed', 'waiting'].includes(reason), nextCheck: notBefore, ...values });
  const waitFrom = (...values) => {
    notBefore = Math.max(notBefore, now() + LIMITS.intervalMs, ...values.filter(v => typeof v === 'number' && Number.isFinite(v)));
    onCooldown(notBefore);
  };
  function requestFailure(error, phase, leaseExpires = 0) {
    waitFrom(error.retryAt, leaseExpires);
    return outcome(`${phase}-${error.code || 'transport-unavailable'}`, {
      ...(error.status ? { status: error.status } : {}), fatal: error.fatal === true,
      ...(phase === 'publish' && error.uncertain ? { uncertain: true } : {}),
    });
  }
  async function runOnce() {
    if (inFlight) return outcome('already-running');
    if (now() < notBefore) return outcome('waiting');
    inFlight = true;
    try {
      let claim;
      try { claim = await post(JSON.stringify({ action: 'claim', source })); }
      catch (error) { return requestFailure(error, 'claim'); }
      if (claim.claimed === false) {
        waitFrom(timestamp(claim.nextCheck));
        return outcome('waiting');
      }
      const expiresAt = timestamp(claim.expiresAt);
      if (claim.claimed !== true || claim.mode !== (promotion?'promotions-v1':'public-v1') ||
          typeof claim.lease !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(claim.lease) ||
          !expiresAt || (promotion?(claim.cursor!==undefined||!timestamp(claim.reservedUntil)||claim.reservedUntil<expiresAt):(claim.cursor !== undefined && (typeof claim.cursor !== 'string' || claim.cursor.length > 2000)))) {
        waitFrom(expiresAt); return outcome('invalid-claim', { fatal: true });
      }
      if (timestamp(claim.nextCheck) > now()) {
        waitFrom(claim.nextCheck, expiresAt); return outcome('claim-not-due');
      }
      if (expiresAt - now() < LIMITS.minimumLeaseMs) {
        waitFrom(expiresAt); return outcome('lease-too-short');
      }
      // Persist before requesting the retailer. A crash must not turn a granted job into an immediate retry.
      if(promotion)waitFrom(claim.reservedUntil,now()+PROMOTION_RETRY_MS);
      let output;
      try { output = await provider.run(claim.cursor); }
      catch (error) {
        // Only the actual upstream provider call can generate a fail action.
        const payload = failurePayload(error, source, claim.lease);
        // Preserve a local source cooldown if the fail acknowledgement itself is lost.
        const blockedDelay = [403, 429].includes(payload.error.status) ? 30 * 60_000 : 0;
        waitFrom(now() + Math.max(payload.error.retryAfterMs, blockedDelay,promotion?PROMOTION_RETRY_MS:0));
        if (now() >= expiresAt) { waitFrom(expiresAt); return outcome('ownership-lost'); }
        let response;
        const serialized=JSON.stringify(payload);
        for(let attempt=0;attempt<(promotion?2:1);attempt++){
          try { response = await post(serialized);break; }
          catch (failure) {
            if(promotion&&attempt===0&&failure.uncertain&&!failure.fatal&&!(failure.retryAt>now())&&now()<expiresAt)continue;
            return requestFailure(failure, 'fail', expiresAt);
          }
        }
        if (response.ok !== true) { waitFrom(expiresAt); return outcome('invalid-fail-response'); }
        waitFrom(timestamp(response.nextCheck));
        return outcome(response.alreadyCompleted ? 'already-completed' : 'upstream-failed', { phase: 'fail' });
      }
      if (now() >= expiresAt) { waitFrom(expiresAt); return outcome('ownership-lost'); }
      let serialized;
      try {
        serialized = JSON.stringify(promotion?{action:'publish-promotions',source,lease:claim.lease,mode:'promotions-v1',complete:true,feed:preparePromotionFeed(output,source)}:{ action: 'publish', source, lease: claim.lease, batch: prepareBatch(output) });
        if (Buffer.byteLength(serialized) > LIMITS.requestBytes) throw new Error();
      } catch { waitFrom(expiresAt); return outcome('invalid-provider-batch', { fatal: true }); }
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const response = await post(serialized);
          if (response.ok !== true) throw new RequestError('invalid-response', { uncertain: true });
          if(promotion){
            const next=timestamp(response.nextCheck);if(!next)throw new RequestError('invalid-response',{uncertain:true});
            // A confirmed completion replaces only this source's abandoned-job reservation.
            notBefore=Math.max(now()+LIMITS.intervalMs,next);onCooldown(notBefore);
          }
          waitFrom(timestamp(response.nextCheck));
          return outcome(response.alreadyCompleted ? 'already-completed' : 'published', { count: output.deals.length,...(promotion?{promotionCount:output.promotionFeed.entries.length}:{}), attempts: attempt + 1 });
        } catch (error) {
          // Retry only an ambiguous outcome, with identical bytes and lease. A failure action could overwrite a committed publish.
          if (attempt === 0 && error.uncertain && !error.fatal && !(error.retryAt > now()) && now() < expiresAt) continue;
          return requestFailure(error, 'publish', expiresAt);
        }
      }
      throw new Error('Unreachable');
    } finally { inFlight = false; }
  }
  async function run({ once = false, signal, onResult = () => {} } = {}) {
    let last;
    do {
      while (!once && now() < notBefore && !signal?.aborted) {
        await sleep(Math.min(1000, notBefore - now()));
      }
      if (signal?.aborted) return last || outcome('stopped');
      last = await runOnce();
      onResult(last); // Contains no credentials, leases, upstream exceptions, cursors, or response bodies.
      if (once || last.fatal) return last;
    } while (!signal?.aborted);
    return last;
  }
  return Object.freeze({ runOnce, run, get nextCheck() { return notBefore; } });
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const args = new Set(argv);
  if ([...args].some(arg => arg !== '--once')) throw new Error('Only --once is supported');
  const sources=configuredSources(env);for(const source of sources)validateConfig(env,source);
  // Run from the Site root, or explicitly identify its local checkout. No retailer secrets are passed to the provider factory.
  const moduleUrl = pathToFileURL(resolve(env.DEALS_PROJECT_DIR || process.cwd(), 'lib/providers.ts'));
  const { getProviders } = await import(moduleUrl.href);
  const cooldowns=cooldownStore(resolve(env.DEALS_PROJECT_DIR||process.cwd(),'data/public-collector-cooldowns.json'));
  const collectors=sources.map(source=>createCollector({env,getProviders,source,initialNotBefore:cooldowns.read(source),onCooldown:at=>cooldowns.write(source,at)}));
  const stop = new AbortController();
  const shutdown = () => stop.abort();
  process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown);
  try {
    const results=await Promise.all(collectors.map((collector,index)=>collector.run({ once: args.has('--once'), signal: stop.signal,
      onResult: result => process.stdout.write(`${JSON.stringify({ event: 'public-collector', ...result })}\n`) }).catch(()=>{
        const result={source:sources[index],ok:false,fatal:true,reason:'collector-local-failure'};
        process.stderr.write(JSON.stringify(result)+'\n');return result;
      })));
    return results.length===1?results[0]:{ok:results.every(result=>result?.ok),results};
  } finally { process.off('SIGINT', shutdown); process.off('SIGTERM', shutdown); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then(result => { if (!result?.ok) process.exitCode = 1; }, () => {
    process.stderr.write('Public collector could not start; check local configuration and TypeScript loader.\n');
    process.exitCode = 1;
  });
}
