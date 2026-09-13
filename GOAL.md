# Active product requirements

Build in C:\Users\Jonat\OneDrive\Desktop\Deals Website.

- Attractive, responsive, working multi-store deal website, including Amazon, Best Buy, Carter's and broad gaming/clothing/electronics coverage.
- Main page ranks biggest deals and shows when offers became available when known; distinguish first discovery from source publication.
- Dedicated category sections including clothing, electronics, gaming, baby/kids, home, beauty, sports.
- Continuous discovery with maximum available useful throughput, parallel source workers and no arbitrary application cooldowns. Respect upstream capacity and retry signals to keep service functioning.
- Supabase integration, durable product state and first-seen times, source status, migrations and setup.
- Future affiliate support: validated server-side outbound redirects, per-retailer templates, click accounting and disclosure.
- Category-based alerts via email, SMS and Discord webhook (added September 12, 2026).
- Alert protections: verified subscriptions/consent, unsubscribe, destination validation, bounded delivery, deduplication, signup abuse protection, encrypted destinations, server-only credentials and authenticated administration/ingestion.
- Verify real ingestion, UI behavior on desktop/mobile, backend invariants and deployment. Do not label simulated products or disconnected sources as live.
- Dark and light modes, restrained motion/effects, organized store/category navigation, readable responsive cards and keyboard-accessible dialogs.
- Expand discovery beyond sale landing pages: catalog pagination, individual product observation, observed price changes and wider source coverage. Track coverage accurately; do not claim every product or hidden deal is discoverable.
- Maximize useful scanning throughput through batching, shared source budgets, prioritization, independent workers and source cache awareness. Respect retry signals; location rotation is not a substitute for upstream capacity.
- Independent subagent audits of functionality, visuals/accessibility and security; fix discovered issues and verify the results autonomously.
- Discover source-published coupons and promotion rules. Show regular price, current price, eligible coupon price, codes and instructions. Combine coupons only when stacking and eligibility are explicitly supported; label conditional/unverified offers and never invent checkout savings.

## Current state

## Overnight improvement scope · September 13

- Continue autonomous fixes, measured expansion and independent audits overnight. Prioritize mobile readability, touch scrolling, accessible controls, fast useful discovery and regression protection. Research official sources for further improvements after the audits.
- Treat 99.9% of available deals and 99% of regional stores as aspirational coverage targets, not measured results. Define denominators from observed source catalogs and nearby store inventories; publish measured coverage, failures, freshness and detection latency without inventing inaccessible deals or local inventory.
- Remember signed-in shoppers' favorite stores, categories and useful search preferences across visits. Rank the home feed toward those interests while retaining a visible proportion of varied discovery. Preserve explicit filters and sorting. Provide clear controls to disable/reset learning and avoid storing contact details or location in behavioral history.
- Keep account-dependent functionality honest until Supabase Auth and migrations are connected. The end product should help the community discover useful savings, with validated affiliate redirects and transparent monetization.
- Build a dedicated coupon section and Walmart-first cart savings planner. Match source-published coupon eligibility to manually entered or supported imported cart items, quantities and subtotal; suggest qualifying additions only with an explicit before/after total and net benefit. Distinguish immediate checkout discounts, conditional offers and later rewards. Expand beyond Walmart only after its behavior and data quality are verified. Never claim a coupon was tested at checkout without an actual authorized checkout check.
- Polish store directory, cards and the overall visual system, including mobile. Add recognizable store logos from identifiable permitted sources, retain readable store names and reliable image fallbacks, and avoid implying partnership or endorsement.
- Review specific legal/commercial risks using current authoritative sources: retailer access and affiliate terms, image/logo permissions, disclosure placement, privacy/account data, and claims about discounts/local availability. Fix supported issues, document unresolved approvals and do not promise immunity from complaints or takedown.
- Latest clarification supersedes logo request: do not add company logos or use product images whose reuse rights are not established. Retain plain retailer identification where appropriate and a clearly independent service. Continue broad deal-data scanning; some uncertainty in retailer access is accepted, while retry signals and shared source budgets remain enforced. Do not present accepted uncertainty as legal clearance.
- Walmart planner should support searchable regular-price products as well as sale items, quantities, and a local planning cart. Build a full-catalog connector when a suitable complete product feed is available; never label a deal-only subset as every item in Walmart. Preserve exact product/seller/variant identity and location limitations.
- Keep shared durable deal and coupon records so visitors read already-discovered results immediately. Background collection refreshes existing offers and discovers new ones; record last-checked time, expiry and real source state. A separate structured coupon catalog should retain evidence, eligibility and refresh history for cart matching.

## Current implementation

Worth a closer look: up to 24 varied picks, chronological browsing, smooth continuous rightward scrolling with a seamless loop, hover pause and automatic resume on pointer leave, previous/next controls, native horizontal touch scrolling, reduced-motion support and pause while keyboard focus is inside. Arrow clicks and touch gestures never require a resume button. An explicit motion toggle remains available. Preserve browsing position across refreshed data and pause while a dialog is open.

September 13 expansion: all advertised Amazon categories and paginated grids; 31 UI categories with searchable navigation and Other; independent fast/heavy scanner lanes sharing source budgets. Record restock tracking separately from discount discovery: permanent watched SKUs, explicit stock transitions, and measured detection/delivery latency are required for future Pokémon-style restock alerts. No geographic rotation to evade a retailer's shared allowance. Technical findings and current limits are in AMAZON_COVERAGE.md.

Latest expansion: add Walmart, Lowe's, Home Depot, IKEA, Sam's Club, Micro Center and other verified major retailers; maintain explicit connection and location/membership conditions. Improve image quality with verified larger original assets, fallback chains and uncropped gaming artwork. Evaluate the requested Higgsfield integration; installation returned an authenticated Runway connection, so Higgsfield itself remains unconfirmed.

The responsive dark/light interface, persistent D1 storage, independent scanner, source adapters, validated redirects, coupon planner and code instructions are implemented. Coupon estimates can drive price filters and sorting. Supabase's 12 RPCs and migration are implemented; independent database and provider audits pass. Security and visual findings have been fixed and browser-tested. Details and coverage limits are recorded in README.md and AUDIT.md.

Amazon advertised grids and featured offers, Woot, Newegg, Nike, Old Navy, Ulta and gaming feeds collect actual products. Best Buy now has a public-clearance fallback with exact-SKU originals, partial-page semantics, pagination and discovery recovery; local collection is verified and source status records hosted results. The enhanced Best Buy catalog API and Amazon/Keepa still require keys. Carter's browser collector is implemented but the retailer returned HTTP 403 here, so live collection remains unavailable. Alerts are preview-only by the accepted scope. The production Cloudflare scanner is connected and scheduled.

Existing Site registration is recorded in .openai/hosting.json; reuse it. The site is published with owner-private access at https://price-deals-radar.jonathandc-dev.chatgpt.site. Its first production check collected 542 offers from seven responding sources. Newegg works locally but rejected the hosted worker. Source credentials remain transient and are never committed.

Alert scope clarified: build the base UI, validation and secure extension points now. Email/SMS/Discord sending, actual subscriptions and external accounts will be connected later. No recipient information is saved by preview validation.

## Operating accounts

Latest additions: optional approximate live location or manual ZIP/city selection; nearby stores across food, grocery, shoes, beauty and other retail; account-gated alert preferences; username, verified email, favorite stores and optional phone; clickable count of stores with current offers and searchable full directory; high-resolution retailer originals with fallback chains. External account/email/SMS activation remains separate from the functional base.

Future social distribution: connect X, Instagram and other chosen networks when ready, then automate a curated selection of genuinely useful deals with broad appeal. Rank using price confidence, meaningful savings, brand/product demand, freshness, eligibility and availability; deduplicate reposts, include codes/instructions and affiliate disclosures, use clear genuine product images, and maintain per-network formatting and publishing controls. No social accounts are connected and no posts are authorized for immediate sending. Domain recommendation: PriceDealsRadar.com if checkout confirms availability; keep domain and handles consistent. No domain purchased.

Cloudflare account connection verified; price-deals-scanner scheduled Worker configured with minute triggers and bounded within-minute source checks. Production service secrets are stored only as secret bindings. Supabase MCP has authenticated successfully for the supplied project; native tool discovery in this already-running task is still pending reload. Profile migration and Auth configuration have not been applied remotely.

No Amazon/Best Buy API keys, Supabase configuration, SMS/email credentials, or recipient destinations have been supplied. Build functional integrations and expose accurate connection states. Do not claim activated integrations or send external test notifications without authorized destinations.

## Competitive audit added September 13

Audit Hidden Clearances across https://www.hiddenclearances.com/deals/in-store and related public pages. Compare store coverage, local stock/aisle evidence, discovery and refresh claims, filters, deal detail, coupons, alerts, community contributions, trust signals and mobile usability against actual Price Deals capabilities. Separate observable behavior and published claims from undisclosed ingestion speed. Prioritize useful gaps with measured validation and implement suitable additions without copying their content, images or branding.

## Comparison priorities and verified progress

- Public Hidden Clearances audit added: examine all available navigation, retailer pages, representative online/in-store details, guide, webhook form, native app claims, login and legal disclosures. Account-only inventory and undisclosed backend behavior remain unverified.
- Immediate fixes implemented: direct deal links and sharing, unavailable-deal state, local removal of known expired offers, individual checked times, saved-price indicators, accurate source/freshness/availability/location labels. Best Buy's external collector is verified live in production (first four products at 04:42:20 UTC).
- Prioritize the two confirmed missing Amazon Like New examples (ASUS B0F732KMQQ and Logitech B07PFB72NL), using exact seller/condition/variant evidence. Expand Lowe's and Target connections; distinguish a store-directory entry from a working source.
- Add moderated local clearance reports with store/ZIP, shelf price, aisle/bay when supplied, observation time, evidence and expired/wrong-price reporting. Build verified per-store inventory feeds separately; mapped store locations alone do not establish stock.
- Future cart/alert additions: saved-item target prices, stock transitions, quiet hours, category/store/distance rules, shelf-tag/barcode lookup, and genuine price history. Preserve preview-only alert delivery until explicitly connected.
- Benchmark source observation to database commit to feed display to alert delivery separately. Record p50/p95, age distribution, HTTP failures/backoff and measured source coverage. Competitor claims of minute updates or thousands of stores are not independently measured latency/coverage.

## Prepared work for the next implementation pass

Walmart cart calculator is integrated at /coupons with browser-local shopping lists, manual regular-price items, exact saved-item lookup, conditional coupon estimates, a shared coupon shelf, and a browser worker. See CART_AUDIT.md for validation and remaining full-catalog/add-on/checkout integration work.

Signed-in preference ranker: C:/Users/Jonat/AppData/Local/Temp/pd-personalization/personalization.mjs and INTEGRATION.md. Database prototype: C:/Users/Jonat/AppData/Local/Temp/pd-personalization-db/preferences-prototype.sql, README.md, verify-preferences.mjs; 213 PGlite checks pass. Defaults are enabled/learning enabled, with verified own-account enforcement and epoch/revision stale-write protection. Root must create the real migration through the Supabase CLI before integrating it. No remote preference schema has been applied.

Target/Lowe's source investigation: C:/Users/Jonat/AppData/Local/Temp/pd-target-lowes-research/README.md. Public Target clearance response had no priced products; Lowe's returned 403. Official partner-feed documentation exists, including Lowe's store-specific price/stock/promotion data; actual credentials, schemas and approved scope remain unavailable. Preserve accurate source status.

## Catalog delivery improvement

Integrated server-side search and stable cursor pagination, whole-catalog summaries, independent exact offer details, and atomic refresh of loaded pages. Per-row storage/coupon expiry prevents stale cached listings. Shared compressed snapshots avoid repeating whole catalogs for every visitor. D1 active; new Supabase keyset/TTL migration authored and independently tested, not remotely applied. Browser/mobile and production verification recorded in FEED_AUDIT.md. Continue the remaining Walmart cart, signed-in preferences, source expansion and measured alert delivery work after this release.

## Competitive audit follow-up — 06:42 UTC

The requested entire public Hidden Clearances comparison is recorded in COMPETITIVE_AUDIT.md, with current findings preceding historical evidence. Root traversed all 209 public in-store posts (Home Depot 139, Lowe's 37, Walmart 24, Costco 9). Independent detail review confirmed eBay, Mattress Firm, Disney Store and LG; four directory additions explicitly retain feed-connection-pending status. Public/private post ages do not establish scanner latency or 133-retailer completeness.

This pass adds highest-price and ending-soon sorting, and corrects Walmart's empty diagnostic-envelope rejection while preserving actual partial/error handling. Verify a fresh successful hosted Walmart check before calling the source restored. Do not activate the prepared external Walmart collector merely because another execution location is available; retain current budgets and cooldowns.

Production follow-up: Walmart succeeded at 06:58:19 UTC after Version 13; at 07:03 UTC it retained 55 offers and was backing off after a newer HTTP 412. Keep that distinction visible. A subsequent feed reliability fix shares simultaneous same-revision builds and waits briefly for another instance's shared snapshot before retrying, with bounded work and unchanged scan/authentication boundaries.

Prioritize source reliability, store/SKU observations and reviewed local reports, Amazon Like New misses, Target/Lowe's and eBay source access, truthful merchant/seller identity, required basket spend for bundles, and historical reference-price evidence. Then finish active account personalization and verified alert delivery once services are connected. Dedicated coverage/coupon guidance and accurate policy pages remain pending. The Walmart planning cart and shared coupon shelf are already live; full-catalog access, cart import and automatic net-positive add-on recommendations remain unfinished.

Prepared multi-source collector handoff: C:/Users/Jonat/AppData/Local/Temp/pd-multisource-runner/README.md (86 mocked tests), C:/Users/Jonat/AppData/Local/Temp/pd-walmart-collector-audit/README.md (13 storage/cursor checks), and C:/Users/Jonat/AppData/Local/Temp/pd-walmart-collector/README.md (strict Walmart payload prototype). These are not deployed or active. Existing Best Buy process remains untouched. A future handoff must validate process identity, preserve source deadlines across restart, persist capacity cooldown before failure acknowledgement, and share the same per-retailer lease.

## Deal quality follow-up — 07:40 UTC

This pass fixes Sam’s Club/REI unsupported withdrawals, Newegg error propagation and sequential capacity handling, household-product category precedence, and WebMCP result consistency during refresh. Details and evidence are in AUDIT.md. These are integrity improvements; current access failures and missing retailer connections remain visible.

The separate Amazon Like New prototype is at C:/Users/Jonat/AppData/Local/Temp/pd-amazon-like-new/ with 50 synthetic tests. It has no key, live verified offer fixture or established redistribution license. Preserve exact seller/condition/shipping/source-time identity and shared source budgets if integrating it later. It is not an active source. Continue the Walmart cart audit, source reliability, local store/SKU evidence, real price history, and connected account/alert work after this pass; the overall goal remains active.

## Price evidence and mobile follow-up — 08:24 UTC

Implemented bounded observed listing price history, source-time ordering guards shared by scheduled and external collectors, and retained seller/variant/offer identity fields. See PRICE_HISTORY.md. D1 is active; companion Supabase changes are prepared and locally tested, not remotely applied. Verify initial history observations after deployment before claiming production collection. No earlier prices are backfilled and no global coverage guarantee is made.

Fixed the shared dialog's double centering (CSS translate plus transform), which pushed mobile dialogs off-screen. Local mobile/desktop checks now center the dialog correctly. Added readable light-mode history text, exact keyboard-scrollable records and a visible failed-detail-refresh status. A bounded same-revision feed fallback reduces avoidable refresh contention while preserving row/coupon expiry and cursor identity.

eBay investigation: C:/Users/Jonat/AppData/Local/Temp/pd-ebay-discovery/README.md. One public snapshot yielded 103 cards, 101 distinct listing IDs and 88 conservative parsed listing observations. Keep the directory's feed-pending status: approved partner/API access remains unconnected. No recurring eBay scraping was activated. Newegg's normal 07:53:20 check now reports its actual HTTP 403; Walmart's 08:02:27 attempt returned 412 and its retained offers had expired. Best Buy continued collecting normally.

Continue product/store-specific local clearance, the confirmed Amazon Like New gaps, Target/Lowe's and approved eBay feeds, useful full-catalog Walmart cart access, net-positive add-on recommendations, and connected personalization/alerts. The overall goal remains active.


## Cart usability and evidence follow-up — September 13, 08:49 UTC

V16 added actual observed listing price history and fixed shared mobile dialog centering. Production history was verified at 08:28 UTC for Amazon and Best Buy; it starts from observations after deployment and is not a backfilled lifetime history. The earlier gaps for pagination, direct links, both price directions and ending-soon sorting are also resolved.

This pass adds browser-local Walmart shopping-list import: CSV, TSV or pipe rows, exact unit prices, optional product URL/item ID, unknown prices, preview and atomic append. Invalid rows, mismatched IDs, oversized text and capacity changes cannot partially add a list. This is manual shopping-list import, not a Walmart-account/cart connection or full-catalog feed.

An independent audit found and fixed known variant/listing-offer mismatches producing conditional coupon amounts. Complete source identity now survives coupon projection, cart persistence and calculation. Known contradictions are ineligible; a required but unknown identity has no computed amount. A newer selected coupon amount or identity also survives page changes; a complete accepted response removes absent selections without inferring withdrawal from partial pages.

The public competitor roster and 209-post distribution above remain dated 06:33 UTC observations. No new exhaustive count or private latency measurement was made. Their core eight chains were already listed; eBay, Disney Store, Mattress Firm and LG were added earlier as connection-pending directory entries. Carter’s single 08:33 UTC public clearance request returned a verification challenge and no products. Its official affiliate page links CJ; actual program approval, feed availability and refresh schedule remain unconfirmed. [Carter’s affiliate program](https://www.carters.com/affiliateprogram).

The highest-value remaining competitor gaps are reviewed store/SKU clearance reports, exact condition-level discovery, functioning feeds for missing chains, working saved-item targets and eventual verified alerts, and explicit bundle/upfront-spend economics. Product-specific local evidence remains the largest difference. Our broader online observation count is not a measure of superiority or comprehensive coverage. Saved finds with exact identity and passive freshness checks is a useful next bounded feature; cross-device personalization and alert sending still depend on connected account services.

Continue the broader overnight goal. Full Walmart catalog access, automatic net-positive add-ons, local product/store observations and connected account preferences/alerts remain unfinished.

## V18 work — September 13, 09:23 UTC

Added exact-listing Saved finds with browser-local persistence, USD targets, bounded passive checks and unavailable-offer retention. Independent audits cover cross-tab reset races, cancellation, query replacement, cooldowns and pagination focus. Coupon cold-cache contention now shares builds and permits a bounded additional wait; client Retry-After deadlines apply across basket/library panels. All 836 tests and TypeScript pass; production build succeeds. A noncanonical account-challenge encoding discovered by the full suite is now rejected. Deployment evidence is recorded separately after publishing.

Continue the existing active goal after this release. Product/store-specific clearance, full Walmart product access, approved missing retailer feeds, account-linked preferences and verified alert services remain the highest-impact incomplete work. Do not represent directory entries as live catalog connections, mapped stores as verified stock, or observed row counts as total market coverage.

## V19 follow-up — September 13, 09:45 UTC

The live V18 coupon path passed simultaneous requests, but a feed waiter still returned 503. V19 increases its bounded shared wait and adds expired-owner phase checks without weakening source expiry or cursor identity. It also corrects insulated drinkware categories, adds factual help/data/affiliate pages, and serves the existing licensed fonts locally. All 907 tests, TypeScript and build pass; mobile/desktop browser checks and nine local page/font/license responses pass. Deployment evidence is recorded separately after publishing. Continue local product/store evidence, approved catalog access and connected account/alert work; the broader goal remains active.

## V20 competitor audit follow-through

- Fresh full public Hidden Clearances in-store traversal: 209 unique posts at 10:01:14Z, comprising 139 Home Depot, 37 Lowe’s, 24 Walmart and 9 Costco. Counts, posting ages and marketing claims do not establish retailer detection latency or local stock accuracy.
- Implemented exact existing-product search and complete filter links; preserve passive reads and source budget/backoff. Validate against recorded identity, not a bare merchant name.
- Next priorities: Walmart add-on cost comparison; structured reviewed local/editorial observations; working Lowe’s/Target and condition-specific source connections; persisted verified alerts once services are available. Keep any needed account/provider connection explicit.
- Add per-target successful revisit age, queue/commit/feed timing and a reviewed comparable-offer coverage panel before claiming scan superiority or near-total coverage.
- Detailed current comparison: COMPETITIVE_AUDIT_V20.md and COMPETITOR_SPEED_AUDIT.md. Goal remains active; accounts, notifications, local stock and universal coverage remain incomplete.

## V21 Walmart extra-item comparison

Implemented conditional single-item comparison with independent before/after coupon choice, full addition cost, optional scenario-specific shipping/tax/fees, exact preview-product matching and explicit current-basket Add. Unknown evidence remains unknown; future rewards are separate. Independent reviews fixed false baseline savings, preview races, retention/deadline gaps and stale worker results. All 1,026 tests and typecheck/build pass; 320/360px dark and 1440px light browser checks pass. Details: ADDON_AUDIT_V21.md.

Automatic full-catalog candidate discovery, local SKU/store evidence, connected missing feeds, account preferences and real alerts remain active requirements. This is progress toward the overnight goal, not completion or measured universal coverage.

## V22 discovery and freshness

Fixed Amazon depth traversal across distinct unpriced pages with an equal-request regression; expanded CheapShark into a bounded head/recent/depth rotation at its unchanged ten-minute interval, with explicit ending-sale withdrawals and two-hour retention. Scanner status now exposes actual listing ages across each current source catalog. Coupon browsing no longer fails merely because unrelated couponless categories exceed 20,000 rows; independent raw/output/codec limits remain.

All 1,077 tests, typecheck and build pass. See DISCOVERY_AUDIT_V22.md and data/v22-* for local and release evidence. Continue branch-specific evidence, working source connections and account/alert activation; preserve honest coverage and timing claims. The goal remains active.

## V23 location browsing and reliability

Added explicit source-ZIP browsing from the area panel and full shareable filter state. Nearby retailer actions clear unrelated filters. Fixed obsolete postal/GPS callbacks, watcher replacement, browser request timeout/recovery and provider Retry-After handling across map/postal queries. Kept reported source locations distinct from branch inventory. All 1,124 tests, typecheck and build pass; see LOCATION_AUDIT_V23.md and data/v23-* for validation and browser limitations.

CheapShark's scheduled recent pass succeeded at 11:33 UTC with 119 retained observations across head/recent results. This is bounded expansion, not complete market coverage. Continue reviewed local product/branch evidence, functioning missing feeds and connected accounts/alerts. Do not mark the overnight goal complete.

## V24 production contention follow-up

V23's concurrent production audit exposed temporary feed errors that local tests did not reproduce. Preserve those failed samples. Extend the existing feed waiter to five seconds without adding pointer-read slots, and register feed/coupon shared work with the Worker lifetime so a departing visitor does not abandon work needed by peers. Six slow-owner and ten shared-lifetime regressions supplement the existing suite. See CACHE_AUDIT_V24.md for cause, limits and final validation records. Continue the active broader goal after release; this cache fix is not evidence of universal source coverage or completed account services.


## V25 full competitor comparison and recovery fixes
The September 13 public audit expanded the competitor roster to 130 dropdown labels plus four primary chips; preserve aliases, reward services and unknown labels rather than asserting 134 feeds. See COMPETITIVE_AUDIT_V25.md, COMPETITOR_STORES_20260913.md and audit/ for complete durable evidence. At12:11 UTC, all16 identifiable Home Depot products in the first24-post sample were absent from our retained catalog; eight gated identities were unassessable. This is a bounded sample, not a universal coverage percentage.

Implemented12-second detail fetch/body deadline, stale-work cancellation, explicit retry/error versus404 states, directory filter resets and clear failing-source labels. Continue the active goal after validation/publication.

Priorities: (1) reviewed exact-product/branch evidence and Walmart/Lowe's/Target source recovery; (2) separate regular-price Walmart product catalog, preserving exact seller/variant/offer/area identity and expiry from existing scan responses; (3) configured accounts and verified alert delivery; (4) source investigation for Kohl's, Dick's Sporting Goods, Macy's, Wayfair, Academy and Samsung; (5) campaign/bundle/reward modeling, product identifier guidance and related/context browsing; (6) measured per-target revisit and alert stages. Do not claim near-total coverage or faster detection from row counts or UI refresh speed. Walmart parser/catalog design is prepared outside the Site but is not integrated. The broader goal remains active.

## V26 Walmart product catalog and cart identity

The separate observed-product catalog is now integrated: regular-price observations, D1 indexed search, exact listing detail, monotonic/out-of-stock handling, independent product/coupon expiry, private browser basket persistence and listing-scoped coupon calculations. See PRODUCT_CATALOG_AUDIT_V26.md. Full suite: 1,297 passing tests; final presentation/lifecycle checks: 51 passing plus TypeScript/build. Mobile widths 320/390 and desktop 1280 were inspected against an isolated local D1 fixture. No additional retailer scan was added.

Continue source recovery and verified local product/branch evidence first, then account/alert activation and the merchant gaps identified in COMPETITIVE_AUDIT_V25.md. Walmart's currently failing source remains a real coverage constraint; the product index is not full inventory. Do not mark this broader goal complete.

## V28 gaming coverage and source access follow-up

Expanded the existing attributed GamerPower request to games, DLC/rewards and playable tests at its unchanged ten-minute interval. The inspected98-row response yields90 candidates after expired offers and platform promotions are excluded. Preserve eligibility instructions, distinguish offer types, reject malformed snapshots and stop using source-listed worth as a verified former selling price. Listing/tool projections preserve these distinctions. See GIVEAWAY_COVERAGE_AUDIT_V28.md and data/v28-* for validation and actual release evidence.

Academy has a prepared offline parser; Macy's returned 403 and Gap returned a productless shell. None is an enabled new retailer connection. Walmart 412 remains upstream of parsing. Continue reviewed exact-product/branch evidence, functioning missing sources, then connected accounts/alerts and campaign economics. The competitor report and full store roster remain COMPETITIVE_AUDIT_V25.md and COMPETITOR_STORES_20260913.md. The broader goal stays active.


## V29 price context and exact listing guidance

Implemented explicit evidence-context filtering throughout the feed, URL state, pagination and WebMCP tools, plus exact ASIN/SKU/product identifiers with optional seller/variant/offer details. Independent review fixed malformed-identity crashes, record/link conflict reporting and obsolete seller copy confirmations. Mobile notes now scroll within the main panel and the close control remains accessible. Full suite 1,324 passing; final relevant UI/tool suite 25 passing; TypeScript/build pass. See PRICE_CONTEXT_AUDIT_V29.md and data/v29-* for evidence.

Kohl's and DICK'S returned 403; Samsung supplied 21 unpriced product-link targets; Wayfair supplied 33 events and one inspected event with six priced displayed variants. These are research results, not enabled feeds or licensed feed grants. Continue verified local product/branch evidence, source recovery, approved missing retailer connections and connected accounts/alerts. The broader goal remains active.


## V30 category discovery and activation audit

Resolved 65 Other listings in a fixed 182-row production sample using explicit product kinds, with 75 new ambiguity/regression checks. All 1,399 tests, TypeScript and build pass. This improves category discovery of retained offers, not source coverage. Corrected Woot sports/computers fallbacks and detail comparison wording; see CATEGORY_AUDIT_V30.md and data/v30-*.

Verified retailer-specific partner feed offerings: Jomashop through CJ and Under Armour US through Awin advertiser 15431 (advertised daily updates). No feed account entitlement or new source activation is claimed. UA has a 23-observation offline prototype with 12 passing tests. Walmart 412, Sam's Club 412, REI 520 and Newegg 403 were current failures at 14:29 UTC.

Next concrete account work: readiness plus CAPTCHA UI/token lifecycle and bounded signup request handling. Account favorites are stored only after configuration and do not yet affect ranking; alerts have no subscriptions or delivery. Supabase tool access and actual runtime settings remain unverified. Do not add a service-role key merely for Auth; it would change catalog storage away from Sites D1. See Temp/pd-v30-account-audit/README.md. Continue the full active goal; no completion or blocked claim.


## V31 account readiness, lifecycle and mobile fixes

Added local readiness and compact Turnstile UI, fresh-proof resend handling, strict bounded account responses, absolute cooldowns and cancellation/response ownership. Fixed old account hydration overwriting newer actions, optional-phone restoration and local logout when configuration/budgets/providers are unavailable. Remote revocation is reported conservatively. The close control stays reachable in a scrolled mobile profile. All 1,473 tests, TypeScript and production build pass; 320/390/1280px isolated UI checks pass. See ACCOUNT_AUDIT_V31.md and data/v31-* for scope/evidence.

No production Auth configuration, database migration, real send, new source or scan-rate change. Supabase tools remain unavailable; readiness is local configuration metadata, not proof of provider setup. Existing accounts/favorites and alerts are not claimed live. The full active goal continues with preference ranking, permitted merchant activation, product×branch evidence and freshness/latency measurement.

## V32 — controlled saved-store recommendations

Implemented full-filtered-catalog favorite-store ranking, discovery positions, remembered opt-out, query-bound cursors and immediate logout/profile ownership updates. Account bootstrap now surfaces a known disabled-configuration response without waiting for a stalled companion. 1,505 tests and built mobile/desktop fixtures pass. Accounts remain unactivated; this slice adds no new live physical retailer or alert delivery. See PERSONALIZATION_AUDIT_V32.md and COMPETITIVE_GAPS_V32.md. Publication and source evidence are recorded separately. The full goal remains active; no coverage percentage or speed advantage is asserted.

## V33 — featured-sale coverage and usable category/card presentation

The same Steam response now yields29 observed discounts versus the previous10 Specials in the captured fixture, at the unchanged five-minute schedule. Strict identity/USD/price/state/deadline validation rejects inconsistent snapshots. A final category fallback resolves253 of1,892 Other rows in the fixed9,007-row sample, with explicit product evidence and collision tests. Shared card tracks align prices/actions and preserve wrapping offer conditions across mobile/desktop layouts. Full suite1,819 checks pass. See COVERAGE_LAYOUT_AUDIT_V33.md and data/v33-* for final build, publication and production evidence. No new physical source, real account or delivery service was activated. The full goal remains active.

## V34 — offer integrity and visible cart qualifications

Keep deferred rewards out of immediate coupon arithmetic, preserve current nonnumeric terms and suppress expired raw fallback. Harden Amazon ended/conflicting observations and Home Depot exact pricing context without changing source request cadence. Carry product condition, membership and source area through the cart and extra-item comparison. All 1,919 tests, TypeScript and final build pass; built 320/390/1280px checks verified these flows. See OFFER_INTEGRITY_AUDIT_V34.md and SOURCE_ACCESS_V34.md. No new live merchant or account/alert activation is claimed. The full goal remains active.

Next bounded cart follow-up: preserve checked timestamp/catalog provenance for an unchanged, unexpired observed extra-item preset. Existing manual provenance is conservative but misleading; exact preset/listing/title/price/expiry must be revalidated, and repriced or replaced previews must not inherit observed-price provenance. Continue local branch evidence and authorized physical merchant feed access as the larger coverage priority. Do not infer price-tracker permission from generic Walmart affiliate approval; current official terms require a compatible specific entitlement.

## V35 — competitor comparison and usability corrections

Compared public desktop/mobile Hidden Clearances pages, all 130 expanded retailer labels plus four primary chips, local-detail gates, group setup and guide against current code and saved production evidence. Implemented visible removable active filters, direct searchable-store navigation, safe additional-coupon copying and exact unchanged-preview source provenance. 1,946 tests, TypeScript and build pass. See COMPETITIVE_AUDIT_V35.md and CART_PROVENANCE_AUDIT_V35.md.

Next priorities remain real product-by-branch evidence, one functioning verified alert channel, actual source access/restoration, conditional campaigns/related-current-offer continuation, and measurable target revisit/publication timing. No new merchant or live account/alert activation is claimed. The full active goal continues.

## V36 — local evidence and requested daily close

Added exact branch/product/condition observations, private operator review and immutable receipts, concurrency-safe current reports, six-hour observation-bound expiry, public ZIP display and price requirements. 1,995 tests, TypeScript and build pass. Actual mobile QA found and fixed a scrolling-away close button. See LOCAL_REPORTS_V36.md.

He requested today's work to close for review. Finish this validated release and its handoff, then start no further feature passes until requested. The overnight improvement automation is PAUSED; leave scheduled collection and the original Best Buy collector running. The product goal remains unfinished. TODAY_REVIEW_2026-09-13.md records shipped work, service setup and ordered remaining goals.
