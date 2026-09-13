# Saved-store recommendations and account startup audit — V32

2026-09-13. This is progress on the active Price Deals goal. Accounts remain unactivated in production; no new merchant connection, alert delivery or exhaustive coverage is claimed.

## Implemented

Connected profiles can favor their explicitly chosen stores on the recommended homepage. Ranking considers the complete filtered catalog before pagination, applies a bounded18-point score boost, and leaves every matching row available. Every fifth position takes the next unconsumed nonfavorite when one remains. Ties and continuation order use the prepared catalog timestamp. Coupon-aware scoring and expiry retain the existing rules. Search, explicit category/store selection and other sorts bypass preferences; price, condition, source ZIP and price context still constrain all candidates.

The Favor my stores switch remembers only on/off in this browser. Favorite IDs come from the current account profile. Cross-tab changes update the switch; denied storage keeps the choice in memory and explains that state. Sign-out and profile changes immediately replace feed ownership, preventing late results from restoring the former order. This implementation does not learn raw queries, infer category interests, persist a browsing history or synchronize the switch across devices.

The feed validates up to30 known public store IDs, sorts/deduplicates them and binds their canonical form to the cursor digest. Shared catalog caches continue containing public catalog data only; query-specific rankings remain request-local. Invalid/repeated/empty wire preferences fail validation. Existing cache representation advances to feed-v3. Query requests contain store choices but no profile/contact/account identifiers; the privacy page explains request logs and browser retention.

Known ACCOUNTS_NOT_CONFIGURED responses now end the readiness/session bootstrap immediately and abort the companion request. A stalled peer cannot hide the actionable error until the12-second deadline. Other readiness errors still allow existing successful profile sessions; missing CAPTCHA availability does not disable those profile sessions.

## Verification

- 1,505 full-suite tests pass, zero failed/skipped/cancelled;32 new regressions across actual account UI, feed engine/coordinator, shared cache/codec and Explorer lifecycle.
- TypeScript and production build pass. The standard build helper retains its Windows npm-path failure; the established npm build succeeded.
- Actual built browser fixtures at320,390 and1280px: no horizontal document/control overflow; switch label44px high; dark/light readability reviewed. Opt-out restores the standard order, survives reload, and sign-out removes the switch and favored order. Full UI measurements are in data/v32-ui-proof.json.
- Tests prove a favorite listing originally beyond page one is promoted, seven-item pagination preserves global discovery positions without duplication, explicit filters hold, and changed preferences reject the former cursor. Decoded shared catalog records contain no account/preference/query fields.
- Test account/CAPTCHA/API fixtures are isolated. No real account, provider redemption, OTP/email/SMS/Discord message, profile mutation or database migration occurred.

## Distinct production transport observation

V31 browser session requests could stall while readiness returned the known503. One hidden navigation eventually displayed a Cloudflare resource-limit page. Its matching available worker event at15:27:32.293 UTC reports canceled,0ms CPU and517151ms wall time. Earlier requests were canceled at approximately12seconds. Owner-bypass requests returned503 JSON promptly; built local dispatch and five local middleware checks also returned promptly.

The bypass header explicitly skips the hosting sign-in gate, so the access paths differ. Installed Sites docs list /signin-with-chatgpt, /signout-with-chatgpt and /callback as reserved paths, with no evidence that /api/account/session is reserved. Current [Cloudflare limits documentation](https://developers.cloudflare.com/workers/platform/limits/) distinguishes cancellation from exceeded CPU/memory outcomes. These facts do not locate a handler CPU failure or prove a platform routing collision. No endpoint was renamed and no resource limit was changed on speculation. The V32 UI error-ordering fix is independently verified; it is not presented as a fix for that transport behavior.

## Competitor and access follow-through

[Updated gap matrix](COMPETITIVE_GAPS_V32.md) compares shipped features and still-missing local markdown evidence, conditional campaigns, working services and merchant connections. Source snapshots retain their distinct timestamps. Store labels, parsers and archived prices do not count as live coverage.

Wayfair's officially documented anonymous models_demo API returned500 in one bounded15:19 UTC read; no retry or new live source resulted. Earlier Wayfair/UA fixtures remain offline research. Supabase MCP tools remain unavailable; no credentials were retrieved from caches and Auth activation has not been inferred from installation messages. The existing Sites D1 catalog and Best Buy collector remain in place.

Publication status and passive production verification are recorded after deployment in data/v32-release-status.json and data/v32-production-proof.json. The full goal remains active. Next priorities: working merchant access, exact product-by-branch evidence, conditional campaign modeling, verified Auth/alert activation when accessible, and attributable freshness metrics.