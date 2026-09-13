// Portable actual-module tests. All account/provider/storage calls are mocked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
const site = process.env.ACCOUNT_TEST_SITE || fileURLToPath(new URL('../', import.meta.url));
const { createAccountApi } = await import(pathToFileURL(site + '/lib/account-core.js'));
const { readBoundedText } = await import(pathToFileURL(site + '/lib/security.ts'));
const id = 'e287582c-e5b9-4e23-91f2-85fbd8838587';
const user = { id, email: 'buyer@example.test', email_confirmed_at: '2026-09-13T00:00:00Z', is_anonymous: false };
const profile = { id, username: 'buyer', favorite_stores: ['amazon'], phone: null, phone_verified: false };
const base = { ACCOUNTS_ENABLED: 'true', SUPABASE_URL: 'https://project.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', ABUSE_HMAC_KEY: 'test-only-secret-at-least-thirty-two-characters' };
const widget = { AUTH_CAPTCHA_REQUIRED: 'true', AUTH_CAPTCHA_PROVIDER: 'turnstile', AUTH_CAPTCHA_SITE_KEY: 'public-widget-test-key' };
const cookie = '__Host-pd-access=access-token-valid; __Host-pd-refresh=refresh-token-valid';
function fixture(overrides = {}) {
  const calls = [], limits = [];
  const api = createAccountApi({ config: () => ({ ...base, ...overrides }), readBoundedText, allowedStores: ['amazon'], clientAddress: () => '192.0.2.1',
    consumeLimit: async (...args) => { limits.push(args); return true; }, claim: async () => true, release: async () => {},
    fetchImpl: async (url, init) => {
      const path = new URL(url).pathname, body = init.body ? JSON.parse(init.body) : null;
      calls.push({ path, body });
      if (path === '/auth/v1/otp') return Response.json({});
      if (path === '/auth/v1/user') return Response.json(user);
      if (path === '/rest/v1/price_profiles') return Response.json([{ ...profile, ...body }]);
      throw Error('Unexpected mocked provider request: ' + path);
    },
  });
  return { api, calls, limits };
}
function request(path, body, options = {}) {
  const get = body === undefined;
  return new Request('https://deals.example/api/account/' + path, {
    method: get ? 'GET' : 'POST',
    headers: { ...(get ? {} : { 'Content-Type': 'application/json', Origin: options.origin ?? 'https://deals.example' }), ...(options.cookie ? { Cookie: options.cookie } : {}) },
    ...(get ? {} : { body: JSON.stringify(body) }),
  });
}
const start = (f, token) => f.api.requestCode(request('start', { email: 'buyer@example.test', website: '', ...(token === undefined ? {} : { captchaToken: token }) }));

test('readiness has an exact public response and does not refresh existing cookies or send OTP', async () => {
  const f = fixture(widget), response = await f.api.readiness(request('readiness', undefined, { cookie }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { configured: true, signInAvailable: true, captcha: { required: true, provider: 'turnstile', siteKey: widget.AUTH_CAPTCHA_SITE_KEY } });
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('pragma'), 'no-cache');
  assert.equal(response.headers.get('vary'), 'Cookie');
  assert.deepEqual(response.headers.getSetCookie(), []);
  assert.equal(f.calls.length, 0);
  assert.equal(f.limits.some(([key]) => key.startsWith('account:start:') || key.startsWith('account:verify:')), false);
});

test('disabled optional CAPTCHA never publishes accidental configured widget fields', async () => {
  const f = fixture({ ...widget, AUTH_CAPTCHA_REQUIRED: 'false' });
  const response = await f.api.readiness(request('readiness'));
  assert.deepEqual(await response.json(), { configured: true, signInAvailable: true, captcha: { required: false, provider: null, siteKey: null } });
  assert.equal((await start(f)).status, 200);
  assert.deepEqual(f.calls[0].body, { email: 'buyer@example.test', create_user: true });
});

test('missing or malformed required widget setup fails start closed without globally disabling accounts', async () => {
  for (const config of [
    { AUTH_CAPTCHA_PROVIDER: undefined }, { AUTH_CAPTCHA_PROVIDER: 'unsupported' },
    { AUTH_CAPTCHA_SITE_KEY: undefined }, { AUTH_CAPTCHA_SITE_KEY: 'short' },
    { AUTH_CAPTCHA_SITE_KEY: 'https://attacker.example/key' }, { AUTH_CAPTCHA_SITE_KEY: 'a'.repeat(101) },
  ]) {
    const f = fixture({ ...widget, ...config });
    const ready = await f.api.readiness(request('readiness')), body = await ready.json();
    assert.equal(ready.status, 200); assert.equal(body.configured, true); assert.equal(body.signInAvailable, false);
    assert.deepEqual(body.captcha, { required: true, provider: null, siteKey: null });
    const denied = await start(f, 'opaque-proof-value');
    assert.equal(denied.status, 503); assert.equal((await denied.json()).code, 'CAPTCHA_NOT_CONFIGURED');
    assert.equal(f.calls.length, 0);
    const session = await f.api.session(request('session', undefined, { cookie }));
    assert.equal(session.status, 200); assert.equal((await session.json()).account.id, id);
    const saved = await f.api.saveProfile(request('profile', { username: 'buyer', favoriteStores: ['amazon'], phone: null }, { cookie }));
    assert.equal(saved.status, 200); assert.equal(f.calls.filter(c => c.path === '/auth/v1/otp').length, 0);
  }
});

test('missing required proof and whitespace/control/non-string/oversized proof never reach OTP', async () => {
  for (const token of [undefined, '', ' ', '\t', 'abc def', 'abc\u0000def', 123, null, {}, 'a'.repeat(2049)]) {
    const f = fixture(widget), response = await start(f, token);
    assert.equal(response.status, 400, 'invalid token ' + typeof token);
    assert.equal(f.calls.length, 0);
  }
});

test('opaque proof is forwarded exactly once in nested provider security data and not response text', async () => {
  const f = fixture(widget), proof = 'opaque.Token_-/+=~', response = await start(f, proof);
  assert.equal(response.status, 200);
  assert.deepEqual(f.calls, [{ path: '/auth/v1/otp', body: { email: 'buyer@example.test', create_user: true, gotrue_meta_security: { captcha_token: proof } } }]);
  assert.equal((await response.text()).includes(proof), false);
  assert.ok(f.limits.some(([key]) => key.startsWith('account:start:email:')));
  assert.ok(f.limits.some(([key]) => key.startsWith('account:start:cooldown:')));
});

test('CAPTCHA proof does not permit a cross-origin OTP request', async () => {
  const f = fixture(widget), response = await f.api.requestCode(request('start', { email: 'buyer@example.test', website: '', captchaToken: 'opaque-proof' }, { origin: 'https://attacker.example' }));
  assert.equal(response.status, 403); assert.equal(f.calls.length, 0);
});

test('absent base account setup keeps readiness unavailable with no leaked configuration', async () => {
  for (const config of [{ ACCOUNTS_ENABLED: 'false' }, { SUPABASE_URL: undefined }, { ABUSE_HMAC_KEY: 'short' }]) {
    const f = fixture({ ...widget, ...config }), response = await f.api.readiness(request('readiness'));
    assert.equal(response.status, 503); const body = await response.json(); assert.equal(body.configured, false);
    assert.doesNotMatch(JSON.stringify(body), /sb_publishable|test-only-secret|project\.supabase|public-widget-test-key/);
    assert.equal(f.calls.length, 0);
  }
});
