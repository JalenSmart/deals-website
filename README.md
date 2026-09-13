# Price Deals

September 13 update: a separate Best Buy public collector now shares the hosted source lease, cursor and cooldown, with atomic publication and replay protection. Product photos are enabled across sources, with higher-resolution renditions, original fallbacks and category artwork only when a photo is unavailable. Mobile navigation, touch targets, card typography and image-free highlights were audited and improved. [Collector setup, validation and access findings](PUBLIC_COLLECTOR.md). The Walmart planning cart and shared coupon shelf are live; account personalization, full-catalog access, working alerts and source reliability remain tracked in GOAL.md.

A dark-first deal explorer with real product ingestion, coupon estimates, price-aware filters, durable discovery times, store/category navigation, and alert setup. Light mode, keyboard-accessible dialogs, reduced-motion support and mobile layouts are included.

## Run locally

Requires Node 22.13 or newer. Install dependencies with npm install, then create .dev.vars using .env.example as the field reference. Give SCANNER_TOKEN and ABUSE_HMAC_KEY independent random values of at least 32 characters. They stay on the server.

```powershell
npm run dev
npm run scan
```

Run those commands in separate terminals. The scanner runs independently of visitors. The browser refreshes the cached feed every three seconds while visible, with conditional requests and no overlapping refreshes.

For a fresh local database, build once and apply the initial migration once:

```powershell
npm run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_brown_bedlam.sql
```

The existing local checkout already has its D1 migration applied. Do not replay that initial migration on an existing database. Use new migrations for later schema changes.

```powershell
npm test
npm run typecheck
npm run test:smoke
npm run build
```

The smoke test requires the local server and a populated feed. If the Windows npm shim fails, run the underlying Node scripts directly; for example, node scripts/run-framework.mjs build.

## Current source coverage

| Source | Discovery | Connection |
|---|---|---|
| Amazon | Featured offers plus advertised department/category grids and pagination | No key |
| Amazon with Keepa | Paged price-change discovery across Amazon, marketplace new, lightning, Warehouse, Like New and Prime offer types | KEEPA_API_KEY |
| Best Buy | Public clearance pages; only fully priced advertisements are usable | No key; current hosted availability appears in source status |
| Best Buy Catalog API | Cursor-based catalog discovery, change queries, and oldest-first watched-SKU refresh | BESTBUY_API_KEY |
| Newegg | Today's deals, promotions and clearance; published coupon codes | No key |
| Nike | Selected sale, men's shoes and women's shoes listings, including observed regular-price products | No key |
| Old Navy | Clearance listings, variant prices and published coupon conditions | No key |
| Ulta | Sale listings with unambiguous single prices | No key |
| Steam | Specials, discounted new releases, top sellers and daily picks from one featured response | No key |
| CheapShark | Bounded top, recent and paged sale discovery across active stores | No key |
| GamerPower | Active games, DLC/rewards and playable tests; platform promotions excluded | No key |
| Woot | Sale catalog pagination across its advertised departments | No key |
| Walmart | Clearance and savings listings | No key; hosted requests have returned HTTP 412 |
| The Home Depot | Featured Daily Deals | No key; source-store prices |
| IKEA | Offers, Family prices and Last Chance | No key |
| Sam’s Club | Clearance and savings-center pagination | No key; hosted requests have returned HTTP 412 |
| Costco | Warehouse and online savings advertisements | No key; membership required |
| REI | Sale, clearance and outlet pagination | No key; hosted requests have returned HTTP 520 |
| Carter's | Connection-pending directory entry; archived browser collector requires a usable source | Retailer currently returns HTTP 403 to automated collection here |

Coverage is partial. The app does not claim every SKU, size, color, local store, personalized offer or hidden checkout price. All active collected records are available to the filters across 31 categories. Source status shows actual responses and connection failures. Lowe’s, Micro Center, Target, B&H and Adorama still require a usable retailer/feed connection.

Discovery runs on source schedules rather than page views. Independent API calls run concurrently; large HTML pages are collected in sequence to control memory. Per-source leases prevent duplicate workers. Source retry signals and token budgets govern throughput. Best Buy's two query types share a daily allowance, and Keepa paging waits for enough tokens.

Best Buy’s API watches are revalidated in batches of 100 after five minutes; API records expire after one hour without confirmation. The public fallback requests one page per run, follows validated next links and revisits the first page every third run. It targets a one-minute interval, subject to shared scanner capacity and upstream responses. Public observations expire after three hours without a new observation, allowing approximately 83 advertised pages to be traversed at nominal pacing. Missing placeholders never withdraw products or renew their timestamps. Broken depth pages restart discovery after backoff; throttling and verification responses retain shared backoff. Comparable Value is a retailer comparison, not verified price history. Stored image candidates remain hidden until reuse permission is established; current cards use category artwork.

A long Best Buy scanner outage restarts full discovery. Keepa's discovery API supplies observations that may be up to 12 hours old. Those timestamps are retained and displayed; candidate discovery is not a new checkout verification.

## Coupon prices

Each supported offer can show its retailer reference price, current price, eligible code total, copied code, instructions and restrictions. The reference label distinguishes a store list price from a Keepa 90-day average.

Newegg and Old Navy parsers extract explicitly published monetary discounts and codes. The planner evaluates eligible combinations in currency cents. Multiple coupons combine only when their source rules grant mutual stacking and specify application order. Current public adapters do not establish arbitrary multi-code stacking.

Membership/cardholder conditions remain visible. Ambiguous minimum-spend offers, capped discounts, expired offers, free gifts and shipping promotions are not silently subtracted from an individual item. Taxes and shipping are excluded; checkout acceptance is unverified. The “Use eligible coupon prices” control includes conditional estimates in filtering and sorting and can be switched off.

## Continuous production scanning

The connected Cloudflare account runs price-deals-scanner on minute triggers, with separate fast/API and heavy/HTML loops. Calls are bounded within each cycle; shared durable source leases prevent duplicate requests. Public Amazon and Best Buy use the heavy lane; their keyed APIs use the fast lane. Production scheduled calls have been verified with HTTP 200. Access tokens are stored as secret bindings.

scripts/scanner.mjs remains available for a separately hosted Node service using SCAN_BASE_URL and the matching server SCANNER_TOKEN. The website also has a cold-start fallback, but unattended scanning is handled by the scheduled Worker. Owner-private access tokens must remain valid; source status exposes collection failures. A local scanner runs only while its process and computer remain running.

The Carter's worker uses Playwright in a separate browser context:

```powershell
npm run scan:browser
```

It uses the same scanner token, claims a short-lived ingestion lease, and reports failures honestly. It does not use personal browser sessions. Retailer access must work before this collector can populate products.

## Supabase

D1 is the default storage on the bundled runtime. To use Supabase, apply supabase/migrations/202609130001_price_deals.sql to your project and set SUPABASE_URL plus SUPABASE_SERVICE_ROLE_KEY as server secrets. The adapter switches only when both exist.

All 12 RPCs and tables are limited to service_role; anonymous and authenticated browser roles cannot operate them. The service key must never use a public frontend environment prefix. The migration includes source leases, bounded records, withdrawal, cleanup, source-specific watches and request counters.

## Alerts and affiliate setup

Email, SMS and Discord category preferences are preview-only in this release. Destination checks, same-origin checks, bounded input, HMAC-based abuse counters, consent and validated thresholds are present. No contact details or subscriptions are saved and no messages are sent.

When connecting delivery later, add verified subscriptions, unsubscribe tokens, encrypted destinations, deduplicated jobs, per-destination/global delivery budgets and an authenticated administration path. Provider credentials remain server-side.

Shopping links go through /out/[id] and validate stored retailer destinations. AFFILIATE_TEMPLATES is an optional JSON map from retailer IDs to HTTPS templates; {url} is encoded and {asin} is the Amazon product ID. Malformed configuration falls back to the original valid link. CheapShark attribution is preserved. Affiliate accounts and approvals are separate setup; click counts do not imply commission income.

## Primary integration references

- [Best Buy APIs](https://bestbuyapis.github.io/api-documentation/) and [published limits](https://developers.bestbuy.com/legal)
- [Keepa deal discovery](https://keepa.com/api-docs/deals.html) and [deal object fields](https://keepa.com/api-docs/deal-object.html)
- [Newegg order and promotion rules](https://kb.newegg.com/knowledge-base/how-to-place-an-order?lang=en)
- [Nike promotion terms](https://www.nike.com/help/a/promo-code-terms/) and [Ulta public coupons](https://www.ulta.com/promotion/coupon)
- [CheapShark API](https://apidocs.cheapshark.com/) and [GamerPower API](https://www.gamerpower.com/api-read)

See AUDIT.md for verified behavior, fixes and remaining connection limits. GOAL.md records the accepted product scope.
# Expanded catalog, location and accounts

The current update includes original-image upgrades for Amazon, Steam/CheapShark, IKEA, Old Navy and REI, with fallbacks; Woot, Walmart, Home Depot, IKEA, Sam’s Club and Costco discovery; REI pagination with explicit source status; a searchable store directory and count; and opt-in approximate GPS or ZIP/city lookup for mapped businesses, including food, shoes and beauty. Nearby national-chain online offers are explicitly separate from confirmed local prices or inventory.

Date-only IKEA/Costco promotions expire at the end of the advertised day using America/New_York as the application calendar policy. The source date is displayed; the code does not claim that retailers supplied an exact time zone. Card-specific dates override campaign dates.

The Cloudflare account now runs `price-deals-scanner`: minute triggers, bounded within-minute scan calls, source leases and upstream retry handling. Both access tokens are secret bindings. Scheduled production calls were verified with HTTP 200. The website remains owner-private.

Accounts use server-side Supabase email OTP, encrypted challenges, HTTPOnly cookies, verified users, profiles with RLS, username/store preferences and an optional unverified phone. Apply `supabase/migrations/202609130002_accounts.sql`, configure `SUPABASE_URL`, a publishable/anon key, `ACCOUNTS_ENABLED=true`, the production `APP_ORIGIN`, and the email template containing `{{ .Token }}`. Set ABUSE_HMAC_KEY (at least 32 characters). For the built-in verification UI, set AUTH_CAPTCHA_REQUIRED=true, AUTH_CAPTCHA_PROVIDER=turnstile, and AUTH_CAPTCHA_SITE_KEY to the public widget key. Enable matching Turnstile protection in Supabase Auth, keep its secret there, and configure proper email delivery before a public launch. GET /api/account/readiness describes local setup only; see ACCOUNT_AUDIT_V31.md. Native Supabase MCP login succeeded, but remote project/schema/configuration has not been applied in the current tool session. The UI accurately shows setup unavailable until configured. Do not set the service-role key unless the catalog migration has been applied; that key switches catalog storage from D1 to Supabase.

Alert validation requires a complete verified account; email must match that account, SMS requires a verified profile phone, and Discord URLs are strictly restricted. Delivery remains disconnected by the accepted base-setup scope. No messages or production accounts were created during testing.

The default test command covers pricing, parser, database, source lanes, scheduled scanning and account protections. AUDIT.md records dated validation results. The former 2,500-newest cutoff was removed, including a regression case that retains an older Amazon offer after 2,501 newer Woot offers. Supabase catalog reads page through PostgREST ranges. The client uses server-side filters, stable bounded pagination and independent exact-item lookup. FEED_AUDIT.md records the measured initial-response reduction and cache checks.

## September 13 comparison-driven improvements

Hidden Clearances is being compared against our actual source coverage, condition-specific offers, local-stock evidence, mobile UX, alerts, and refresh behavior. See COMPETITIVE_AUDIT.md for the completed public-site comparison and its current-versus-historical status; GOAL.md keeps the prioritized follow-up scope.

The latest interface adds privacy-preserving share links (`/?deal=ID`), native Share and Copy controls, an unavailable-offer view with no purchase link, and client-side removal of known expired/out-of-stock offers even if a refresh fails. Cards show the individual observation age and flag saved prices while their source is not live. Global freshness is labelled as the latest source update; source attempts and successful checks are distinct. Source-area details show supplied location fields without implying local stock. Unspecified availability defaults to unknown.

Best Buy's coordinated external collector first published four real products to production at 2026-09-13 04:42:20 UTC and completed subsequent pages successfully. Its active Windows process uses the protected local configuration and shared source leases/cooldowns. The computer must remain awake. The regular Cloudflare scanner continues the other sources. Product photos were initially suppressed; the later V37 restoration enables source photography following the request to restore photos.

Validation: 176 automated checks, TypeScript, mobile direct-link/Copy/close/inactive-offer checks, 44-pixel share controls, no observed page overflow at 360/390 pixels, and no browser console errors in the checked flows. Shared links do not include search, location, or account parameters. They still respect the site's existing owner-private audience; separate public sharing approval is required to change that audience.

## Paged catalog

The browser uses GET /api/feed with server-side search, category, store, condition, price, discount and coupon-aware sorting. Each response returns up to24 rows, up to24 featured picks and summaries across the complete current catalog. Load-more cursors bind the normalized query to a120-second immutable shared snapshot; new scans refresh the loaded window atomically. GET /api/deal?id=... resolves an exact shared offer independently of page position. The legacy GET /api/deals remains available for collector compatibility.

D1 is the active backend. Before enabling Supabase storage, apply every migration, including20260913051101_feed_storage_expiry.sql. It adds authoritative expiry metadata and the service-role-only pd_read_deals_page keyset RPC. No remote Supabase migration was applied in this pass.

Shared prepared catalogs contain public deal data, never saved search text or account preferences. gzip records are bounded at1.8MB encoded /24MB raw. Growth past those bounds requires partitioned catalog preparation; it must not silently truncate offers. Response pages retain individual offer/coupon validity deadlines.

Validation: npm test, npm run typecheck, npm run test:feed against a running local preview. Feed API smoke checks use real local data and do not purchase or subscribe.

## Saved-store recommendations and account recovery

When connected, a profile's favorite stores can boost the recommended homepage order across the full filtered catalog. Every fifth position makes room for the next eligible nonfavorite listing when one remains. Search, explicit category/store selection and other sort orders take precedence. Price, condition, ZIP and coupon constraints still apply before ranking. The Favor my stores switch is remembered in this browser; it can be turned off. No raw search history or inferred category profile is persisted by this feature. Accounts remain unactivated in production.

A known account-configuration error now ends both startup requests immediately so a hanging companion cannot hide it until the request timeout. Tests cover both response orders, retry, closing and stale replies. See PERSONALIZATION_AUDIT_V32.md for validation and the distinct unresolved production browser/session transport observation.

## V33 coverage and card alignment

The existing Steam request now consumes discounted new-release/top-seller/daily sections alongside Specials, with strict USD cents, duplicate-state and expiry validation. The captured response yields29 distinct offers instead of the prior10 Specials, without an additional request or a shorter five-minute schedule. This remains a featured selection, not all Steam sales.

A final explicit-product fallback resolves253 of1,892 Other listings in the fixed9,007-row sample. Category lookup on retained deals benefits without renewing prices or timestamps. Current Walmart product-index rows remain unchanged until observed again. Cards now share section heights across adjacent columns so optional eligibility and coupons do not misalign prices/actions. See COVERAGE_LAYOUT_AUDIT_V33.md for evidence and limits.

## V34 coupon timing and qualified prices

Immediate coupon totals exclude later-order rewards, rebates and credits; current terms/codes remain separately visible and expired authoritative metadata cannot revive old raw coupon text. Walmart planning lines retain condition, membership and source-area qualifications across persistence and extra-item comparisons. Amazon and Home Depot parsers now withhold conflicting/ambiguous observations while preserving supported expiry and exact-item evidence. Request schedules are unchanged.

All 1,919 regression checks, TypeScript, final build and the scoped mobile/desktop flows passed. See OFFER_INTEGRITY_AUDIT_V34.md for evidence and remaining limits, and SOURCE_ACCESS_V34.md for the documented Lowe's/Target/Walmart connection decisions. This pass adds no new live physical source or delivery service.

## V35 — comparison, visible filters and clearer cart evidence

[Current competitor audit](COMPETITIVE_AUDIT_V35.md) compares actual store membership, local/online workflows, alerts, coupons, mobile presentation and the limits of speed claims. [Complete store differences](COMPETITOR_STORES_V35.md) distinguish labels from working feeds. Active filter chips and direct store-directory navigation improve browsing; additional codes copy safely, and unchanged saved cart previews keep their original source timestamp. Repriced previews remain manual estimates. 1,946 tests, TypeScript and production build pass. See CART_PROVENANCE_AUDIT_V35.md for verification and remaining dependencies.

## V36 — reviewed local observations and today's handoff

Exact branch/product reports now have an operator-only import/review/withdrawal workflow, private audit history and expiry-bound public ZIP results. Mobile report conditions remain visible and the location close button stays reachable while scrolling. 1,995 tests, TypeScript and build pass. See LOCAL_REPORTS_V36.md and TODAY_REVIEW_2026-09-13.md for setup and remaining goals. No new merchant feed or customer-message delivery is claimed.
