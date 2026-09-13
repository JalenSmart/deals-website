import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAccountApi } from '../lib/account-core.js';
import { readBoundedText } from '../lib/security.ts';

const id = 'e287582c-e5b9-4e23-91f2-85fbd8838587';
const verifiedUser = { id, email: 'buyer@example.test', email_confirmed_at: '2026-09-13T00:00:00Z', is_anonymous: false };
const goodSession = { access_token: 'access-token-valid', refresh_token: 'refresh-token-valid', expires_in: 3600, user: verifiedUser };
const row = { id, username: 'buyer', favorite_stores: ['amazon'], phone: null, phone_verified: false };
const json = (body, status = 200) => Response.json(body, { status });
function fixture(options = {}) {
  const calls = [], limits = new Map(), locks = new Set();
  let instant = Date.now();
  const config = { ACCOUNTS_ENABLED: 'true', SUPABASE_URL: 'https://project.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', ABUSE_HMAC_KEY: 'test-only-secret-key-at-least-thirty-two-characters', ...options.config };
  const api = createAccountApi({
    config: () => config, readBoundedText, allowedStores: ['amazon', 'bestbuy', 'ikea'], now: () => instant,
    clientAddress: () => '192.0.2.1',
    consumeLimit: async (key, max, window) => {
      let item = limits.get(key); if (!item || item.expires <= instant) item = { count: 0, expires: instant + window };
      item.count++; limits.set(key, item); return item.count <= max;
    },
    claim: async key => { if (options.locked || locks.has(key)) return false; locks.add(key); return true; },
    release: async key => { locks.delete(key); if (options.releaseFails) throw new Error('storage unavailable'); },
    fetchImpl: async (url, init) => {
      const request = { url, path: new URL(url).pathname, method: init.method, body: init.body ? JSON.parse(init.body) : null, headers: init.headers };
      calls.push(request);
      if (options.respond) { const result = await options.respond(request); if (result) return result; }
      if (request.path === '/auth/v1/otp') return json({});
      if (request.path === '/auth/v1/verify') return json(goodSession);
      if (request.path === '/auth/v1/token') return json({ ...goodSession, access_token: 'access-token-refreshed', refresh_token: 'refresh-token-refreshed' });
      if (request.path === '/auth/v1/user') return request.headers.get('authorization')?.includes('expired') ? json({ code: 'bad_jwt' }, 401) : json(verifiedUser);
      if (request.path === '/auth/v1/logout') return new Response(null, { status: 204 });
      if (request.path === '/rest/v1/price_profiles') return request.method === 'POST' ? json([{ ...row, ...request.body }], 201) : json(options.noProfile ? [] : [row]);
      throw new Error('Unexpected test request');
    },
  });
  return { api, calls, config, limits, advance: ms => { instant += ms; } };
}
function req(path, data, { cookie, origin = 'https://deals.example', method = 'POST', headers = {}, url = 'https://deals.example' } = {}) {
  return new Request(url + '/api/account/' + path, { method, headers: { ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }), ...(origin === null ? {} : { Origin: origin }), ...(cookie ? { Cookie: cookie } : {}), ...headers }, ...(method === 'GET' ? {} : { body: JSON.stringify(data) }) });
}
function cookieValues(response) { return response.headers.getSetCookie().map(v => v.split(';')[0]).join('; '); }
const validCookie = '__Host-pd-access=access-token-valid; __Host-pd-refresh=refresh-token-valid';
const expiredCookie = '__Host-pd-access=access-token-expired; __Host-pd-refresh=refresh-token-valid';
async function start(f) {
  const response = await f.api.requestCode(req('request-code', { email: 'Buyer@example.test', website: '' }));
  assert.equal(response.status, 200); return cookieValues(response);
}

test('disconnected routes return 503 and make no provider calls', async () => {
  const f = fixture({ config: { ACCOUNTS_ENABLED: undefined } });
  const response = await f.api.requestCode(req('request-code', { email: 'buyer@example.test', website: '' }));
  assert.equal(response.status, 503); assert.equal((await response.json()).configured, false); assert.equal(f.calls.length, 0);
});
test('missing/cross origin mutations fail before any provider call', async () => {
  for (const origin of [null, 'https://attacker.example']) {
    const f = fixture(); const response = await f.api.requestCode(req('request-code', { email: 'buyer@example.test', website: '' }, { origin }));
    assert.equal(response.status, 403); assert.equal(f.calls.length, 0);
  }
});
test('OTP payload is correct; challenge is encrypted, HTTPOnly, Secure and not cached', async () => {
  const f = fixture(); const response = await f.api.requestCode(req('request-code', { email: 'Buyer@example.test', website: '' }));
  assert.equal(response.status, 200); assert.deepEqual(f.calls[0].body, { email: 'buyer@example.test', create_user: true });
  assert.equal(f.calls[0].headers.get('apikey'), 'sb_publishable_test');
  const cookie = response.headers.get('set-cookie'); assert.match(cookie, /__Host-pd-challenge=/); assert.match(cookie, /HttpOnly; SameSite=Lax; Secure/); assert.doesNotMatch(cookie, /buyer/);
  assert.match(response.headers.get('cache-control'), /private, no-store/);
});
test('per-email resend cooldown blocks sends and malformed input consumes ingress limits', async () => {
  const f = fixture(); await start(f);
  const response = await f.api.requestCode(req('request-code', { email: 'buyer@example.test', website: '' }));
  assert.equal(response.status, 429); assert.equal(f.calls.length, 1);
  const before = f.limits.get('account:global:minute').count;
  assert.equal((await f.api.requestCode(req('request-code', {}))).status, 400);
  assert.equal(f.limits.get('account:global:minute').count, before + 1);
});
test('oversized and extra-field requests fail without upstream calls', async () => {
  const f = fixture(); assert.equal((await f.api.requestCode(req('request-code', { email: 'x'.repeat(5000), website: '' }))).status, 413);
  assert.equal((await f.api.requestCode(req('request-code', { email: 'buyer@example.test', website: '', role: 'admin' }))).status, 400);
  assert.equal(f.calls.length, 0);
});
test('CAPTCHA requirement and supported REST field pass-through', async () => {
  const f = fixture({ config: { AUTH_CAPTCHA_REQUIRED: 'true', AUTH_CAPTCHA_PROVIDER: 'turnstile', AUTH_CAPTCHA_SITE_KEY: 'public-test-site-key' } });
  assert.equal((await f.api.requestCode(req('request-code', { email: 'buyer@example.test', website: '' }))).status, 400);
  assert.equal(f.calls.length, 0);
  assert.equal((await f.api.requestCode(req('request-code', { email: 'buyer@example.test', website: '', captchaToken: 'test-challenge' }))).status, 200);
  assert.deepEqual(f.calls[0].body.gotrue_meta_security, { captcha_token: 'test-challenge' });
});
test('default SMTP refusal reports setup failure without pretending a code was sent', async () => {
  const f = fixture({ respond: r => r.path === '/auth/v1/otp' ? json({ error_code: 'email_address_not_authorized' }, 400) : null });
  const response = await f.api.requestCode(req('request-code', { email: 'buyer@example.test', website: '' }));
  assert.equal(response.status, 503); assert.equal((await response.json()).code, 'EMAIL_NOT_CONFIGURED'); assert.equal(response.headers.get('set-cookie'), null);
});
test('six-digit verification uses bound email and validated getUser; no tokens enter JSON', async () => {
  const f = fixture(); const cookie = await start(f);
  const response = await f.api.verifyCode(req('verify-code', { token: '123456' }, { cookie }));
  assert.equal(response.status, 200); const result = await response.json();
  assert.equal(result.account.email, 'buyer@example.test'); assert.equal(result.account.profile.username, 'buyer');
  assert.deepEqual(f.calls.find(c => c.path === '/auth/v1/verify').body, { email: 'buyer@example.test', token: '123456', type: 'email' });
  assert.ok(f.calls.some(c => c.path === '/auth/v1/user'));
  assert.doesNotMatch(JSON.stringify(result), /access.token|refresh.token/);
  assert.match(cookieValues(response), /__Host-pd-access=access-token-valid/);
  assert.match(response.headers.get('set-cookie'), /__Host-pd-challenge=; Path=\/; Max-Age=0/);
});
test('missing, tampered and expired challenge never verify with provider', async () => {
  const f = fixture(); const cookie = await start(f); const before = f.calls.length;
  for (const c of ['', cookie.slice(0, -2) + 'xx']) assert.equal((await f.api.verifyCode(req('verify-code', { token: '123456' }, { cookie: c }))).status, 401);
  f.advance(601000); assert.equal((await f.api.verifyCode(req('verify-code', { token: '123456' }, { cookie }))).status, 401);
  assert.equal(f.calls.length, before);
});
test('six attempts per challenge stop brute force; invalid OTP does not create session cookies', async () => {
  const f = fixture({ respond: r => r.path === '/auth/v1/verify' ? json({ error_code: 'otp_expired' }, 403) : null });
  const cookie = await start(f);
  for (let i = 0; i < 6; i++) {
    const response = await f.api.verifyCode(req('verify-code', { token: '000000' }, { cookie }));
    assert.equal(response.status, 401); assert.equal(response.headers.get('set-cookie'), null);
  }
  assert.equal((await f.api.verifyCode(req('verify-code', { token: '000000' }, { cookie }))).status, 429);
  assert.equal(f.calls.filter(c => c.path === '/auth/v1/verify').length, 6);
});
test('fresh session fetches authoritative user and never trusts cookie claims', async () => {
  const f = fixture(); const response = await f.api.session(req('session', undefined, { method: 'GET', cookie: validCookie }));
  assert.equal(response.status, 200); assert.equal(f.calls[0].path, '/auth/v1/user'); assert.equal(response.headers.get('set-cookie'), null);
});
test('refresh rotation survives a later username conflict and lease-release failure', async () => {
  const f = fixture({ releaseFails: true, respond: r => r.path === '/rest/v1/price_profiles' && r.method === 'POST' ? json({ code: '23505' }, 409) : null });
  const response = await f.api.saveProfile(req('profile', { username: 'Buyer', favoriteStores: ['amazon'], phone: null }, { cookie: expiredCookie }));
  assert.equal(response.status, 409); assert.equal((await response.json()).code, 'USERNAME_TAKEN');
  assert.match(cookieValues(response), /access-token-refreshed/); assert.match(cookieValues(response), /refresh-token-refreshed/);
  assert.deepEqual(f.calls.find(c => c.path === '/auth/v1/token').body, { refresh_token: 'refresh-token-valid' });
});
test('concurrent refresh is singleflight; separate-isolate lock conflict is retryable without clearing cookies', async () => {
  const f = fixture({ respond: async r => { if (r.path === '/auth/v1/token') await new Promise(resolve => setTimeout(resolve, 15)); } });
  const responses = await Promise.all([1, 2].map(() => f.api.session(req('session', undefined, { method: 'GET', cookie: expiredCookie }))));
  assert.deepEqual(responses.map(r => r.status), [200, 200]); assert.equal(f.calls.filter(c => c.path === '/auth/v1/token').length, 1);
  const locked = fixture({ locked: true }); const response = await locked.api.session(req('session', undefined, { method: 'GET', cookie: expiredCookie }));
  assert.equal(response.status, 409); assert.equal((await response.json()).code, 'SESSION_REFRESHING'); assert.equal(response.headers.get('set-cookie'), null);
});
test('provider outage preserves cookies; revoked refresh clears session', async () => {
  for (const status of [503, 400]) {
    const f = fixture({ respond: r => r.path === '/auth/v1/token' ? json({ code: status === 400 ? 'refresh_token_not_found' : 'unexpected_failure' }, status) : null });
    const response = await f.api.session(req('session', undefined, { method: 'GET', cookie: expiredCookie }));
    assert.equal(response.status, status === 503 ? 503 : 401);
    assert.equal(Boolean(response.headers.get('set-cookie')), status === 400);
  }
});
test('profile accepts only allowed stores and phone data; phone_verified cannot be submitted', async () => {
  const f = fixture();
  const invalid = [{ username: 'buyer', favoriteStores: ['amazon'], phoneVerified: true }, { username: 'buyer', favoriteStores: ['invented'] }, { username: 'buyer', favoriteStores: ['amazon', 'amazon'] }];
  for (const body of invalid) assert.equal((await f.api.saveProfile(req('profile', body, { cookie: validCookie }))).status, 400);
  const response = await f.api.saveProfile(req('profile', { username: 'BuYer', favoriteStores: ['amazon', 'ikea'], phone: '+1 (212) 555-1234' }, { cookie: validCookie }));
  assert.equal(response.status, 200); assert.equal((await response.json()).account.profile.phoneVerified, false);
  assert.deepEqual(f.calls.find(c => c.method === 'POST').body, { id, username: 'buyer', favorite_stores: ['amazon', 'ikea'], phone: '+12125551234' });
});
test('unverified or anonymous provider user is rejected', async () => {
  for (const patch of [{ email_confirmed_at: null }, { is_anonymous: true }]) {
    const f = fixture({ respond: r => r.path === '/auth/v1/user' ? json({ ...verifiedUser, ...patch }) : null });
    assert.equal((await f.api.session(req('session', undefined, { method: 'GET', cookie: validCookie }))).status, 401);
  }
});
test('profile unavailable after OTP still persists verified session', async () => {
  const f = fixture({ respond: r => r.path === '/rest/v1/price_profiles' ? json({ code: 'PGRST205' }, 404) : null });
  const cookie = await start(f); const response = await f.api.verifyCode(req('verify-code', { token: '123456' }, { cookie }));
  assert.equal(response.status, 503); assert.match(cookieValues(response), /access-token-valid/);
});
test('account-only alerts deny guests and incomplete profiles before running alert work', async () => {
  let ran = false; const f = fixture({ noProfile: true }); const action = f.api.protectedAction(async () => { ran = true; return { ready: false }; });
  assert.equal((await action(req('alerts', {}))).status, 401);
  const response = await action(req('alerts', {}, { cookie: validCookie }));
  assert.equal(response.status, 409); assert.equal((await response.json()).code, 'PROFILE_REQUIRED'); assert.equal(ran, false);
});
test('existing alert Response preserves status/body and rotated session cookies', async () => {
  const f = fixture(); const action = f.api.protectedAction(async () => json({ error: 'Select a category.' }, 400));
  const response = await action(req('alerts', {}, { cookie: expiredCookie }));
  assert.equal(response.status, 400); assert.deepEqual(await response.json(), { error: 'Select a category.' });
  assert.match(cookieValues(response), /refresh-token-refreshed/); assert.match(response.headers.get('cache-control'), /private, no-store/);
});
test('local signout revokes only current Supabase session, clears all cookies and reports upstream outage honestly', async () => {
  const f = fixture(); const response = await f.api.signOut(req('sign-out', {}, { cookie: validCookie }));
  assert.equal(response.status, 200); assert.equal((await response.json()).serverRevoked, true);
  assert.ok(f.calls.some(c => c.url.endsWith('/auth/v1/logout?scope=local'))); assert.equal(response.headers.getSetCookie().length, 3);
  for (const cookie of response.headers.getSetCookie()) assert.match(cookie, /Max-Age=0/);
  const failed = fixture({ respond: r => r.path === '/auth/v1/logout' ? json({}, 503) : null });
  const failResponse = await failed.api.signOut(req('sign-out', {}, { cookie: validCookie }));
  assert.equal((await failResponse.json()).serverRevoked, false); assert.equal(failResponse.headers.getSetCookie().length, 3);
});
test('non-local HTTP deployment is rejected', async () => {
  const f = fixture(); const response = await f.api.session(req('session', undefined, { method: 'GET', url: 'http://deals.example' }));
  assert.equal(response.status, 503); assert.equal(f.calls.length, 0);
});
