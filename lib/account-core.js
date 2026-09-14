// Server-only, dependency-injected prototype. No Supabase browser SDK or service-role key.
const encoder = new TextEncoder();
const COOKIE_AGE = 30 * 86400;
const CHALLENGE_AGE = 600;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROFILE_SELECT = 'id,username,favorite_stores,phone,phone_verified,created_at,updated_at';

export class AccountError extends Error {
  constructor(message, status = 503, code = 'ACCOUNT_UNAVAILABLE', retryAfter) {
    super(message); this.status = status; this.code = code; this.retryAfter = retryAfter;
  }
}
function bytes64(bytes) { return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, ''); }
function from64(value) {
  if (!/^[\w-]+$/.test(value)) throw new Error('Invalid encoding');
  const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - value.length % 4) % 4)), c => c.charCodeAt(0));
  if (bytes64(bytes) !== value) throw new Error('Noncanonical encoding');
  return bytes;
}
async function opaqueKey(value, secret) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return bytes64(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value))));
}
function email(value) { return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? value.trim().toLowerCase() : null; }
function strictObject(value, keys) { return value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(k => keys.includes(k)); }
function token(value) { return typeof value === 'string' && value.length >= 8 && value.length <= 3500 && /^[A-Za-z0-9_.-]+$/.test(value); }
function userShape(value) {
  if (!value || !UUID.test(value.id) || !email(value.email) || !value.email_confirmed_at || value.is_anonymous === true) throw new AccountError('Sign in with a verified email address.', 401, 'SIGN_IN_REQUIRED');
  return { id: value.id, email: email(value.email) };
}
function sessionShape(value) {
  if (!value || !token(value.access_token) || !token(value.refresh_token) || !Number.isFinite(value.expires_in) || value.expires_in < 1) throw new AccountError('The account service returned an invalid session.');
  return value;
}

export function createAccountApi({ config, readBoundedText, consumeLimit, claim, release, allowedStores, clientAddress, fetchImpl = fetch, now = Date.now }) {
  const refreshFlights = new Map();
  const storeIds = new Set(allowedStores);
  function settings() {
    const env = config();
    const key = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY;
    if (env.ACCOUNTS_ENABLED !== 'true' || !env.SUPABASE_URL || !key || !env.ABUSE_HMAC_KEY || env.ABUSE_HMAC_KEY.length < 32) throw new AccountError('Accounts are not connected yet. Email sign-in and saved preferences will be available after setup.', 503, 'ACCOUNTS_NOT_CONFIGURED');
    let url;
    try { url = new URL(env.SUPABASE_URL); } catch { throw new AccountError('Account configuration needs attention.'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash || !['', '/'].includes(url.pathname)) throw new AccountError('Account configuration needs attention.');
    return { url: url.origin, key, secret: env.ABUSE_HMAC_KEY, appOrigin: env.APP_ORIGIN, captchaRequired: env.AUTH_CAPTCHA_REQUIRED === 'true', captchaProvider: env.AUTH_CAPTCHA_PROVIDER, captchaSiteKey: env.AUTH_CAPTCHA_SITE_KEY };
  }
  function challengeSettings(s) {
    if (!s.captchaRequired) return { required: false, provider: null, siteKey: null };
    const valid = s.captchaProvider === 'turnstile' && typeof s.captchaSiteKey === 'string' && /^[A-Za-z0-9_-]{10,100}$/.test(s.captchaSiteKey);
    return { required: true, provider: valid ? 'turnstile' : null, siteKey: valid ? s.captchaSiteKey : null };
  }
  function context(request) {
    const secure = new URL(request.url).protocol === 'https:';
    const prefix = secure ? '__Host-pd-' : 'pd-local-';
    const names = { access: prefix + 'access', refresh: prefix + 'refresh', challenge: prefix + 'challenge' };
    const cookies = new Map();
    const raw = request.headers.get('cookie') || '';
    if (raw.length > 20000) throw new AccountError('Request headers are too large.', 431, 'HEADERS_TOO_LARGE');
    for (const item of raw.split(';')) {
      const p = item.indexOf('='); if (p < 0) continue;
      const name = item.slice(0, p).trim(), value = item.slice(p + 1).trim();
      if (Object.values(names).includes(name)) {
        if (cookies.has(name)) throw new AccountError('Ambiguous session cookies. Clear this site’s cookies and sign in again.', 400, 'INVALID_COOKIE');
        cookies.set(name, value);
      }
    }
    const changes = new Map();
    const ctx = { request, secure, names, cookies, changes };
    return ctx;
  }
  function setCookie(ctx, kind, value, age) {
    ctx.changes.set(ctx.names[kind], `${ctx.names[kind]}=${value}; Path=/; Max-Age=${Math.floor(age)}; HttpOnly; SameSite=Lax${ctx.secure ? '; Secure' : ''}`);
  }
  function clearSession(ctx) { setCookie(ctx, 'access', '', 0); setCookie(ctx, 'refresh', '', 0); }
  function setSession(ctx, session) {
    sessionShape(session);
    setCookie(ctx, 'access', session.access_token, Math.min(COOKIE_AGE, Math.floor(session.expires_in)));
    setCookie(ctx, 'refresh', session.refresh_token, COOKIE_AGE);
  }
  function reply(ctx, body, status = 200, extras = {}) {
    const headers = new Headers({ 'Cache-Control': 'private, no-store', 'Pragma': 'no-cache', 'Vary': 'Cookie', ...extras });
    for (const value of ctx?.changes.values() || []) headers.append('Set-Cookie', value);
    return Response.json(body, { status, headers });
  }
  async function limit(key, max, window) {
    if (!await consumeLimit(key, max, window)) throw new AccountError('Too many attempts. Try again shortly.', 429, 'RATE_LIMITED', Math.ceil(window / 1000));
  }
  function transport(ctx, appOrigin, mutation) {
    if (!ctx.secure && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(ctx.request.url).hostname)) throw new AccountError('Accounts require HTTPS.');
    const expectedOrigin = appOrigin || new URL(ctx.request.url).origin;
    if (mutation && ctx.request.headers.get('origin') !== expectedOrigin) throw new AccountError('Request origin not allowed.', 403, 'ORIGIN_REJECTED');
    if (ctx.request.headers.get('sec-fetch-site') === 'cross-site') throw new AccountError('Request origin not allowed.', 403, 'ORIGIN_REJECTED');
    if (mutation && ctx.request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new AccountError('Expected JSON.', 415, 'INVALID_CONTENT_TYPE');
  }
  async function enter(ctx, operation, mutation = false) {
    const s = settings();
    transport(ctx, s.appOrigin, mutation);
    // clientAddress must trust only the deployment's real edge header; never arbitrary X-Forwarded-For.
    const address = clientAddress(ctx.request);
    if (typeof address !== 'string' || address.length < 1 || address.length > 128) throw new AccountError('Unable to verify request source.');
    const ip = await opaqueKey('account-ip:' + address, s.secret);
    await limit('account:global:minute', 600, 60000);
    await limit('account:ip:' + ip, 90, 60000);
    if (operation === 'requestCode') { await limit('account:start:ip:' + ip, 5, 600000); await limit('account:start:global', 100, 3600000); }
    if (operation === 'verifyCode') await limit('account:verify:ip:' + ip, 20, 600000);
    return s;
  }
  async function input(ctx, keys) {
    const size = ctx.request.headers.get('content-length');
    if (size && (!/^\d+$/.test(size) || Number(size) > 4096)) throw new AccountError('Request is too large.', 413, 'BODY_TOO_LARGE');
    let value;
    try { value = JSON.parse(await readBoundedText(ctx.request.body, 4096, 5000)); }
    catch (e) { if (e && Number.isInteger(e.status)) throw e; throw new AccountError('Check the submitted information.', 400, 'INVALID_INPUT'); }
    if (!strictObject(value, keys)) throw new AccountError('Check the submitted information.', 400, 'INVALID_INPUT');
    return value;
  }
  async function api(s, path, { access, method = 'GET', body, headers = {} } = {}) {
    const h = new Headers({ apikey: s.key, Accept: 'application/json', ...headers });
    if (access) h.set('Authorization', 'Bearer ' + access);
    if (body !== undefined) h.set('Content-Type', 'application/json');
    let response;
    try { response = await fetchImpl(s.url + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10000), redirect: 'manual', cache: 'no-store' }); }
    catch { throw new AccountError('The account service is temporarily unavailable. Try again shortly.'); }
    let data = null;
    if (response.status !== 204) {
      try { data = JSON.parse(await readBoundedText(response.body, 128 * 1024, 10000)); }
      catch { throw new AccountError('The account service returned an unreadable response.'); }
    }
    return { status: response.status, ok: response.ok, data };
  }
  function upstreamError(result, invalidMessage = 'Sign in again to continue.') {
    if (result.status === 429) throw new AccountError('The account service is busy. Try again in a minute.', 429, 'RATE_LIMITED', 60);
    if ([400, 401, 403, 422].includes(result.status)) throw new AccountError(invalidMessage, 401, 'SIGN_IN_REQUIRED');
    throw new AccountError('The account service is temporarily unavailable.');
  }
  async function challengeKey(s) {
    const raw = await crypto.subtle.digest('SHA-256', encoder.encode(s.secret + ':pd-auth-challenge:v1'));
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  }
  async function sealChallenge(s, value) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode('pd-auth-challenge:v1') }, await challengeKey(s), encoder.encode(JSON.stringify(value)));
    return bytes64(iv) + '.' + bytes64(new Uint8Array(encrypted));
  }
  async function readChallenge(ctx, s) {
    try {
      const cookie = ctx.cookies.get(ctx.names.challenge) || '';
      if (cookie.length > 1200) throw new Error('Invalid challenge');
      const parts = cookie.split('.'); if (parts.length !== 2) throw new Error('Invalid challenge');
      const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: from64(parts[0]), additionalData: encoder.encode('pd-auth-challenge:v1') }, await challengeKey(s), from64(parts[1]));
      const value = JSON.parse(new TextDecoder().decode(clear));
      if (!email(value.email) || !/^[\w-]{22}$/.test(value.nonce) || !Number.isFinite(value.expires) || value.expires <= now() || value.expires > now() + CHALLENGE_AGE * 1000 + 5000) throw new Error('Expired challenge');
      return value;
    } catch { setCookie(ctx, 'challenge', '', 0); throw new AccountError('Request a fresh sign-in code in this browser.', 401, 'CHALLENGE_EXPIRED'); }
  }
  async function refresh(ctx, s, refreshToken) {
    const key = await opaqueKey('account-refresh:' + refreshToken, s.secret);
    let flight = refreshFlights.get(key);
    if (!flight) {
      if (refreshFlights.size >= 256) throw new AccountError('The account service is busy. Try again shortly.', 503, 'ACCOUNT_BUSY', 2);
      flight = (async () => {
        const lock = 'account:refresh:' + key, owner = crypto.randomUUID();
        if (!await claim(lock, owner, 15000)) throw new AccountError('Your session is refreshing. Retry shortly.', 409, 'SESSION_REFRESHING', 1);
        try { return await api(s, '/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: refreshToken } }); }
        finally { try { await release(lock, owner); } catch { /* The short lease expires even when cleanup fails. */ } }
      })();
      refreshFlights.set(key, flight);
      void flight.finally(() => refreshFlights.delete(key)).catch(() => {});
    }
    const result = await flight;
    if (!result.ok) {
      // Preserve valid cookies on transient failures. Invalid credentials clear them.
      if ([400, 401, 403, 422].includes(result.status)) clearSession(ctx);
      upstreamError(result);
    }
    setSession(ctx, result.data);
    return result.data.access_token;
  }
  async function authenticated(ctx, s) {
    let access = ctx.cookies.get(ctx.names.access), refreshToken = ctx.cookies.get(ctx.names.refresh);
    if (access && !token(access) || refreshToken && !token(refreshToken)) { clearSession(ctx); throw new AccountError('Sign in again to continue.', 401, 'SIGN_IN_REQUIRED'); }
    let result;
    if (access) {
      result = await api(s, '/auth/v1/user', { access });
      if (result.ok) return { user: userShape(result.data), access };
      if (![401, 403].includes(result.status)) upstreamError(result);
    }
    if (!refreshToken) { clearSession(ctx); throw new AccountError('Sign in to continue.', 401, 'SIGN_IN_REQUIRED'); }
    access = await refresh(ctx, s, refreshToken);
    result = await api(s, '/auth/v1/user', { access });
    if (!result.ok) { if ([401, 403].includes(result.status)) clearSession(ctx); upstreamError(result); }
    return { user: userShape(result.data), access };
  }
  async function profile(s, auth) {
    const result = await api(s, '/rest/v1/price_profiles?id=eq.' + encodeURIComponent(auth.user.id) + '&select=' + PROFILE_SELECT + '&limit=1', { access: auth.access });
    if (!result.ok || !Array.isArray(result.data)) throw new AccountError('Your account is signed in, but saved profiles are unavailable.');
    if (!result.data.length) return null;
    return publicProfile(result.data[0], auth.user);
  }
  function publicProfile(value, user) {
    if (value.id !== user.id || !/^[a-z0-9_]{3,24}$/.test(value.username) || !Array.isArray(value.favorite_stores) || value.favorite_stores.length > 30 || value.favorite_stores.some(v => typeof v !== 'string') || (value.phone !== null && (typeof value.phone !== 'string' || !/^\+[1-9]\d{7,14}$/.test(value.phone)))) throw new AccountError('Saved profile data needs attention.');
    return { username: value.username, favoriteStores: value.favorite_stores.filter(v => storeIds.has(v)), phone: value.phone, phoneVerified: value.phone_verified === true };
  }
  function account(user, profileValue) { return { id: user.id, email: user.email, emailVerified: true, profile: profileValue, needsProfile: profileValue === null }; }
  function wrapped(action, mutation, work, localCleanup = false) {
    return async request => {
      let ctx;
      try {
        ctx = context(request); let s;
        const env = config();
        if (!mutation && request.method === 'GET' && (action === 'readiness' || action === 'session') && (env.ACCOUNTS_ENABLED === undefined || env.ACCOUNTS_ENABLED === 'false')) {
          transport(ctx, env.APP_ORIGIN, false);
          return reply(ctx, { configured: false, signInAvailable: false, account: null, captcha: { required: false, provider: null, siteKey: null }, message: 'Account sign-in and saved preferences are not enabled yet. Browsing deals is available.' });
        }
        if (localCleanup) {
          transport(ctx, config().APP_ORIGIN, true);
          await input(ctx, []);
          try { s = await enter(ctx, action, mutation); } catch { s = null; }
        } else s = await enter(ctx, action, mutation);
        return await work(ctx, s);
      }
      catch (e) {
        const status = Number.isInteger(e?.status) ? e.status : 503;
        const code = e?.code || (status === 413 ? 'BODY_TOO_LARGE' : 'ACCOUNT_UNAVAILABLE');
        return reply(ctx, { error: e instanceof AccountError || Number.isInteger(e?.status) ? e.message : 'Accounts are temporarily unavailable.', code, ...(code === 'ACCOUNTS_NOT_CONFIGURED' ? { configured: false, account: null } : {}) }, status, e?.retryAfter ? { 'Retry-After': String(e.retryAfter) } : {});
      }
    };
  }
  return {
    readiness: wrapped('readiness', false, async (ctx, s) => {
      const captcha = challengeSettings(s), signInAvailable = !captcha.required || captcha.provider !== null;
      return reply(ctx, { configured: true, signInAvailable, captcha, ...(!signInAvailable ? { message: 'Email sign-in verification is still being connected.' } : {}) });
    }),
    requestCode: wrapped('requestCode', true, async (ctx, s) => {
      const captcha = challengeSettings(s);
      if (captcha.required && !captcha.provider) throw new AccountError('Email sign-in verification is still being connected.', 503, 'CAPTCHA_NOT_CONFIGURED');
      const data = await input(ctx, ['email', 'captchaToken', 'website']);
      const target = email(data.email);
      if (!target || data.website !== '' || (data.captchaToken !== undefined && (typeof data.captchaToken !== 'string' || data.captchaToken.length > 2048 || /[\u0000-\u0020\u007f]/.test(data.captchaToken)))) throw new AccountError('Enter a valid email address and complete the verification check.', 400, 'INVALID_INPUT');
      if (s.captchaRequired && !data.captchaToken) throw new AccountError('Complete the verification check.', 400, 'CAPTCHA_REQUIRED');
      const key = await opaqueKey('account-email:' + target, s.secret);
      await limit('account:start:email:' + key, 5, 3600000);
      await limit('account:start:cooldown:' + key, 1, 60000);
      const result = await api(s, '/auth/v1/otp', { method: 'POST', body: { email: target, create_user: true, ...(data.captchaToken ? { gotrue_meta_security: { captcha_token: data.captchaToken } } : {}) } });
      if (!result.ok) {
        if (result.status === 429 || result.status >= 500) upstreamError(result);
        // Configuration and CAPTCHA errors are actionable without exposing account existence.
        const providerCode = result.data?.error_code || result.data?.code;
        if (providerCode === 'email_address_not_authorized') throw new AccountError('Email delivery is not connected for public accounts yet.', 503, 'EMAIL_NOT_CONFIGURED');
        if (providerCode === 'email_address_invalid') throw new AccountError('Enter a deliverable email address.', 400, 'INVALID_INPUT');
        if (['captcha_failed', 'signup_disabled', 'email_provider_disabled', 'otp_disabled'].includes(providerCode)) throw new AccountError('Email sign-in is unavailable or the verification check expired. Try again shortly.');
        if (![400, 422].includes(result.status)) upstreamError(result);
      }
      const challenge = { email: target, nonce: bytes64(crypto.getRandomValues(new Uint8Array(16))), expires: now() + CHALLENGE_AGE * 1000 };
      setCookie(ctx, 'challenge', await sealChallenge(s, challenge), CHALLENGE_AGE);
      return reply(ctx, { configured: true, requested: true, message: 'If sign-in is available for that address, a six-digit code is on its way.', expiresIn: CHALLENGE_AGE, resendAfter: 60 });
    }),
    verifyCode: wrapped('verifyCode', true, async (ctx, s) => {
      const data = await input(ctx, ['token']);
      const challenge = await readChallenge(ctx, s);
      const key = await opaqueKey('account-email:' + challenge.email, s.secret);
      await limit('account:verify:email:' + key, 12, 600000);
      await limit('account:verify:challenge:' + challenge.nonce, 6, 600000);
      if (typeof data.token !== 'string' || !/^\d{6}$/.test(data.token)) throw new AccountError('Enter the six-digit code from your email.', 400, 'INVALID_INPUT');
      const result = await api(s, '/auth/v1/verify', { method: 'POST', body: { email: challenge.email, token: data.token, type: 'email' } });
      if (!result.ok) upstreamError(result, 'That code is invalid or expired. Request a fresh code if needed.');
      sessionShape(result.data);
      const confirmed = await api(s, '/auth/v1/user', { access: result.data.access_token });
      if (!confirmed.ok) upstreamError(confirmed);
      const user = userShape(confirmed.data);
      if (user.email !== challenge.email) throw new AccountError('The sign-in response did not match the requested email.');
      setSession(ctx, result.data); setCookie(ctx, 'challenge', '', 0);
      const saved = await profile(s, { user, access: result.data.access_token });
      return reply(ctx, { configured: true, account: account(user, saved) });
    }),
    session: wrapped('session', false, async (ctx, s) => {
      if (!ctx.cookies.has(ctx.names.access) && !ctx.cookies.has(ctx.names.refresh)) return reply(ctx, { configured: true, account: null });
      const auth = await authenticated(ctx, s);
      return reply(ctx, { configured: true, account: account(auth.user, await profile(s, auth)) });
    }),
    saveProfile: wrapped('saveProfile', true, async (ctx, s) => {
      const data = await input(ctx, ['username', 'favoriteStores', 'phone']);
      const username = typeof data.username === 'string' ? data.username.trim().toLowerCase() : '';
      const phone = data.phone === '' || data.phone === null || data.phone === undefined ? null : typeof data.phone === 'string' ? data.phone.replace(/[\s()-]/g, '') : false;
      if (!/^[a-z0-9_]{3,24}$/.test(username) || !Array.isArray(data.favoriteStores) || data.favoriteStores.length > 30 || new Set(data.favoriteStores).size !== data.favoriteStores.length || data.favoriteStores.some(v => !storeIds.has(v)) || phone !== null && (typeof phone !== 'string' || !/^\+[1-9]\d{7,14}$/.test(phone))) throw new AccountError('Check your username, favorite stores, and phone number.', 400, 'INVALID_INPUT');
      const auth = await authenticated(ctx, s);
      await limit('account:profile:' + auth.user.id, 20, 600000);
      const result = await api(s, '/rest/v1/price_profiles?on_conflict=id&select=' + PROFILE_SELECT, { access: auth.access, method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: { id: auth.user.id, username, favorite_stores: data.favoriteStores, phone } });
      if (result.status === 409 && result.data?.code === '23505') throw new AccountError('That username is already taken. Choose another.', 409, 'USERNAME_TAKEN');
      if (!result.ok || !Array.isArray(result.data) || result.data.length !== 1) throw new AccountError('Your profile could not be saved. Try again shortly.');
      return reply(ctx, { configured: true, account: account(auth.user, publicProfile(result.data[0], auth.user)) });
    }),
    signOut: wrapped('signOut', true, async (ctx, s) => {
      const hasSession = ctx.cookies.has(ctx.names.access) || ctx.cookies.has(ctx.names.refresh);
      let revoked = !hasSession;
      try {
        if (s && hasSession) {
          const auth = await authenticated(ctx, s);
          const result = await api(s, '/auth/v1/logout?scope=local', { access: auth.access, method: 'POST' });
          revoked = result.ok;
        }
      } catch (e) {
        if (e?.code === 'SESSION_REFRESHING') throw e;
        revoked = false;
      }
      clearSession(ctx); setCookie(ctx, 'challenge', '', 0);
      return reply(ctx, { account: null, signedOut: true, serverRevoked: revoked, message: revoked ? 'Signed out.' : 'Signed out in this browser. Server session revocation could not be confirmed.' });
    }, true),
    // Wrap account-only actions so refresh cookies survive every success/error response.
    protectedAction: work => wrapped('protected', true, async (ctx, s) => {
      const auth = await authenticated(ctx, s);
      const saved = await profile(s, auth);
      if (!saved) throw new AccountError('Finish your account profile before setting up alerts.', 409, 'PROFILE_REQUIRED');
      const value = await work({ request: ctx.request, user: auth.user, profile: saved });
      if (value instanceof Response) {
        const headers = new Headers(value.headers);
        headers.set('Cache-Control', 'private, no-store'); headers.set('Pragma', 'no-cache');
        headers.set('Vary', [...new Set((headers.get('Vary') || '').split(',').map(v => v.trim()).filter(Boolean).concat('Cookie'))].join(', '));
        for (const cookie of ctx.changes.values()) headers.append('Set-Cookie', cookie);
        return new Response(value.body, { status: value.status, statusText: value.statusText, headers });
      }
      return reply(ctx, value);
    }),
  };
}
