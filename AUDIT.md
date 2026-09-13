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

## V18 saved finds and coupon contention

Saved finds keeps up to 50 exact listing snapshots on this browser, with optional USD item-price targets. The original saved price and source timestamp survive future checks. Matching uses the same 17-field identity as observed price history, including seller, variant, listing offer, condition and supplied source area. Expired, missing, failed, changed-identity, older or conflicting same-time observations cannot mark a target as met. Unknown identity and local stock remain explicitly unverified; targets exclude coupons, tax, shipping and later rewards. This does not send alerts or sync accounts.

Persistence validates bounded data and takes an exclusive browser lock, then re-reads the revision before each write. Missing locks or unavailable storage use an explicitly labeled tab-only mode. Malformed browser data stays untouched until a guarded reset is confirmed. Independent hook tests found and fixed stale reset confirmations and delayed reset completions overwriting another tab's newer list. Pagination moves focus to the new list heading. Passive checks use at most three requests for the visible ten-item page, stop when hidden or closed, resume after cancellation, and reject old-page responses.

V17's first production wave included coupon/feed 503 responses; a subsequent serial wave succeeded. Those initial failures remain recorded in data/v17-cold-production-proof.json. This pass adds coupon projection single-flight within an isolate and an incremental bounded 2.5-second shared-cache wait for a losing builder. Only the lease owner may release its claim; an expired owner stops before further projection work. This wait is not a total HTTP latency bound and does not establish the cause of every feed 503.

The coupon client performs at most one short retry, validates response rows before rendering, and shares the endpoint's Retry-After deadline across basket/library queries. Polls, manual refreshes, query changes and visibility resumes preserve a longer cooldown; a later response can extend an already pending retry's deadline. Hidden or superseded requests cannot update the current query. No retailer request budget or collector schedule changes.

Local browser checks exercised save, $35 target, $39.99 to $29.99 comparison, persisted target after reload, seller change and missing-offer retention. At 320px dark and 360px light, dialogs start 12px from the edge with no document or dialog horizontal overflow; inspected buttons and fields are at least 44px tall. Final release validation is recorded after all checks pass.

The first full V18 suite passed 815 tests and failed one existing randomized challenge-cookie tamper test. Investigation reproduced alternate base64url spellings whose unused trailing bits decoded to the same authenticated ciphertext. This was not a change to the encrypted email/nonce/expiry or an OTP bypass. The decoder now rejects noncanonical encodings; deterministic regressions cover all trailing-bit aliases, the original failing suffix, actual IV/ciphertext/tag changes, invalid syntax and expiry. Rejections make zero mocked provider calls. All 29 account tests pass against the integrated fix; account service configuration remains unchanged.

Final code validation: 836 tests pass with no skips, TypeScript passes and the production build succeeds. Independent catalog compatibility checks accepted all eight pages of the captured 192-row coupon catalog. Saved-find lifecycle tests cover restoration after a year, target edits after six months and storage failures without data loss. Final desktop inspection at 1440px centers the 800px dialog at x=320; browser errors are empty. Light-theme small labels were increased to 12px and their color darkened from a measured 4.36:1 contrast to above 5:1 against the white card. Synthetic local saved entries were cleared through the UI after testing.

## V19 feed wait, explanations and category precision

V18's first concurrent production wave returned both coupon queries 200, Amazon feed 200 and Best Buy feed 503. Six serial follow-up reads returned 200. A freshly reloaded default homepage also hit its 15-second client timeout, then recovered 24 cards on its ordinary poll. These observations are preserved under data/v18-*.json; the precise cause of that browser timeout is unproven.

The feed's former 1.2-second shared wait could end before a peer's completed snapshot was read/decoded. The candidate uses an additional maximum 2.5-second wait with at most eight bounded probes, retaining the 15-second same-revision fallback and exact cursor/expiry checks. Conservative 20-second owner fences stop later preparation/publication phases after lease expiry. They cannot cancel a storage write already issued before expiry. No client timeout, source schedule, retailer budget or snapshot format changed. Thirty-six actual-module contention/fallback checks pass, including late publications and expired-owner cases.

A narrow primary-product rule now identifies finished insulated drinkware before the broad vacuum fallback. On the archived 8,433-row corpus, ten classifications change: one appliance false positive and nine previously unknown products become home. Device/accessory, book, child-product and blender controls remain protected. This is not a current inventory or global accuracy measurement.

Added How it works, Privacy & data, and Affiliate disclosure pages, linked from the feed and cart planner. Independent copy audit corrected ambiguity between saved item price and reference price, removed unsupported no-extra-cost wording, clarified retailer scan timing versus page refresh, and made alert-preview wording distinguish a new destination from an existing profile. Small commission notices now remain adjacent to card purchase links. Operator/contact, account-deletion and provider-retention gaps remain explicit in PUBLIC_LAUNCH_FACTS.md.

Manrope and DM Sans are now locally served, unchanged font files under retained SIL OFL notices. This removes the external Google Fonts CSS import and preserves the established typography. See FONT_LICENSES.md. Retailer image permissions and owner-private audience remain unchanged.

V19 validation: 907 tests pass with no skips; TypeScript and production build pass. Actual browser checks covered 320px light, 360px dark and 1440px desktop, all three information routes, native anchor navigation, both footer entry points, loaded local fonts and no horizontal document overflow. Header, contents and footer navigation targets are at least 44px tall. Nine local page/font/license requests return 200 with expected HTML, WOFF2 signatures and OFL notices. Browser development errors are empty. Deployment verification is recorded separately under data/v19-* after publishing.

## V20 — competitor comparison, exact product search and reusable filters

936 tests, typecheck and build pass. Root integrated independent tests for opaque identifier collisions, contradictory product URLs, retailer scoping, actual gzip search metadata roundtrip, filter hydration/popstate/history preservation, clean share URLs and numeric bounds. Main search parses supported product links locally; shared/retained pages never request the pasted URL. Source budgets and external collectors are unchanged. The cache representation is feed-v2. Browser verification and release evidence are recorded in data/v20-* files.

## V21 — conditional Walmart add-on comparison

Added single immediate-offer comparisons for a manual or saved-product preview; counts the original basket's existing discount and the full extra-item cost. Optional charges cannot treat blank as zero, and all six inputs reset when the comparison changes. Future Cash and unknown eligibility never become immediate savings. No retailer scans occur during calculation.

Independent actual-module tests found and fixed unknown baseline identity overstating benefit, preview pagination loss, duplicate coupon IDs, out-of-order preview requests, clear/reset mismatches and completed worker results reviving after edits or failed recalculation. Root fixed sticky-summary overlap and mobile price/quantity alignment. All 1,026 tests pass without skips, typecheck/build pass, and 320/360px dark plus 1440px light browser checks show no horizontal overflow or browser errors. Synthetic local fixtures were cleared. See ADDON_AUDIT_V21.md for examples, evidence and limitations; publication evidence follows in data/v21-*.

## V22 — discovery continuity and retained listing age

Independent reviews confirmed the Amazon unpriced-page loop fix, exact CheapShark token withdrawals, bounded rotation/TTL and coupon catalog-growth protection. Source freshness aggregates current listing observations rather than source attempt time and remains independent of visible filters. The full 1,077-test suite passes, with unchanged source budgets, passive reads, image permissions and account configuration. Typecheck and build pass. Detailed evidence and remaining limits are in DISCOVERY_AUDIT_V22.md; browser and production checks follow under data/v22-*.

## V23 location follow-through

Source-ZIP filtering and direct area browsing, superseded postal/GPS guards, request cancellation/timeouts and preserved provider cooldowns are covered by 1,124 passing tests plus TypeScript/build. See LOCATION_AUDIT_V23.md for evidence, responsive-test limitations and remaining gaps. Production status is recorded separately in data/v23-*.

## V24 production cache follow-up

V23's first simultaneous production ZIP reads exposed a short shared-cache wait. Worker logs also showed canceled initiating requests. V24 widens the bounded feed wait and registers complete feed/coupon flights with the Worker lifetime. Six actual-engine and ten shared-lifetime regressions cover slow publication, errors, cleanup and unchanged ownership/expiry guards. See CACHE_AUDIT_V24.md; failed V23 samples remain intact and V24 production evidence is recorded separately.

## V25 competitive audit and shopper recovery
Prepared September13, 2026. Complete expanded retailer roster and updated feature/speed comparison: COMPETITIVE_AUDIT_V25.md, COMPETITOR_STORES_20260913.md, audit/hidden-clearances-retailers-20260913.json and audit/competitor-coverage-panel-20260913.json. Exact panel queries found16 current-catalog misses among16 publicly identifiable Home Depot items; eight other identities were gated/unassessable. No retailer availability or global coverage percentage is established.

Shipped-candidate fixes:12-second total detail fetch/body deadline, per-attempt cancellation, late-result suppression, exact returned-ID validation, explicit retry and transport-error versus404 wording. Retain current cached detail/history during routine refresh errors. Store-directory Browse now resets all other filters; empty failing sources and retained rows with failed latest checks receive distinct labels. Recovery controls use stacked44px-minimum actions.

Validation:1,161 tests pass (21 new independent hook/component cases), typecheck and production build pass. The standard build helper failed on its Windows npm-path resolution; the unchanged project npm run build succeeded. CUA checked actual320px iframe and1280px desktop widths with no page overflow. Temporary HTTP proxy supplied503/stalled-body/404 responses to the real built app; no fixture was written to a database. A stalled body timed out and the next normal poll recovered to404. Mobile Retry and Browse were operable. Detailed evidence: data/test-v25.log, data/typecheck-v25.log, data/build-v25.log, data/v25-ui-proof.json.

No schema, feed budget, retailer polling schedule, image permission or alert destination changed. Walmart regular-product retention remains designed but not integrated. Publication and post-publish status are recorded separately; the broader goal remains active.

## V26 observed product catalog

Integrated regular-price Walmart products from the existing request stream into separate indexed D1 storage and passive search/detail APIs. Exact seller/variant/offer/source-area identity carries through Add, Preview, saved browser lines and coupon allocation. Product writes are monotonic, same-time conflicts hide, explicit OOS is listing-specific, and observations expire without extending on reads. Valid large batches split by encoded bytes and remain atomic. Indexed search uses bounded candidate pages and signed query-bound continuation.

Full validation: 1,297 tests pass, then 51 relevant tests pass after final mobile/cleanup changes; TypeScript/build pass. Three actual browser widths have no document overflow, and mobile Add is44×44px. Local real-D1 HTTP and UI tests use14 synthetic listings only. See PRODUCT_CATALOG_AUDIT_V26.md and data/v26-* for details, benchmark limits and release evidence. Production source recovery and account/alert services remain unfinished; no broad coverage or detection-speed claim is made.

## V28 giveaway coverage and final boundary audit

Expanded the already-connected GamerPower feed without additional requests or a faster schedule. Independent fixture review removes five expired Active entries and three platform promotions, while retaining both descriptions and claim instructions. Source-listed worth no longer creates fabricated former-price discounts. Added giveaway labels, explicit source deadline uncertainty, strict duplicate/status/field validation, listing/codec roundtrip preservation and WebMCP type/eligibility guidance.

The original full suite passed1,311 tests. Final review then caught and repaired silent unknown-status withdrawal and lost listing/tool labels; the final full run passes1,314 tests, with TypeScript and production build also passing. Final test/build logs and publication/live browser evidence are recorded in data/test-v28-final2.log, data/typecheck-v28.log, data/build-v28.log and data/v28-*. No schema, physical-retailer connection, image permission or account/alert activation changes are included. Full findings and limits: GIVEAWAY_COVERAGE_AUDIT_V28.md.


## V29: price context, listing identity and mobile details

Added shareable online/warehouse/source-area/unspecified price-context filtering and exact listing identifier guidance. Propagation includes server query validation, cursor/query keys, cancellation, filter reset, URL restoration and WebMCP schemas/results. Unknown stored context remains unknown. ASIN/SKU/product identifiers require agreement; seller/variant/offer case is retained. Three independent regressions were repaired: nonstring item IDs crashing matching, unreported known record/link conflicts, and stale clipboard completion after a same-ID seller change.

Full suite 1,324/1,324 passed before final presentation-only refinements. Final relevant UI/lifecycle/tool suite 25/25, TypeScript and production build pass. Mobile 320/390 and desktop 1280 dark/light browser fixtures verified fit, selectable/copyable IDs, optional details, 44px controls, sticky close, normal note scrolling and context filtering. PRICE_CONTEXT_AUDIT_V29.md contains exact scope and the iframe pointer limitation; data/v29-* records publication and live follow-up. No source activation, scan-rate change, schema, merchant media or account/alert configuration is included.


## V30 category precision and signup readiness findings

Added explicit product-kind rules for appliance/furniture/networking/grocery/health/book and other missing nouns. Independent review fixed 17 additional word-collision cases (seven historical listings and ten synthetic cases), preserving Nike Book 2 shoes, toys/crafts, media, smartwatches, patio tables and child-audience taxonomy. The fixed fresh 182-listing sample has 65 Other-to-specific corrections. No live completeness/accuracy percentage is inferred. All 1,399 tests, TypeScript and production build pass; logs and post-publication proofs are in data/v30-*. Full scope, source research and account dependency map: CATEGORY_AUDIT_V30.md.


## V31 account readiness, lifecycle and mobile fixes

Added local readiness and compact Turnstile UI, fresh-proof resend handling, strict bounded account responses, absolute cooldowns and cancellation/response ownership. Fixed old account hydration overwriting newer actions, optional-phone restoration and local logout when configuration/budgets/providers are unavailable. Remote revocation is reported conservatively. The close control stays reachable in a scrolled mobile profile. All 1,473 tests, TypeScript and production build pass; 320/390/1280px isolated UI checks pass. See ACCOUNT_AUDIT_V31.md and data/v31-* for scope/evidence.

No production Auth configuration, database migration, real send, new source or scan-rate change. Supabase tools remain unavailable; readiness is local configuration metadata, not proof of provider setup. Existing accounts/favorites and alerts are not claimed live. The full active goal continues with preference ranking, permitted merchant activation, product×branch evidence and freshness/latency measurement.
