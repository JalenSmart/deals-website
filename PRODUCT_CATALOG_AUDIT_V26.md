# V26 — observed Walmart products and exact cart listings

## Publication correction

The first publication failed before the product table was created. Its new, unapplied 0002 migration contained 21 CRLF line endings, while applied 0000/0001 were LF-only. This matches Cloudflare's documented [remote D1 compound-statement parsing defect](https://github.com/cloudflare/workers-sdk/pull/15044), including successful local execution and failed remote migration application. Only 0002 is normalized to LF; existing migration bytes and metadata remain unchanged. A Git SQL line-ending rule and a regression check prevent recurrence. Deployment results remain in the local release evidence; this note alone does not claim publication succeeded.

September 13, 2026. This follows the completed [competitor comparison](COMPETITIVE_AUDIT_V25.md) and [merchant roster](COMPETITOR_STORES_20260913.md). It addresses the gap between a discounted-deal feed and a useful shopping-list catalog. It does not establish complete Walmart inventory or regional availability.

## Implemented

- The existing scheduled Walmart page response now yields a separate product stream, including regular-price listings. There are no additional retailer requests, proxy locations, polling changes or quota changes. Failed/partial/wrong-page responses do not publish products. A failed product write preserves the previous discovery cursor.
- Products persist in the existing Sites D1 database, separate from the deal feed. Exact keys include the observed item, seller, variant, retailer offer, condition, currency, source area and canonical URL. Unknown identity stays unknown. Explicit out-of-stock evidence withdraws only its matching listing; missing cards do not withdraw the whole catalog.
- Newer observations win; conflicting observations with the same timestamp remain hidden until a newer observation resolves them. Source timestamps expire after one hour. Reads never renew them. Expired coupons are removed independently, while an explicit expired advertised-price deadline hides that price.
- Indexed product search supports names, numeric Walmart item IDs and product links. Signed cursors bind the query, page size, insertion ceiling and five-minute continuation deadline. Each request examines at most 200 candidate rows and returns up to 24 listings; the cart requests 12. It does not claim an exact catalog-wide result count.
- Cart Add/Preview rereads the exact retained listing and accepts its current saved price. Internal listing scope survives browser storage, previews and coupon allocation, preventing coupons from crossing between sellers of the same item. Manual entries and coupon estimates remain available without source products.
- Mobile cards have wider titles, larger prices, 44px Add controls and a visible checking indicator. Reduced-motion preferences suppress the spinner animation.

## Validation and limits

The full regression suite passed **1,297 tests**, with no skips. After the final mobile presentation and unmount cleanup changes, the relevant 51 UI/lifecycle tests, TypeScript and production build passed again. Evidence: `data/test-v26-final.log`, `data/v26-ui-final-tests.log`, `data/build-v26-final.log`.

The generated migration and FTS triggers passed actual local workerd D1 tests. Large valid pages split by both row count and UTF-8 payload size, then commit in one atomic batch. No existing migration was edited. A separate local D1 browser fixture contained 14 explicitly synthetic listings; none is included in the production archive or database. HTTP checks proved 12+2 pagination, separate sellers for one item, exact detail reads, two distinct scoped coupon rows, invalid-query rejection and query-bound cursor rejection. See `data/v26-local-http-proof.json`.

CUA inspected the built app at actual iframe widths of 320, 390 and 1280px. Document client/scroll widths matched at 305/305, 375/375 and 1265/1265 respectively (the remaining 15px is the scrollbar). Dark and light product rows were inspected; Add was 44×44px on mobile. A regular-price product was added to the browser basket, its matching coupon appeared, and another seller's listing could be previewed with a distinct coupon. These are local UI checks, not retailer purchase or stock verification.

A one-million-row synthetic SQLite experiment identified and fixed expensive prefix matching using an FTS configuration that stores no phrase positions and pre-indexes short prefixes. The common two-word query improved from approximately 403ms to 0.53ms median in that local fixture. This is a local database benchmark, not production latency or discovery speed. Query limits still do not guarantee constant internal database work. The compact configuration also passed actual local D1 correctness and integrity checks. References: [Cloudflare D1 SQL](https://developers.cloudflare.com/d1/sql-api/sql-statements/) and [SQLite FTS5](https://www.sqlite.org/fts5.html).

## Still open

The latest pre-release Walmart source was failing HTTP 412 and had no current retained products. This release retains future successful observations; it does not backdate archived fixtures or claim a full live catalog. Source recovery, exact branch inventory, additional merchants identified in the competitor report, configured accounts and verified alert delivery remain priorities. Image permissions, retailer schedules, account configuration and the running Best Buy collector were preserved. The broader goal remains active. Publication status and production checks are recorded separately in `data/v26-*`.
