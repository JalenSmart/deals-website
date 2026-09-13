> Current comparison and remaining priorities: [September 13 / V20 audit](COMPETITIVE_AUDIT_V20.md). The observations below are historical; many of their proposed UI features have since shipped.

# Hidden Clearances comparison and implementation audit

## Current findings and delivery status

**Implementation follow-up, September 13, 09:23 UTC:** V18 adds browser-local saved listings and optional price targets, exact-identity comparisons and passive checks while the list is open. It retains unavailable finds and the original observed price. Account sync, background target notifications and store/SKU inventory remain unconnected. V17 added shopping-list import and exact coupon identity validation; V16 added observed listing price history. The dated competitor observations below remain separate from these later improvements.

Current official local-inventory documentation reinforces that map locations alone are insufficient: Lowe's partner Product Catalog describes store-specific price/stock/aisle/bay fields, while Best Buy's keyed in-store availability route documents SKU/store availability without establishing local prices or quantities. Neither required feed is connected. [Lowe's Product Catalog](https://developer.lowes.com/portal/business-components/Product%20Catalog/), [Best Buy in-store availability](https://bestbuyapis.github.io/api-documentation/#in-store-availability).

Actual competitor ingestion and notification latency remains undisclosed and unmeasured. Our cache contention and retry changes improve our own request behavior; they do not prove faster retailer discovery or expanded coverage. Exact local stock/price evidence and usable approved product feeds remain higher priorities than additional directory-only store names.

**V19 follow-up:** Added readable How it works, Privacy & data and Affiliate disclosure pages, linked from both browsing and cart planning. They distinguish found/checked times, reference prices versus recorded history, mapped stores versus product stock, conditional coupons and browser-local saved lists. The remaining public-launch identity/contact and data-control facts are recorded in PUBLIC_LAUNCH_FACTS.md; these pages are not represented as a legal certification. Feed wait improvements and the insulated-drinkware correction address our own measured/reproduced gaps, without claiming a competitor-speed benchmark.

**Updated September 13, 2026, 06:42 UTC.** This update supersedes the implementation gaps and counts in the historical comparison below. The complete public in-store listing was traversed using its Load More control; homepage navigation, online filters and freshness explanations were rechecked in the browser. Four additional public detail pages were independently reviewed. Account-only stock, notification delivery, private administration and retailer-to-publication latency remain untested.

The strongest competitive gap is **product-specific local clearance**, followed by condition-specific Amazon discovery and reliable alerts. Price Deals has a larger automated listing catalog, but that does not prove greater deal coverage or better prices. At 06:33:15 UTC our API returned **8,316 current observations**, of which Amazon (2,992) and Woot (4,561) account for **90.8%**. Best Buy had 183 current observations and a successful check at 06:33:05 UTC. Walmart, Newegg, Sam's Club and REI had zero current observations with source errors. The shared coupon endpoint returned **194 discoveries** at 06:41 UTC; these are not 194 verified checkout discounts.

### All public in-store listings

At approximately 06:33 UTC, all **209 of 209** posts on the [in-store feed](https://www.hiddenclearances.com/deals/in-store) loaded. Unique deal links were counted once across duplicate desktop/mobile markup.

| Chain | Public in-store posts | What we currently provide | Remaining gap |
|---|---:|---|---|
| Home Depot | 139 | Four current featured daily-deal advertisements | Product/store markdowns, aisle/bay and independently confirmed stock |
| Lowe's | 37 | Directory entry; connection needed | A working product/price source and local observations |
| Walmart | 24 | Cart planner and prepared discovery adapter; zero current offers in this snapshot | Restore successful observations, then add store/SKU coverage |
| Costco | 9 | 38 current warehouse/online advertisements | Branch-specific clearance and inventory confirmation |

All four chains were already in our directory. Their [homepage navigation](https://www.hiddenclearances.com/) exposes eight core chains: these four plus Amazon, Target, Best Buy and Woot, also already listed by us. **Target and Lowe's remain substantive connection gaps.** Their claimed 133 retailers are not accompanied by an independently verified complete roster. Store names, public posts, connected sources, product observations and physical locations must not be counted interchangeably.

### Additional merchants and offer mechanics

| Merchant | Concrete competitor evidence | Price Deals action |
|---|---|---|
| eBay | [Adidas slides](https://www.hiddenclearances.com/deals/adidas-men-adilette-lumia-slides-ad0552f6), with seller-specific instructions and related marketplace posts | Added a directory entry; product feed pending. Preserve exact seller, condition, variant and shipping when connecting |
| Mattress Firm | [Sealy mattress](https://www.hiddenclearances.com/deals/sealy-slumber-firm-0bab51a3) and related mattress posts | Added a directory entry; product feed pending |
| Disney Store | [Sale campaign](https://www.hiddenclearances.com/deals/disney-store-sitewide-80-off-sale-27d1c858) includes EXTRA25 with a Copy control; badge says App | Added the actual merchant to the directory. Model campaign eligibility and shipping threshold; do not treat the sample campaign price as every item's price |
| LG | [Microwave bundle](https://www.hiddenclearances.com/deals/500-lg-microwave-for-16-3a0a7c6b) requires another qualifying appliance and conditional promotions; badge says Howl | Added the actual merchant to the directory. A future bundle model must expose required basket spend separately from the claimed incremental microwave cost |

The four additions bring the static directory from 20 to **24 named retailers**. They are clearly shown as feed connection pending; they are not new working scanners. The directory can also include merchants supplied by gaming aggregators. App, Howl and Shopback are not established as merchandise sellers in these examples. The Disney observation also confirms that coupon copying exists on their site; our useful distinction is eligibility-aware calculation, not exclusive code copying.

### Feature and experience comparison now

| Area | Their public experience | Our current position |
|---|---|---|
| Discovery | Separate online/in-store feeds, editorial tags and click-based trending description | 31 product categories, price/discount/condition filters and value ranking. Channel, bundle and campaign classification are still needed |
| Local usefulness | Community clearance posts; exact stock and aisle claims behind login | Nearby mapped stores and source-area qualifiers; no equivalent verified product/store inventory |
| Detail and sharing | Product pages, related deals, share controls and some copied coupon codes | Durable deal links, Share/Copy, condition/eligibility details, unavailable states and per-item check times already live |
| Feed delivery | Initially 24 posts with Load More | Server filtering, stable pagination and bounded responses already live. The earlier whole-catalog-download issue is resolved; see FEED_AUDIT.md |
| Sorting | Both price directions and ending-soon controls | Highest price and Ending soon added in this pass. Unknown expiry sorts last; expired/malformed-expiry offers remain excluded |
| Coupons/cart | Individual codes and narrative bundle/reward instructions | Shared coupon shelf and browser-local Walmart planning cart already live. Manual items, saved baskets and conditional totals work; full catalog/cart import and checkout verification remain unconnected |
| Personalization | Advertised saved favorites and local alerts | Account preference schema/UI exists; personalized feed ranking is not active in production |
| Alerts | Personal notifications advertised; public Discord form | Email/SMS/Discord preference preview only, by the accepted base-setup scope. Sending, verified destinations and unsubscribe remain to be connected |
| Visual presentation | Strong orange calls to action, brief editorial titles, store/category badges and related offers | Dark/light themes, mobile controls and continuous hover-pausing highlights. Keep our browsing focus; improve merchant/condition/required-spend clarity rather than adding more promotional clutter |
| Deal quality | Team/community verification claims; no measured public accuracy or detection SLA | Current ranking emphasizes discount, savings and recency. Reference-price history, shipping and required spend need stronger evidence before quality or lowest-price claims |
| Trust/help | Guides and dedicated privacy, terms, disclosure and disclaimer pages | Inline source/affiliate/availability explanations exist; dedicated accurate guidance and policy pages remain useful additions |

The previous feed release measured a reduction from 7,255,652 to 37,209 UTF-8 JSON body bytes for an initial page (**99.49%, before HTTP compression**) at 05:34 UTC. This is delivery efficiency, not a speed comparison with Hidden Clearances. Current cart validation is recorded in CART_AUDIT.md.

### Speed: what can actually be established

Their homepage advertises minute updates, while the in-store FAQ describes community verification and a post-found time. At 06:31 UTC the newest visible in-store cards were about one day old; the online page at 06:34 UTC began with a roughly 23-minute-old post. Those ages do **not** reveal scanner latency or how recently stock was checked. The full in-store count remained 209 during this traversal; no exact scan interval can be inferred from that.

Our configured source intervals are scheduling floors, not full-store rescan times. Amazon cycles one selected target at a nominal 30-second interval; Best Buy public collection uses 60 seconds. Cooldowns, deep-page rotation, source processing and upstream update intervals affect the actual result. Record upstream change time where supplied, observation time, database commit, feed visibility and eventual notification delivery separately. Report p50/p95 only for stages with measured timestamps; no evidence currently supports either site's 99.9% deal coverage or guaranteed faster discovery.

### Prioritized implementation queue

1. **Restore reliable existing sources.** This pass found that complete Walmart pages can include an empty diagnostic envelope that our parser incorrectly rejected. The correction preserves rejection of real errors and partial pages. Archived fixtures establish the bug; only a fresh successful production check can establish restoration. Preserve shared source budgets and cooldowns.
2. **Build local product/store evidence and reviewed reporting.** Store/SKU/condition/price/observed-time records, found/not-found feedback, expiry and review are prerequisites for useful regional clearance alerts. A mapped chain location alone must never become a stock claim.
3. **Close targeted coverage gaps.** Amazon Like New offers remain a demonstrated gap; retain the two exact ASIN cases below. Prioritize Target/Lowe's connections and investigate eBay, then direct-merchant/campaign sources using actual payloads.
4. **Make best-deal ranking explainable.** Separate merchant, seller and product brand; distinguish item, bundle, campaign, preorder and future reward. Add reference-price history and full required spend before lowest-price or value-confidence claims.
5. **Finish account preferences and eventual delivery.** Apply learned preferences with controlled exploration; connect verified subscriptions, quiet hours, unsubscribe and deduplicated delivery after services are ready. Existing pure prototypes are not live capabilities.
6. **Improve useful guidance and mobile clarity.** Publish accurate coverage/coupon/help information; keep condition, eligibility and check times readable at narrow widths. Maintain the image-permission setting and avoid copying competitor verification claims.

### Production follow-up and concurrent feed requests

Version 13 published at 06:55 UTC. A fresh hosted Walmart check succeeded at **06:58:19 UTC**, establishing that the parser correction works in production. At 07:03:36 UTC, the shared catalog contained **55 Walmart offers**, but its latest request at 07:02:06 received HTTP 412. The source is retaining those unexpired offers and backing off; this is a successful recovery followed by an upstream capacity/access response, not a continuously healthy source. No alternate collection location was activated.

That production check returned **8,324 current observations**, **199 coupon discoveries** and **231 Best Buy offers**. The two exact Amazon Like New cases below still returned 404. Highest-price and ending-soon results were correctly ordered, but one of the simultaneous feed reads received a temporary 503 while another request built the shared catalog.

The follow-up coalesces same-revision catalog builds within a server instance and waits up to 1.2 seconds for another instance's published snapshot. It never starts a duplicate collection job, returns another revision's data or releases another request's lease. Search/filter bindings remain private to each request; expired cursors still reset. Fifteen additional regression checks cover concurrency, stalled storage reads, failure recovery, expiry, revision churn and cursor isolation. Production latency improvement remains a post-deployment measurement, not a speed guarantee. Late pointer/snapshot results cannot initiate another read or decoding step after that deadline; any outstanding pause timer is cleared and settled.

**Validation for this implementation pass:** 464 tests and strict TypeScript pass. New coverage includes complete versus genuinely partial Walmart diagnostics, conservative exact-ID withdrawals, contradictory seller/price/stock duplicates, both sort orders, passive public reads, and visitor-independent authenticated/scheduled scanning. Independent sort checks traversed 10,000 rows across 209 pages for each new order, with coupons enabled and disabled. Browser checks covered populated desktop sorting, a pending Disney Store directory entry, and 360px dark/light layouts. Before publishing, production logs showed a successful `/api/scan` response at 06:46:39 UTC. Production restoration of Walmart remains a separate post-publication check.

Public catalog reads now return the shared saved catalog without initiating retailer collection. The former fallback could enqueue collection after a cold/stale cache build when the scanner heartbeat was old; it was not a retailer request for every visitor. Authenticated scheduled scanning remains independent. If scheduling is unavailable, empty/stale source states remain visible rather than falling back to visitor-triggered requests.

The live browser also exposed three category errors: a TURBRO air conditioner under Beauty and outdoor chair pads/a swimming pool under Tools. Narrow product-phrase rules correct them to Appliances and Garden without brand-wide overrides. Eight regression groups preserve hair care, mouse pads, billiards, AC manuals/games/software and existing category precedence. Existing stored observations are reclassified when read; retained feed cursors keep their original snapshot until normal refresh.


## Cart usability and evidence follow-up — September 13, 08:49 UTC

V16 added actual observed listing price history and fixed shared mobile dialog centering. Production history was verified at 08:28 UTC for Amazon and Best Buy; it starts from observations after deployment and is not a backfilled lifetime history. The earlier gaps for pagination, direct links, both price directions and ending-soon sorting are also resolved.

This pass adds browser-local Walmart shopping-list import: CSV, TSV or pipe rows, exact unit prices, optional product URL/item ID, unknown prices, preview and atomic append. Invalid rows, mismatched IDs, oversized text and capacity changes cannot partially add a list. This is manual shopping-list import, not a Walmart-account/cart connection or full-catalog feed.

An independent audit found and fixed known variant/listing-offer mismatches producing conditional coupon amounts. Complete source identity now survives coupon projection, cart persistence and calculation. Known contradictions are ineligible; a required but unknown identity has no computed amount. A newer selected coupon amount or identity also survives page changes; a complete accepted response removes absent selections without inferring withdrawal from partial pages.

The public competitor roster and 209-post distribution above remain dated 06:33 UTC observations. No new exhaustive count or private latency measurement was made. Their core eight chains were already listed; eBay, Disney Store, Mattress Firm and LG were added earlier as connection-pending directory entries. Carter’s single 08:33 UTC public clearance request returned a verification challenge and no products. Its official affiliate page links CJ; actual program approval, feed availability and refresh schedule remain unconfirmed. [Carter’s affiliate program](https://www.carters.com/affiliateprogram).

The highest-value remaining competitor gaps are reviewed store/SKU clearance reports, exact condition-level discovery, functioning feeds for missing chains, working saved-item targets and eventual verified alerts, and explicit bundle/upfront-spend economics. Product-specific local evidence remains the largest difference. Our broader online observation count is not a measure of superiority or comprehensive coverage. Saved finds with exact identity and passive freshness checks is a useful next bounded feature; cross-device personalization and alert sending still depend on connected account services.

## Historical comparison and supporting research

**Audit date:** September 13, 2026. Public website observations approximately 04:36–04:49 UTC; production Price Deals snapshot 04:42:35 UTC and exact-item comparison approximately 04:49 UTC. The competitor comparison used read-only public observations. No accounts, subscriptions, messages, purchases, or retailer inventory requests were made for this audit. Root implemented separate UI improvements while this report was prepared; they are recorded below.

## Findings that change the plan

Price Deals already has broad automated advertisement collection, source timestamps, category filters, and conditional coupon calculations. Hidden Clearances adds a different layer: selected editorial offers, community-reported local markdowns, a store-oriented discovery flow, advertised saved-item alerts, and condition-specific opportunities. Adding more general clearance pages alone will not reproduce those capabilities.

Six priorities follow from the evidence:

1. **Make existing coverage reliable and visible.** Production returned 7,507 retained, unexpired observations, but Newegg, Sam’s Club, and REI were failing with zero retained rows. Walmart had 49 retained rows while its source was failing. Those source failures are immediate practical gaps, independent of retailer count. Product-image delivery was intentionally disabled by the source-permission setting; category artwork is the intended presentation until reuse is established for a particular source, not a defect to fix by enabling all images.
2. **Close known missed-offer cases.** The supplied ASUS and a recent Logitech deal are Amazon Like New offers. Neither exact ASIN appeared in the cached production catalog. Broader Amazon category scanning does not establish coverage of Amazon Resale offers.
3. **Build product-specific local observations.** Our nearby search identifies mapped businesses; it cannot establish that a product is available at those branches. A store/SKU observation model is the prerequisite for useful local clearance and restock alerts.
4. **Finish alerts and saved-item monitoring.** Our current alert form validates preferences only. Native-app descriptions and public Hidden Clearances pages advertise actual notifications. Neither their delivery reliability nor their latency was tested.
5. **Add useful discovery features without copying unsupported claims.** Offer-type filters, highest-price and ending-soon sorting, manual sightings, and a reporting workflow have clearer value than claims about scanning every store or guaranteed discounts. Root has now implemented share/deal URLs and several expiry/freshness improvements, as noted next.
6. **Page and query the public catalog on the server before further growth.** Our visible browser checks every three seconds and currently receives the whole active catalog when its revision changes, approximately 7,507 observations in the initial snapshot. Hidden Clearances exposes an initial 24 in-store posts and a Load More control. Add bounded server queries and stable pagination while keeping public responses separately cached from private saved items and personalized preferences. Root’s later 04:55:22 UTC measurement found 7,753 offers and a **6,639,626-byte uncompressed UTF-8 JSON body**. This is not a measurement of compressed network transfer, latency or Core Web Vitals.

### Concurrent V9 improvements reported by root

After the initial code inspection, root reported **176 passing tests** and successful mobile direct-link checks for: `/?deal=ID` links with Share/Copy; an unavailable-offer panel without a purchase action; client-side hiding of known-expired offers even if refresh fails; card check ages; a price-refresh-pending state for saved references; separate last-attempt/last-success source information; an Updated label where a price change is not established; source-location facts; unknown default availability; and current-offer wording. Root also reported expired-offer consistency across the current modal and counts. Publication was pending root’s final QA at that report. This audit did not independently rerun those tests or verify the later deployment.

Treat these items as implemented changes awaiting the reported release, not outstanding development requests. Local product-store inventory, missing-source connections, Amazon Like New discovery, submissions, and actual alert delivery remain separate gaps. Product photography is optional and should be enabled only for sources whose reuse has been established; the current category-art presentation is intentional. The comparison tables retain initial-inspection context where useful.

At **04:55:22 UTC**, root independently measured **7,753 offers**, a **6,639,626-byte uncompressed UTF-8 JSON response body**, and **30 retained Best Buy offers with live status**, checked at 04:55:17.579 UTC. The earlier 04:42:35 snapshot remains below to preserve the comparison’s chronology. This later reading strengthens the pagination priority; it does not establish transferred/compressed bytes, loading latency or a performance benchmark.

## Evidence boundaries

- **Observed public website:** rendered HTML, public controls, listing counts, descriptions, links, and post ages. Ordinary HTTP returned 200 for inspected pages even though the web retrieval tool initially returned 403. Canonical store redirects were followed only after observing their Location headers.
- **Observed by root in the browser:** in-store detail behavior with sample ZIP 10001, desktop/mobile layouts, expanded FAQs, and the Discord form. Root did not sign in or submit that form.
- **Advertised only:** native-app functionality, broad scanning claims, premium service descriptions, exact gated stock information, and marketplace fulfillment. A published feature description is not proof of successful operation.
- **Our implementation:** current Site files, plus the production snapshot supplied by root. Configured adapters are not necessarily healthy feeds. Retained rows are not a verified count of purchasable items.
- **Unmeasured:** retailer-to-detector latency, inventory accuracy, account-only behavior, notifications arriving, source verification procedures, and any resale profit.

HTTP Date headers differed across cached pages. They are recorded in the local evidence snapshots and are **not** used as ingestion timestamps. Post age means the age of a displayed post, not the age of its latest retailer verification.

## Actual public retailer coverage

The public navigation names Home Depot, Lowe’s, Costco, Walmart, Amazon, and Target. Separate observed canonical pages establish Best Buy and Woot listings too. The homepage advertises 133 retailers, 1,408 tracked deals, and more than 9,000 store locations scanned daily; no public roster or inventory evidence was obtained for all 133. Those totals remain publisher claims. [Homepage](https://www.hiddenclearances.com/)

| Hidden Clearances page | Displayed total | Observed scope and post ages | Price Deals comparison |
|---|---:|---|---|
| [Amazon](https://www.hiddenclearances.com/amazon) | 485 | Initial 24 listings, approximately 49 minutes–1 day old; includes selected Like New offers | 2,311 retained observations; public deal-grid discovery, not comprehensive offer-condition coverage |
| [Home Depot](https://www.hiddenclearances.com/home-depot) | 139 | In-store posts; initial 24 approximately 1–3 days old | 4 daily-deal advertisements; no equivalent branch/SKU clearance feed |
| [Lowe’s](https://www.hiddenclearances.com/lowes) | 38 | In-store posts; initial 24 approximately 2–17 days old | Listed directory entry, no connected feed |
| [Costco](https://www.hiddenclearances.com/costco) | 9 | In-store posts; all nine approximately 2–43 days old | 38 warehouse/online advertisements; local stock unverified |
| [Walmart](https://www.hiddenclearances.com/walmart) | 197 | Mixed online and in-store page; explicitly 24 of 24 in-store posts; online initial item about 4 hours old, oldest in-store item 29 days | 49 retained clearance/savings observations while source was failing; source-region context, not shopper-local stock |
| [Target](https://www.hiddenclearances.com/target) | 11 | All eleven visible; approximately 4–101 days old; includes preorders without a discount | Listed directory entry, no connected feed |
| [Best Buy](https://www.hiddenclearances.com/best-buy) | 10 | All ten visible; approximately 1–26 days old; clearance, bundles, gift cards, and preorders | Public collector newly live with 4 priced advertisements; API mode available when configured |
| [Woot](https://www.hiddenclearances.com/woot) | 173 | Initial 24 approximately 3 hours–1 day old | 4,563 retained source observations; much broader product feed, different selection criteria |

These counts cannot be converted into coverage percentages. An editorial deal can represent a collection, a bundle, a conditional reward, or a preorder; our feed generally stores individual source observations. A larger count does not prove better detection or more current offers.

The in-store page initially showed 210 posts and 24 loaded cards. Root later saw 209 over roughly seven minutes. That establishes a count change, not a seven-minute detection interval. [In-store feed](https://www.hiddenclearances.com/deals/in-store)

Additional public posts use labels such as Shopback and Mattressfirm; others expose intermediary labels such as App, Howl, or Join while headlines mention Disney or Robinhood. These are visible offer labels, not evidence of distinct retailer inventory integrations. [Trending feed](https://www.hiddenclearances.com/deals/trending)

### Our verified production snapshot

Root observed the following at 04:42:35 UTC. Sum: **7,507 retained, unexpired rows**. A healthy source status means its last operation succeeded; it does not guarantee checkout availability.

| Source | Rows | Status at snapshot |
|---|---:|---|
| Woot | 4,563 | Live |
| Amazon | 2,311 | Live |
| Nike | 201 | Live |
| Old Navy | 189 | Live |
| CheapShark | 60 | Live; multi-store gaming aggregator |
| Walmart | 49 | Error; previously retained rows |
| Costco | 38 | Live |
| Ulta Beauty | 32 | Live |
| IKEA | 26 | Live |
| GamerPower | 20 | Live; giveaway aggregator |
| Steam | 10 | Live |
| Home Depot | 4 | Live |
| Best Buy | 4 | Live; first successful public collector observation approximately 04:42:20 UTC |
| Newegg, Sam’s Club, REI | 0 each | Error |
| Lowe’s, Target, Micro Center, B&H Photo, Adorama, Carter’s | 0 each | Connection needed |

The static directory has 20 named retailers; runtime deal data can add more names from aggregators. The provider registry contains 22 sources, including aggregators. Neither number is an all-retailer coverage claim. Nearby brands such as Sephora, Foot Locker, grocery chains, and restaurants are map-search entries, not connected price feeds. [Store registry](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/lib/stores.ts>), [providers](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/lib/providers.ts>), [additional providers](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/lib/retailers.ts>)

## Feature comparison

### Discovery, detail pages, and presentation

| Capability | Hidden Clearances evidence | Our current implementation | Practical action |
|---|---|---|---|
| Home and trending | Home uses promotional highlights and a separate trending section; trending says it reflects shopper clicks. Ranking formula is undisclosed. [Home](https://www.hiddenclearances.com/), [trending](https://www.hiddenclearances.com/deals/trending) | Best-deal ranking, savings highlights, retailer/category filters; no measured popularity model | Keep value ranking distinct from popularity; do not label a synthetic score as community activity |
| Online vs in-store | Separate public feeds and badges. [Online](https://www.hiddenclearances.com/deals/online), [in-store](https://www.hiddenclearances.com/deals/in-store) | One main feed with source-location, membership, and advertisement qualifiers | Add explicit offer-channel filters backed by observation scope, including unknown |
| Sorting | Online offers newest, trending, discount, both price directions, ending soon. [Amazon](https://www.hiddenclearances.com/amazon) | Best, newest change, discount, lowest price, dollar savings | Add highest price and ending soon; require a valid source expiry before using the latter |
| Categories and tags | Category control and public editorial tag pages; samples include Personal Deals, Pokemon, and Freebies. [Online](https://www.hiddenclearances.com/deals/online) | 31 product categories plus All; title/retailer search, condition, price, discount filters | Separate product categories from editorial tags and promotional offer types |
| Detail/share | Product URLs, Share control, related products, breadcrumbs, and outbound action on sampled pages. [ASUS](https://www.hiddenclearances.com/amazon/deals/amazon-com-asus-rog-xg32ucwmg-32-inch-4k-240hz-glossy-oled-g-sync-gaming-monitor-5bffa1a1) | Modal detail; category/query URLs; root is adding durable share/deal URLs during this audit | Preserve deep links after expiry with an unavailable state, not a wrong replacement product |
| Product identity and offer condition | Like New selection instructions materially change the sampled price. [Logitech](https://www.hiddenclearances.com/amazon/deals/rare-sale-on-logitech-full-racing-kit-cd9fde7c) | Typed condition field; public Amazon observations generally unknown; Keepa mode distinguishes selected used offer types | Identify SKU/ASIN + variant + seller + condition before comparing prices |
| Coupon guidance | No coupon code entry/copy or arithmetic breakdown observed on either sampled Amazon detail page | Conditional coupon breakdown, code copying, requirements, estimated item price, tax/shipping exclusion | Preserve this advantage; never assume coupons, membership prices, or cashback are unconditional |
| Community feedback | A generic Shopback detail has a sign-in-gated deal-quality response control; absent on sampled Amazon detail HTML. [Example](https://www.hiddenclearances.com/deals/shein-55-free-to-spend-391c616f) | No votes, comments, sighting reports, or moderation queue found | Start with structured found/not-found/price-changed reports; distinguish reports from verified stock |
| Price history | No verified public chart or underlying price-history series found in sampled pages | First seen, last checked, price-change time and reference label; no historical price chart | Persist observations before offering historical-low claims; this is an opportunity, not demonstrated web parity |
| Expiration | Online FAQ describes keeping expired posts for reference. [Target](https://www.hiddenclearances.com/target) | Source expiry/TTL and withdrawals remove active rows; retained database history is limited | Keep share pages useful after expiry and explain why an offer disappeared |
| Images | Public Hidden Clearances cards show product media | Source photography is intentionally disabled until source reuse is established; category artwork is the chosen current presentation. Original-source image upgrades/fallbacks remain available in code | Keep category artwork by default. Enable and verify product photography only for an individually permitted source; do not treat the intentional image gate as a defect |
| Mobile | Root observed a fitted narrow layout, compact image-left cards and truncated long titles; large ZIP/signup hero consumes early screen space | Root verified 44px controls, 16px inputs, single-column cards, light/dark modes in earlier UI audit | Prioritize readable product identity and actionable price above repeated signup marketing |

Our implementation evidence: [main explorer](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/app/deal-explorer.tsx>), [deal schema](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/lib/catalog.ts>), [coupon detail](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/app/coupon-breakdown.tsx>), [image delivery gate](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/lib/scanner.ts:66>).

### Location, inventory, accounts, and alerts

| Capability | What was actually established | Our gap / implementation implication |
|---|---|---|
| ZIP and nearby branches | On the Home Depot detail, root entered sample ZIP 10001 and saw seven branches; first entries were 6175 New York (0.5 mi), 6140 New York (2.1 mi), 6845 Jersey City (2.6 mi). Stock remained hidden behind sign-in. These distances and listings were displayed, not independently validated. [Detail](https://www.hiddenclearances.com/home-depot/deals/40v-hp-brushless-ezclean-600-psi-0-7-gpm-cold-water-electric-b60320ac) | We support ZIP/city lookup, optional approximate GPS, distance, map links, mapped hours, and retailer matching. Our map results explicitly return localPrice null and stock unverified. Add retailer branch identifiers and product observations before joining stock to those maps |
| Aisle, bay, quantity | Advertised on public store/detail pages; no authenticated inventory results tested. [Walmart](https://www.hiddenclearances.com/walmart) | No aisle/bay/quantity schema or product-store lookup exists. Display unknown, low stock, or reported quantity according to evidence rather than manufacturing a precise count |
| In-store contributions | Guide describes shopper reports with store, aisle, and price, checked before publication and archived when stale. [Guide](https://www.hiddenclearances.com/guide) | Add a submission/review workflow and an observed-at timestamp; a nearby business lookup cannot provide community clearance findings |
| Penny candidates | Guide advertises a likelihood score, not a guaranteed one-cent price. [Guide](https://www.hiddenclearances.com/guide) | No candidate model. Only add evidence-based candidates after local observations exist; do not derive certainty from price-ending folklore |
| Login | Browser gate offered Google/Discord; unauthenticated login HTML was a client shell. Privacy policy also describes Apple sign-in and guest iOS use. [Login](https://www.hiddenclearances.com/login), [privacy](https://www.hiddenclearances.com/privacy) | Our account flow is email-code based with profile/favorite retailers. Authentication availability depends on configured services; an implemented form alone is not a working account service |
| Discord groups | Public form asks for server name and webhook URL; root did not submit it. No public store/category/price filters or opt-out controls were visible in that form. [Webhook setup](https://www.hiddenclearances.com/webhook-setup) | Our email/SMS/Discord controls are explicitly preview-only and store no subscription. Actual delivery, subscription state, destination verification, unsubscribe, and deduplicated events remain unfinished |
| Personal alerts | Online FAQ advertises retailer/category alerts after verification. [Woot](https://www.hiddenclearances.com/woot) | Add retailer, product, target price, condition, and store/radius criteria as well as current category/discount/price fields; activation must follow working delivery infrastructure |
| Native-only advertised capabilities | Developer’s iPhone listing advertises shelf-tag camera lookup, last-confirmed stock details, saved-item price-drop alerts, and overnight quiet behavior. These were not tested in the app or established on the public website. [App Store](https://apps.apple.com/us/app/hidden-clearances/id6799002491) | Barcode/SKU lookup, camera-assisted tag capture, timezone quiet hours, saved products, and alert preferences are useful later additions; they are not prerequisites for copying the current public web feed |

Our location and alert evidence: [location model](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/lib/location.js>), [nearby UI](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/app/nearby-stores.tsx>), [alert UI](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/app/alert-setup.tsx>), [preview endpoint](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/app/api/alerts/preview/route.ts>), [account UI](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/app/account-setup.tsx>).

## Two reproducible missed offers

| Item | Public Hidden Clearances evidence | Exact identifier and our result |
|---|---|---|
| ASUS ROG XG32UCWMG monitor | $580 against a displayed $900 reference; 36%; approximately four-hour-old post; description requires Like New. No retailer price check was made. [Offer](https://www.hiddenclearances.com/amazon/deals/amazon-com-asus-rog-xg32ucwmg-32-inch-4k-240hz-glossy-oled-g-sync-gaming-monitor-5bffa1a1) | Main embedded dealLink contains ASIN **B0F732KMQQ**, seller parameter **A2L77EE7U53NWQ**. Root found zero matching catalog IDs/URLs at approximately 04:49 UTC |
| Logitech racing kit | $169 against displayed $350; 52%; about 52 minutes old when read; selection instructions specify Resale–Like New. [Offer](https://www.hiddenclearances.com/amazon/deals/rare-sale-on-logitech-full-racing-kit-cd9fde7c) | Main embedded dealLink contains ASIN **B07PFB72NL**. Root found zero matching catalog IDs/URLs at approximately 04:49 UTC |

The ASINs were extracted from each page’s main deal object, matching its title and description, rather than from similar-product links. No affiliate redirect was followed. These are two concrete misses, not an estimated percentage of Amazon coverage.

The supplied ASUS offer is about **condition-specific inventory**, not a coupon. Our public Amazon collector discovers published deal-grid pages and their coupons; it does not prove access to every used offer on every ASIN. Keepa mode has Warehouse/Like New offer types in existing code, but requires its configured connection. Preserve this distinction in the plan. [Amazon adapter](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/lib/amazon-public.ts>), [Keepa mapping](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/lib/providers.ts>)

A separate Shopback post describes paying about $55 and later qualifying for cashback plus a first-purchase bonus, yet its card shows $0 and 100% off. That is a conditional reward opportunity, not an immediately free cart. Our future schema should keep upfront payment, coupon-adjusted price, cashback, and signup bonuses separate. [Reward example](https://www.hiddenclearances.com/deals/shein-55-free-to-spend-391c616f)

## Refresh claims and measurable speed

| Evidence | Meaning | What it does not establish |
|---|---|---|
| Homepage says minute refresh, AI discovery, and 9,000+ stores daily. [Home](https://www.hiddenclearances.com/) | Published marketing claims | A per-SKU scan interval, national inventory completeness, or detector latency |
| Online FAQ says continuous scanning and publication within minutes after verification. [Online feed](https://www.hiddenclearances.com/deals/online) | Claimed workflow after an undefined verification step | Time between a retailer changing an offer and the system first discovering it |
| In-store FAQ describes post-found time and community verification; Walmart copy mentions weekly changes. [In-store](https://www.hiddenclearances.com/deals/in-store) | Community workflow and retail-markdown description | A documented crawler interval or inventory freshness SLA |
| Disclaimer says stock can be cached or estimated, and penny candidates use pattern detection. [Disclaimer](https://www.hiddenclearances.com/disclaimer) | Explicit limits on the service’s claims | Verified physical stock or a guaranteed penny checkout |
| Our browser polls every three seconds while visible; workers use provider intervals, lanes, leases, and cooldowns | Frontend checks and collection scheduling are implemented | Three-second retailer detection across every SKU or department |

Our Amazon public scheduler rotates discovery targets and deep pages. Its nominal source interval is 30 seconds, but that is **one selected target per eligible cycle**. It is not a full Amazon rescan every 30 seconds. Best Buy public collection has a 60-second minimum, partial page results, and shared ownership with the hosted scanner. Heavy-source work can be deferred; source errors extend intervals. [Amazon scheduler](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/lib/amazon-public.ts>), [scanner](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/lib/scanner.ts>), [public collector](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/lib/public-collector.ts>)

Measure separate times: source-reported change, our observation, database commit, alert queue creation, provider acceptance, and delivery confirmation where available. Report detection latency only when there is a trustworthy upstream timestamp. For restocks, monitor known SKU/store pairs separately from broad discovery, then deduplicate one stock transition across all subscribers. Multiple execution locations should share retailer quotas and per-source leases.

## Ranked feasible additions and official source options

| Priority | Addition / source | Verified route and limitations | Concrete next step |
|---|---|---|---|
| P0 | Restore existing failing sources | Our code and production snapshot establish adapters but not current success for several sources | Diagnose the failed adapter response/parser before adding more stores; validate a real sample and preserve error/cached labels. Keep the current category artwork; product photography is a separate permission-dependent choice |
| P0/P1 | Server-side catalog queries and pagination | Our current public API returns the entire active catalog when the revision changes; root’s later 04:55:22 UTC measurement contains 7,753 observations and 6,639,626 bytes of uncompressed UTF-8 JSON. The reference in-store page initially loads 24 of roughly 210 posts. No compressed transfer or load-time measurement is asserted | Add bounded page sizes, server filters/sorts, stable cursors and inexpensive revision checks. Cache public query results independently; never place authenticated preferences, saved items or private responses in a shared public cache. Preserve direct deal-ID lookup and explicit unavailable states |
| P0 | Manual editorial/ASIN watch lane | Two public reference ASINs are known misses; no general API is needed to accept a human-reported sighting | Add bounded known-item queues and reviewed submissions, with source URL, condition, seller, observed time, and expiry. Require a working retailer source before claiming automatic rechecks |
| P1 | Best Buy local availability + open box | Official Products/Stores APIs document SKU-plus-ZIP/store availability, including low-stock signals. API key required; exact quantity/aisle are not documented by this route. [Documentation](https://bestbuyapis.github.io/api-documentation/#in-store-availability), [key portal](https://developers.bestbuy.com/) | Add product-store observations using the API when credentials are configured; keep public advertisement fallback separately labeled |
| P1 | Target online product feed | Target’s partner terms explicitly describe a vendor datafeed with TCIN, price, description and product information. This is an approved-partner connection, not a free unauthenticated inventory endpoint. Local stock and refresh cadence are not established. [Official terms](https://partners.target.com/termsandconditions) | Obtain feed access, then map TCIN/variant/price/reference/expiry and validate a supplied sample before enabling the directory entry |
| P1 | Costco location verification handoff | Costco documents app/customer-service inventory lookup and warns that inventory/prices can lag by up to 30 minutes. No public automated integration was established. [Official instructions](https://customerservice.costco.com/app/answers/answer_view/a_id/1015066/~/how-do-i-check-warehouse-inventory-and-prices%253F) | Link to official checking instructions and capture independently reported local sightings; keep warehouse advertisement prices separate from local verification |
| P2 | Carter’s partner feed investigation | Official affiliate page offers an application and approved dashboard; current signup links point to CJ, though some page copy still mentions Impact. A Carter’s product datafeed schema/access grant was not verified. [Affiliate program](https://www.carters.com/affiliateprogram) | Request/confirm the actual product-feed facility through the approved program, then implement only against a real sample |
| P2 | eBay electronics/collectibles discovery | Browse exposes item search/detail capabilities. Current Buy requirements describe production approval and no guarantee of access. It is a marketplace source, not chain-store local stock. [Browse](https://developer.ebay.com/develop/api/buy/browse_api), [production requirements](https://developer.ebay.com/api-docs/buy/static/buy-requirements.html) | Confirm production access first; then compare exact condition, seller, shipping and variant instead of headline percentage alone |
| P1 | Lowe’s partner catalog, prices and promotions | Official Product Catalog documents configurable SFTP subscriptions and an authenticated item API. Partner credentials/access are required; current operational availability is unverified and documentation has conflicting coming-soon/GET-versus-POST wording. [Catalog documentation](https://developer.lowes.com/portal/business-components/Product%20Catalog/) | Confirm onboarding and obtain actual feed samples. Join exact product/store identities, preserve promotion eligibility and expiry, and keep the source disconnected until a priced payload is validated |
| P2 | Micro Center / B&H / Adorama | Existing Site connection messages document unavailable public collectors. No new officially documented open inventory feed was verified for these stores in this bounded audit | Keep connection status explicit; use approved partner feeds or reviewed submissions when available. Do not count directory entries as working integrations |

Best Buy’s operational policy lists **50,000 calls/day and five calls/second**. Its Buying Options documentation says it checks newly available open-box products every five minutes; faster local polling cannot remove that upstream delay. The product/store documentation uses near-real-time wording but does not provide a measured SLA. [Rate policy](https://developer.bestbuy.com/legal), [Buying Options](https://bestbuyapis.github.io/api-documentation/#buying-options-open-box-api)

Lowe’s documented SFTP content includes `product_id`, `item_number`, `title` and `pdp_url`; store-price records include `product_id`, `store_id`, `selling_price`, `stock`, `aisle` and `bay`. Promotions include timing and qualifying spend/quantity. Its example item request is `POST https://apis-b2b.lowes.com/lowesx-marketplace-gateway/api/v1/items`, with Bearer authorization, `X-Client-Id`, and up to 100 `omniItemIds`; store-specific pricing needs store context. No credentials, sample subscription or live item call was tested. Confirm the contradictory REST availability/method documentation during onboarding; `map_price` is minimum advertised price, not a proven former selling price. [Product Catalog](https://developer.lowes.com/portal/business-components/Product%20Catalog/)

Lowe’s recommends a daily full-catalog import with product-detail checks when an item is viewed. This is an official partner architecture, not evidence that our connection is ready or a guaranteed scan SLA. [Product Discovery](https://developer.lowes.com/portal/solutions/product-discovery/)

A parallel agent’s single ordinary public request per retailer at about 04:50:30 UTC found Target clearance HTTP 200 with a navigation/layout shell and **no priced product payload**, and Lowe’s savings HTTP 403 with Access Denied. Target is therefore a rendering/data-payload gap in this sample, while Lowe’s is an actual HTTP block. Neither is a successful zero-deal scan. These results do not negate the documented partner routes, and no retries or private endpoints were attempted. Exact evidence and redacted fixtures: [Target/Lowe’s research](<C:/Users/Jonat/AppData/Local/Temp/pd-target-lowes-research/README.md>).

Budget example: ten SKU/region requests once per minute consume **14,400 calls/day**, before discovery and other API calls. Twenty such pairs consume 28,800. Forty consume 57,600 and exceed the stated daily allowance. A shared dispatcher must include discovery, refreshes, all regions, and all collectors in that accounting. A Products multi-SKU query can reduce calls where that API supports batching; do not assume the individual SKU/store route accepts the same batching.

Kroger’s developer pages were reachable only as an empty client-rendered shell in this audit, and targeted official searches did not provide usable documentation. No current endpoint schema or access promise is asserted here. [Developer portal](https://developer.kroger.com/)

## Policies, premium, and marketplace scope

- **Affiliate:** The May 2, 2026 disclosure says Amazon Associates is the only participating affiliate program and describes team/community selection and outbound disclosures. Other pages use generic affiliate language; non-Amazon program participation was not independently established. Our outbound links already leave checkout to retailers, but a dedicated disclosure should reflect actual configured programs rather than copy theirs. [Disclosure](https://www.hiddenclearances.com/affiliate-disclosure)
- **Premium:** Public terms dated June 15, 2026 describe a free tier and Premium at $75 every 30 days, with Whop billing and a members-only Discord community. The public homepage strongly markets free access. No checkout or paid feature was tested, so the terms are evidence of an advertised commercial model, not proof of current checkout pricing. [Terms](https://www.hiddenclearances.com/terms)
- **Marketplace:** August 28, 2026 marketplace terms describe prepaid credits used for fulfillment of food/beverage orders, gift cards, promotional codes, and some account/code delivery. No inventory, checkout, fulfillment, or refund behavior was tested. This is a separate commerce operation, not a required feature of a clearance scanner. [Marketplace terms](https://www.hiddenclearances.com/marketplace-terms)
- **Privacy:** September 2, 2026 policy describes OAuth profile information, ZIP/history, saved items, trip planning data, analytics, and app notification tokens/timezones. It also discusses advertising measurement, opt-out and deletion requests. These are policy disclosures, not a privacy/security implementation audit. Our Site needs its own accurate policy for the accounts, location and eventual notifications it actually operates. [Privacy](https://www.hiddenclearances.com/privacy)
- **Trust wording:** Their disclaimer explicitly permits delayed, regional, cached or estimated information. Our existing source-status and unverified-local labels are useful; retain them rather than replacing them with absolute verification badges. [Disclaimer](https://www.hiddenclearances.com/disclaimer)

No dedicated privacy, terms, guide, or disclosure page was found in the inspected Site app route inventory. Root is actively changing some user-facing features; these observations describe the files at audit time.

## Delivery plan and acceptance checks

**Phase 1 — evidence and navigation:** Restore failing established feeds; add server-side catalog filtering and stable bounded pagination with separate public caching and private personalization; publish a readable coverage/status page; retain root’s new durable product/share URLs and expired states; distinguish online advertisement, locally reported clearance, verified stock, used/open-box, preorder, bundle and cashback. Keep category artwork by default, considering source photography only after reuse is established. Test the two known ASIN misses explicitly without claiming the prices remain available.

**Phase 2 — local observations:** Represent retailer branch, SKU/variant, condition, price, reported quantity or qualitative stock, aisle/bay when provided, observation time, verification method and expiry. Keep map location records separate. Add reviewed community reports, duplicate merging and found/not-found feedback. Use the Best Buy key path as the first documented automated local-stock integration if access is available.

**Phase 3 — working alerts:** Persist verified subscriptions and saved products; support target price, condition, store/radius, quiet hours and unsubscribe. Generate events from observed price/stock transitions with an idempotency key. Record delivery outcomes. Exercise email/SMS/Discord only against explicitly configured test destinations during implementation; this audit did not send anything.

**Phase 4 — broader partnerships:** Connect Target and other approved datafeeds using real sample payloads. Add optional camera/barcode input and trip planning only after local product-store observations are useful. A camera decoder without matching inventory data does not reproduce the advertised lookup experience.

Release checks:

1. Every displayed local quantity has source/store/product identity and a visible confirmation time; unknown remains unknown.
2. A global online price never becomes a nearby-store price merely because the chain has a mapped branch.
3. An expired or failed-source observation is labeled/removed according to policy; refreshing the page does not reset retailer observation time.
4. Duplicate collection or delivery attempts do not create duplicate stock alerts; distant store findings obey the selected radius.
5. Used/open-box examples, conditional coupons, and cashback retain their requirements and upfront payment.
6. Source status, last successful check, retained counts, and imagery match production behavior rather than adapter configuration.
7. Product links remain useful after an offer disappears; no silent substitution with another item.
8. Performance claims are backed by recorded observations and upstream timestamps, with discovery and alert delays reported separately.

## Local evidence inventory

Public HTML/visible-text snapshots are saved under `C:/Users/Jonat/AppData/Local/Temp/` with the `pd-hidden-` prefix: `in-store.html`; JSON snapshots for `home`, `amazon`, `home-depot`, `lowes`, `costco`, `walmart`, `target`, `best-buy`, `woot-canonical`, `deals-online`, `trending`, `asus`, `racing`, `shopback`, `guide`, `webhook-setup`, `login`, `privacy`, `terms`, `marketplace-terms`, `affiliate-disclosure`, and `disclaimer`; raw `asus.html` and `racing.html` preserve the exact main-object ASIN evidence. Redirect snapshots `bestbuy.json` and `woot.json` document the observed canonical redirects. No private/authenticated data was requested.

This report combines those public observations with root’s browser checks and production snapshot. It makes no claim to have inspected every retailer product, authenticated Hidden Clearances feature, native-app function, or internal ingestion system.

## Release validation record

The comparison-driven patch passed the 176-check project suite and TypeScript; the final production build completed successfully. Browser checks covered direct shared links, Copy, closing/URL cleanup, unavailable-offer navigation without a purchase link, individual freshness labels, and mobile layout at 360/390 pixels. The independent implementation audit identified an expired-offer count inconsistency in directory/nearby views; that was corrected before this release build. The release source includes this report and the implementation priorities in GOAL.md. Publishing status is recorded by the Sites deployment, not inferred from the local build.
