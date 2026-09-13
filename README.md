# Price Deals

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
| Amazon | Featured public offers | No key |
| Amazon with Keepa | Paged price-change discovery across Amazon, marketplace new, lightning, Warehouse, Like New and Prime offer types | KEEPA_API_KEY |
| Best Buy | Cursor-based catalog discovery, change queries, and oldest-first watched-SKU refresh | BESTBUY_API_KEY |
| Newegg | Today's deals, promotions and clearance; published coupon codes | No key |
| Nike | Selected sale, men's shoes and women's shoes listings, including observed regular-price products | No key |
| Old Navy | Clearance listings, variant prices and published coupon conditions | No key |
| Ulta | Sale listings with unambiguous single prices | No key |
| Steam | Featured discounted games/bundles | No key |
| CheapShark | Current top 60 discounted offers across its active stores | No key |
| GamerPower | Active game giveaways | No key |
| Carter's | Separate browser collector across clearance, deals and brand listings | Retailer currently returns HTTP 403 to automated collection here |

Coverage is partial. The app does not claim every SKU, size, color, local store, personalized offer or hidden checkout price. The UI displays up to 2,500 current records. Source status shows actual responses and connection failures.

Discovery runs on source schedules rather than page views. Independent API calls run concurrently; large HTML pages are collected in sequence to control memory. Per-source leases prevent duplicate workers. Source retry signals and token budgets govern throughput. Best Buy's two query types share a daily allowance, and Keepa paging waits for enough tokens.

Best Buy watched products are revalidated in batches of 100 after five minutes; records expire after one hour without confirmation. A long scanner outage restarts full discovery. Keepa's discovery API supplies observations that may be up to 12 hours old. Those timestamps are retained and displayed; candidate discovery is not a new checkout verification.

## Coupon prices

Each supported offer can show its retailer reference price, current price, eligible code total, copied code, instructions and restrictions. The reference label distinguishes a store list price from a Keepa 90-day average.

Newegg and Old Navy parsers extract explicitly published monetary discounts and codes. The planner evaluates eligible combinations in currency cents. Multiple coupons combine only when their source rules grant mutual stacking and specify application order. Current public adapters do not establish arbitrary multi-code stacking.

Membership/cardholder conditions remain visible. Ambiguous minimum-spend offers, capped discounts, expired offers, free gifts and shipping promotions are not silently subtracted from an individual item. Taxes and shipping are excluded; checkout acceptance is unverified. The “Use eligible coupon prices” control includes conditional estimates in filtering and sorting and can be switched off.

## Continuous production scanning

Host scripts/scanner.mjs on an always-on Node service with SCAN_BASE_URL and the matching server SCANNER_TOKEN. Run it with your platform's process supervision/restart support. POST /api/scan is authenticated and uses durable source leases, so multiple workers do not multiply upstream requests.

The website has a cold-start fallback to collect when it receives visits, but that does not replace an unattended worker. Owner-private Sites access additionally requires a durable supported machine-access connection; a short-lived preview authentication token is not a 24/7 deployment strategy. The local scanner works while its process and computer stay running.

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
