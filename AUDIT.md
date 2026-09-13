# Verification and known limits

Audit completed September 13, 2026. Three independent agents reviewed source integrations, security and pricing, and interface behavior. The Site owner also tested the actual browser at desktop and 390-pixel mobile widths in both themes.

## Verified

- 14 core regression tests: coupon arithmetic, explicit stacking order, conditions, expiry, bounded bodies/timeouts, credentials, destination allowlists, affiliate fallbacks, parser behavior, partial collections, Best Buy revalidation, Keepa pagination, and CDN weak cache validators.
- Three tests execute the application's actual SQL in SQLite: discovery/price-change preservation, record-kind migration, lease exclusion and request counters.
- Nine local HTTP smoke checks cover actual collected products, cache validators, authenticated ingestion, cross-origin rejection, preview-only alerts, and redirects.
- Independent provider audit: 33 mocked checks passed. Supabase migration audit: 55 PostgreSQL/PGlite checks passed, including repeated migration, all 12 RPCs, permissions, source watch ordering, and expiry bounds.
- Browser checks: categories, search, price and coupon filters, reset, modal focus/Escape, mobile dialog bounds, alert error/success feedback, light/dark mode, and WebMCP shared-state tools. A live $34.99 ESET offer with a $20 code correctly qualifies under $25 only when coupon prices are included.
- TypeScript and the production build are checked before publication.

## Fixes from review

- Partial Newegg responses preserve products from temporarily missing pages.
- Best Buy refreshes watched SKUs independently of the feed's 2,500-item display cap; incomplete responses never advance cursors. Resuming after an hour restarts catalog discovery.
- Null retailer prices cannot turn into false free offers.
- Keepa retains its actual observation time and offer type, and Warehouse notes cannot contaminate new offers.
- Carter's scope membership protects products appearing in multiple categories; failed targets no longer prevent trying later categories.
- Record upserts update their kind, including records created before the scope change.
- Response deadlines reject before cancelling streams, and bodies are bounded in bytes.
- Outbound analytics no longer delay the shopping redirect.
- Closed mobile navigation is removed from keyboard navigation; dialogs trap focus, restore their opener, and fit the viewport.
- Coupon-aware filtering, active-filter counts, distinct error feedback, URL search synchronization, and source-success timestamps remove misleading interface states.

## Connection and coverage limits

The published private site returned 542 real offers from seven sources in its initial production check. Newegg responds to the local scanner but rejected the hosted worker. There were no application errors in the production worker log check. CDN compression changes strong ETags into weak validators; the application handles both forms so unchanged refreshes can return HTTP 304.

Only actual collected offers are shown. Public adapters depend on retailer page formats and availability. Coverage excludes products/pages not yet connected, private offers, every variant or postal code, and checkout-only personalized discounts.

Best Buy and enhanced Amazon/Keepa were verified with mocked API responses; keys have not been supplied. Carter's automated browser collection returned HTTP 403 in this environment, so its live ingestion is unverified. Supabase SQL was checked in PostgreSQL/PGlite, but a real project and PostgREST connection have not been supplied.

Source-published coupon extraction currently supports Newegg and Old Navy. Other promotion text is displayed without inventing discounts. Checkout acceptance, inventory, taxes, shipping, loyalty balance and account eligibility are not verified.

Alerts are deliberately preview-only. The site does not save destinations or send email, SMS or Discord messages. Continuous collection requires the separate scanner process or a production scheduler; a website visit alone does not provide unattended 24/7 operation.
