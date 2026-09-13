# Account readiness and lifecycle audit — V31

2026-09-13. This release advances the active Price Deals goal with account reliability and narrow-screen usability. It does not claim account-provider activation, alert delivery, extra retailer coverage, or measured competitor-speed parity.

## Fixed behavior

- Public, uncached GET /api/account/readiness exposes only local configuration availability and a public Turnstile site key. Required missing/unsupported widget configuration prevents code requests without disabling existing session/profile operations. Readiness is not a provider connectivity test.
- Account requests have a 12-second total deadline covering fetch and streamed JSON, a 128KB response bound, strict UTF-8 and endpoint schemas, and cancellation. Malformed responses retain known HTTP status and Retry-After; object-valued display messages cannot reach React rendering.
- Signup serializes mutations with a synchronous guard, cancels on closing, and rejects stale results. Parent account hydration is aborted before modal work or explicit account changes, preventing old session responses from overwriting a newer sign-in/sign-out.
- Initial/resend email requests use fresh ephemeral CAPTCHA proofs. Expiry, errors, timeout, reset and unmount invalidate old callbacks. Unsolved email typing preserves the iframe; editing a solved email resets it once. Continue and Resend share an absolute cooldown including server Retry-After. OTP confirmation itself remains separate from requesting a new code.
- Verified profiles restore their optional phone field visibly, preventing accidental removal on save. Inputs cannot change while their submission is pending. Store search has an explicit empty result.
- Same-origin, bounded-JSON logout clears browser session/challenge cookies when account configuration, abuse budget or provider availability prevents remote revocation. It does not send upstream requests past the budget. Remote revocation is only reported after successful provider revocation (or no local session). SESSION_REFRESHING remains a retryable 409 without deletion cookies.
- Compact verification layout, centered primary controls, wrapping email text and a sticky 44px close control fit narrow screens. Alert actions explicitly say preview because delivery is not configured.

## Validation

- 1,473/1,473 full-suite tests pass. New coverage: 74 actual-module regressions across readiness, logout, transport, request bounds, forms, parent response ordering and CAPTCHA lifecycle. Three independent agents reproduced failures before the changes and reviewed the candidate.
- TypeScript and production build pass. The bundled build helper has the existing Windows npm-path failure; the project's established npm build succeeded. A rebuild while the local Wrangler watcher held dist failed with EPERM; stopping only the owned audit server and rebuilding resolved it.
- Actual built UI in isolated browser fixtures: 320px sign-in, code confirmation, saved-phone restoration, profile save and logout; 390px and 1280px profile. Light and dark observed. No horizontal dialog overflow: measured clientWidth/scrollWidth 294/294 at 320px signup, 279/279 at its long profile, 349/349 at 390px profile, and 603/603 at desktop (620px dialog).
- Sticky close remained visible after lower profile controls scrolled into view. Primary mobile controls were 48px high; close was 44px. Fixture iframe pointer offsets required keyboard activation for some controls; this is a wrapper limitation.
- Browser fixture provider routes and Turnstile API were synthetic and isolated. No real OTP, account creation, CAPTCHA redemption, email/SMS/Discord delivery, database migration, source activation or production test write occurred.
- Logs/proofs: data/v31-tests.log, data/v31-ui-proof.json, data/v31-local-server.log and later data/v31-production-proof.json / data/v31-release-status.json. Test providers and local fixture contact data do not enter the deployment archive.

## Activation contract and remaining scope

Apply the existing profile migration with its own-row RLS and explicit authenticated grants before enabling accounts. Auth uses the Supabase publishable/anon key and user JWT; do not add a service-role key just for Auth because the catalog adapter switches away from Sites D1 when that key is present.

Required local values: ACCOUNTS_ENABLED=true, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY (or SUPABASE_ANON_KEY), ABUSE_HMAC_KEY at least 32 characters, APP_ORIGIN. For this UI's bot check: AUTH_CAPTCHA_REQUIRED=true, AUTH_CAPTCHA_PROVIDER=turnstile, AUTH_CAPTCHA_SITE_KEY=<public key>. Enable matching Turnstile bot protection in Supabase Auth and keep the matching secret there. Configure authorized Site hostname and real email delivery/template. The local token-presence gate alone does not establish external CAPTCHA enforcement.

The raw OTP request forwards gotrue_meta_security.captcha_token to Supabase. Do not redeem the same token in a separate Cloudflare Siteverify call first: it is single-use. Turnstile is loaded directly only when needed, with compact 150×140 sizing, explicit rendering and manual recovery. Official references: [Supabase CAPTCHA](https://supabase.com/docs/guides/auth/auth-captcha), [raw auth-js mapping](https://github.com/supabase/supabase-js/blob/master/packages/core/auth-js/src/GoTrueClient.ts), [Turnstile widget configuration](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/), [validation contract](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).

Supabase tools remain unavailable in this task; no remote configuration was inferred from installation messages. Production readiness is checked passively after publishing. Alerts have no delivery/subscriptions yet; favorite stores do not yet influence ranking. Browser cancellation fences UI response ownership, not a cross-device or cross-tab server revocation protocol. AccountSetup assumes its mounting lifecycle owns the active account; future external identity-change paths must remount or explicitly cancel it.

The competitor findings and retailer gaps remain in COMPETITIVE_AUDIT_V25.md, COMPETITOR_STORES_20260913.md and CATEGORY_AUDIT_V30.md. Follow-up priorities remain provider setup verification when callable, preference-informed ranking, genuine permitted merchant feeds, product×branch availability evidence, freshness and measured ingest latency. Preserve source backoff and the running Best Buy collector. The full goal remains active.
