# Verification and known limits

Audit log for September 13, 2026; later sections supersede earlier counts and connection states. Three independent agents reviewed source integrations, security and pricing, and interface behavior. The Site owner also tested the actual browser at desktop and 390-pixel mobile widths in both themes.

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
# September 13 expansion audit

Independent reviews found and fixed: Woot newest-page starvation during deep traversal; invalid/ambiguous offer withdrawal; globally truncated active catalogs; Woot home/tools products mislabeled electronics; ignored IKEA/Costco promotion expiry and Costco Online Only qualification; clipped/tilted spotlight photos; small retailer thumbnails; cross-account form state carryover; loading state stuck when clearing an area; missing directory keyboard focus; and a Worker fetch incompatibility with redirect:error. Manual redirect rejection now works on the deployed Worker runtime without forwarding secrets.

Root verification: 65 tests (including 21 account security tests and 22 scheduled-scanner tests), typecheck/build, 12 HTTP checks, actual production Cloudflare scheduled cycles with 2–4 successful scan calls per cycle. Account tests use mocked provider users only. Profile SQL was separately exercised in PostgreSQL/PGlite with owner/anonymous/cross-user cases. No remote Supabase mutation, real OTP mail or SMS was sent.

Image source checks: IKEA native 1400×1400, Old Navy original 1500×2000, Costco source 2400×2400, REI source-served 2000×2000, Steam 616×353 over tiny deal-provider thumbnails. Larger dimensions are not a claim of extra native detail or product-photo ownership. Original URLs remain fallbacks.

Live source availability can differ by hosting location. Registered sources awaiting approved feeds/keys are shown as such; a mapped physical store is never treated as verified local deal inventory. OpenStreetMap data timestamps and coverage limits are visible.
# September 13 Amazon and category expansion

90 automated checks pass, including 11 Amazon regressions and 36 scan-lane/Worker checks. TypeScript and production build pass. Twelve local HTTP checks pass with 4,126 active offers, including 293 Amazon offers at that observation. Browser QA confirmed searchable categories and collectible filtering at mobile width. The category drawer now has an opaque dark background.

Independent audit fixes: category-specific failures no longer stall Amazon rotation; missing comparison metadata no longer withdraws an AVAILABLE product; explicit grid expiration overrides contradictory featured cards. Public category and pagination coverage is documented in AMAZON_COVERAGE.md. Source availability can differ in production; disconnected retailer/Auth/notification connections remain labeled accurately.

## Best Buy public-source integration

109 automated tests pass. The default test command now includes every checked-in test suite. A fresh ordinary request to the public Best Buy clearance page returned four genuine priced SKU records and four exact-SKU original image URLs with preview fallbacks. Tests retain the two observed price-card markup variants and cover malformed prices, reference labels, untrusted pagination, head/depth progress, adapter switching, shared backoff, failed-page recovery and API-keyless scanning.

Independent review found and fixed an accidental API-watch dependency, heavy/fast lane assignment, deep-page failure stalls, insufficient retention for the advertised catalog depth and non-finite reference prices. Public observations expire after three hours; their lastChecked time changes only when actually observed. HTTP 403, 429 and verification challenges keep the shared backoff. An inaccessible or changed deep page records an error and restarts from the head after that backoff.

Public pages are incomplete advertisements. Only a few of the advertised results are fully priced in returned HTML; placeholders do not prove prices or stock. Best Buy comparable value is not confirmed price history. Current price and local availability are confirmed at the retailer. The API adapter remains preferred when its key is configured. Hosted source status is the authority for production availability.

The featured carousel is also published with continuous motion, seamless wrapping, exact hover pause and automatic resume after pointer browsing. Actual desktop/mobile-width checks verified arrow use, keyboard controls, loop continuity, manual horizontal scrolling, no page overflow and live movement after publication.

## Deal quality and source integrity — September 13, 07:40 UTC

The competitor follow-up exposed three correctness issues. Sam’s Club and REI previously treated every observed product without an accepted exact markdown as a withdrawal. They now require explicit supported stock or price evidence, a matching product URL/identity, and the requested listing page. Price ranges, hidden prices, malformed promotions, conflicting duplicates and unknown fields preserve the previous observation until its normal expiry. Archived Sam’s pages retain 31, 34 and 16 valid deals, with withdrawals reduced from 9/10/29 to 6/6/1 explicitly out-of-stock products. The archived REI listing retains all six exact-price deals, including C-prefixed outlet IDs, with no withdrawals instead of 24 speculative removals.

Newegg now visits its existing listing pages sequentially. Capacity/verification errors, Retry-After, timeouts and oversized responses stop further pages and preserve the actual error for shared source backoff. A missing page or changed parser can still yield a partial result from another established listing. These changes do not restore the current Sam’s HTTP 412 or REI HTTP 520 access failures, nor do they create a new scanning location.

Product-category overrides prioritize identifiable household products over marketing words: an area rug is no longer a toy because its title says “plush,” a purifier stays an appliance when it mentions pets, and a television stays in electronics when marketed for gaming. Independent semantic controls protect toys, media, clothing, outdoor products and accessories. The passive review used 8,433 saved rows; category-change counts are not accuracy or coverage percentages. Existing broad-classifier errors, including some vacuum-insulated drinkware, remain follow-up work.

The page’s read_deal_results tool now projects one current feed state. Matching rows remain available during ordinary background refresh, while a newly requested search hides old-query rows. Loading, refreshing, loading-more, error and unknown result count are separate signals. Ten regression tests exercise the actual coordinator and registered hook; no search preferences or contact data are transmitted to another service by this change.

The Amazon Like New archive investigation and the separate, unconnected provider prototype are documented in AMAZON_COVERAGE.md. No archived retailer page is replayed into live storage as a fresh observation.

The independent cart audit also found a cost-comparison error in the prepared add-on helper. A $10 no-coupon basket could be represented by a $13 coupon-plus-shipping plan, causing an $11 candidate to be incorrectly recommended. Comparison now selects the cheaper known no-offer or selected-offer quote on each side and carries that quote’s certainty, offer IDs and future Cash. An unquoted baseline alternative prevents a confirmed savings recommendation; unknown charges remain unknown. Automatic add-on suggestions are not enabled by this change. The visible planner also stops showing “No current coupon matches” at the same time as a coupon-fetch error.
# Observed prices and dialog audit — September 13, 08:24 UTC

This pass adds saved listing price observations without reference-price backfill. Scheduled and external writes share source-time guards; identity changes separate seller/variant/condition/location contexts. Details, limits and regression evidence are in PRICE_HISTORY.md. The companion Supabase migration is not remotely applied.

Actual local browser inspection found the shared dialog applying both `translate: -50% -50%` and `transform: translate(-50%,-50%)`. At 360px wide, the 336px dialog started at -156px, leaving half off-screen. Using native translate alone yields left=12px/right=348px/top=16px, with no document overflow. The same fix centers desktop, account, location and alert dialogs through their shared class. Price records are readable in light/dark themes; the long table has a keyboard focus target. A retained offer now visibly reports failed background detail checks.

The feed audit reproduced an avoidable contention path: ten-second cache buckets can require another build even when the catalog revision is unchanged. The losing isolate previously returned 503 after a 1.2s wait. It can now use a same-revision snapshot less than 15s old while retaining original row/coupon expiry, query/cursor binding and the existing wait deadline. Twenty-six contention/real-feed-engine tests pass. The observed production 503 at 08:04:53 had no uncaught Worker exception, but its response body was not retained; the specific production cause remains unproven. Storage/codec errors remain distinct from this tested contention fix.

eBay's single inspected public page returned 103 cards/101 IDs; a conservative prototype accepted 88 listing observations, including 65 with a prior-price reference and 42 with unknown condition. Seller identity and checkout availability remain unverified. The [eBay User Agreement](https://ocsnext.ebay.com/help/policies/member-behaviour-policies/user-agreement?id=4259) restricts recurring automated access without permission; keep the approved API/partner feed connection pending. Prototype and primary-source access findings: C:/Users/Jonat/AppData/Local/Temp/pd-ebay-discovery/README.md. No new retailer schedule was enabled.

## V17 cart import and identity validation

Added previewed browser-local CSV/TSV/pipe shopping lists and preserved exact seller/variant/listing-offer coupon constraints. Known contradictions and missing required identities no longer produce a numeric conditional amount. Reconciled selected source coupons prevent old amounts or identity from returning after page navigation. Details are in CART_AUDIT.md and COMPETITIVE_AUDIT.md.

Validation: 726 automated tests pass, strict TypeScript and production build pass. This includes 17 parser groups, 10 component lifecycle/oversize checks, 31 identity/state checks and seven retained-coupon regressions. Browser checks covered 320px dark, 360px light and 1440px desktop, keyboard preview focus, invalid ID all-or-none behavior, unknown prices and browser persistence. Browser development errors were empty. File read races were tested with mocked file objects; no live Walmart checkout, retailer account import or file-picker automation was claimed.

Carter's one ordinary clearance request returned HTTP403/challenge; setup now identifies the need for an approved product feed. No source request rate, active collector, image permission, alert delivery or audience was changed.
