# Hidden Clearances compared with Price Deals

September 13, 2026. Public browser inspection at approximately 16:43–16:55 UTC, desktop and 390×844 viewport; independent store, source/freshness and UX reviews. This updates the dated V20/V25/V32 audits. Authenticated, paid, checkout and notification workflows were not exercised. The web retrieval tool returned 403, while ordinary browser navigation worked; no challenge bypass was used.

**The biggest gap is useful local evidence and curated offers, not the number of cards.** Hidden Clearances advertises branch stock/aisles and community verification. Price Deals has a stronger implemented planning/history foundation than its currently connected retailer and account services can support.

## What the current comparison establishes

- Their in-store page displayed **208 posts**, with 24 initially loaded. Four named chains: Home Depot, Lowe’s, Walmart and Costco. The earlier complete 209-post census is historical; this pass did not recount every current identity. [In-store feed](https://www.hiddenclearances.com/deals/in-store)
- Their expanded retailer menu contained **130 labels plus four primary chips**. Its membership matched the earlier capture. Aliases, reward services and redirect labels prevent calling these 134 retailer integrations. Our directory overlaps 15 labels as named merchants, plus ALDI/Foot Locker as nearby-only brands. See the [complete store comparison](COMPETITOR_STORES_V35.md) and [dated membership evidence](audit/hidden-clearances-retailers-v35.json).
- Our saved production snapshot at **16:35:51 UTC** contained **9,074 retained observations: 12 successful sources, four failing sources and six awaiting connection**. The 12 include two gaming aggregators; Amazon and Woot account for 85.8% of rows. This is a different unit from their curated posts and does not prove broader useful coverage. [Snapshot](data/v34-production-proof.json)
- Their public RYOBI detail showed $64.50 against $129, a ZIP unlock, sharing and four related local deals. Branch quantities and aisles were behind the gate. We did not verify those stock claims. [Inspected detail](https://www.hiddenclearances.com/home-depot/deals/40v-hp-brushless-ezclean-600-psi-0-7-gpm-cold-water-electric-b60320ac)

## Features and operational gaps

| Area | Hidden Clearances public evidence | Price Deals and next useful improvement |
| --- | --- | --- |
| Local markdowns | ZIP-based access advertises branch, quantity and aisle; community finds across four chains. | Maps, distances, source ZIP and price context exist. Product × branch price/stock/aisle evidence remains missing; a mapped store is not confirmed inventory. |
| Community | Guide describes submissions, review before publication and archival of stale finds. | No public sighting/moderation workflow. Add dated, reviewed found/not-found evidence, retaining conflicting reports and expiry. |
| Merchant coverage | Recognizable additional stores include Kohl’s, Macy’s, Dick’s, Academy, Samsung, Wayfair, Adidas, Under Armour, Jomashop, Zappos, Coach and Crocs. | These need actual current sources, not copied names. Lowe’s/Target already appear in our directory but have no active feed. Walmart, Sam’s, REI and Newegg were failing in the comparison snapshot. |
| Search and filters | Search, retailer selector, local/online modes, sorting and curated topic tags. | 31 product categories, exact identifiers, URL search, condition, price, discount, source ZIP and price-context filters already work. V35 makes active restrictions visible/removable and the store directory easier to reach. |
| Editorial topics | Pokémon restocks, freebies, major finds, restaurant drops, personal-use offers and virtual rewards are visible topics. | Categories are product departments, not equivalent editorial tags. Add independently classified offer topics when source evidence supports them; do not relabel every collectible a restock. |
| Coupons and campaigns | Earlier inspected posts include codes, required bundles and later-reward instructions. | Current/deferred benefits are separate; eligible coupon arithmetic and terms exist. Broader campaign records need required spend/items, account conditions, pay-now amount and later reward. V35 adds copying for additional codes without subtracting later benefits. |
| Cart planning | No equivalent public cart-import/calculation tool established in reviewed pages. | Manual/imported lists, observed Walmart listings, coupon estimates, fees and extra-item comparison work. V35 keeps source timestamps only for unchanged, current saved previews. This is not a connected Walmart checkout cart or full catalog. |
| Price history | No public historical price chart established in sampled details. | Bounded 30-day observed history already exists with exact-identity segmentation. Gaps between observations remain unknown. |
| Saves and relevance | Publisher advertises saved-price notifications. | Browser-local saves, target prices and favorite-store ranking exist. Cross-device sync and live notifications still need working account/delivery services. |
| Alerts | Public Discord setup exposes server-name/webhook fields and recent-deal examples. No send was tested. | Email/SMS/Discord preference previews exist; accounts were not configured in the saved production checks. Prioritize one verified channel with deduplication, expiry checks, unsubscribe and delivery outcomes. |
| Related browsing | Four related local offers follow the inspected detail. | Add current same-category/store continuation next, excluding expired/current IDs and preserving eligibility. Related products must not be described as equivalent replacements. |
| Mobile and visual design | Desktop uses dense cards; mobile uses two columns and several horizontal rails. An outer scrollbar was visible in the mobile screenshot; its cause was not measured. | Keep our readable cards, wrapping qualifications and theme controls. V35 verifies chip/code controls and cart provenance at narrow widths. Their use of product photography does not establish our reuse rights. |
| Revenue and trust | Public signup gates coexist with premium labels; publisher listings advertise additional services. Exact entitlements were not tested. | Affiliate destinations/disclosures exist; no verified revenue or paid-plan service. Reliable local evidence and functioning alerts should precede a paid entitlement. No legal-immunity claim follows from this comparison. |

Feature evidence: [guide](https://www.hiddenclearances.com/guide), [general feed](https://www.hiddenclearances.com/deals), [Discord setup](https://www.hiddenclearances.com/webhook-setup), [publisher app listing](https://apps.apple.com/us/app/hidden-clearances/id6799002491). Current implementation is described in [V32 gaps](COMPETITIVE_GAPS_V32.md), [V34 integrity](OFFER_INTEGRITY_AUDIT_V34.md), and [V35 changes](CART_PROVENANCE_AUDIT_V35.md). Public forms/marketing are not security audits or proof of successful delivery.

## How they find deals, and how fast

Their guide describes ongoing online monitoring plus community reports and editorial verification. The public feed advertises minute refreshes; local pages describe daily scanning and post archival. These statements concern different stages. The sampled online cards included 23-minute and 47-minute ages alongside much older posts. None supplies the upstream price-change timestamp needed to calculate discovery delay. There is no public evidence here establishing Selenium, a proprietary scanner, a particular API, or a faster end-to-end system. [Guide](https://www.hiddenclearances.com/guide), [feed](https://www.hiddenclearances.com/deals)

Our three-second browser refresh reads shared stored data. It does not recheck every retailer every three seconds. Source schedules, selected-page rotation, retries and backoff are separate. Amazon’s configured 30-second source turn is one selected target, not a full-catalog revisit. Price history and median/p95 retained age already exist; neither measures price-change detection latency.

Next measurement: successful target revisit intervals, queue lateness, accepted unique observations, publication delay and errors, with a named sample window and denominator. Measure notification delivery separately once it operates. Neither site has demonstrated faster discovery or 99.9% coverage in this audit.

## Implementation order

1. **Real local evidence:** one exact item/branch/condition/price observation with dated provenance, expiry and review; no stock inference from nearby maps.
2. **One working alert channel:** configured accounts and verified destinations, canonical criteria, one notification per valid change, explicit failure/unsubscribe handling.
3. **Close meaningful merchant gaps:** restore current failing sources, then Lowe’s local partner data, Jomashop’s CJ feed and Under Armour’s Awin feed where actual access is granted. [Lowe’s catalog](https://developer.lowes.com/portal/business-components/Product%20Catalog/), [Jomashop](https://help.jomashop.com/hc/en-us/articles/11923106976027-Affiliate-Program), [Under Armour US](https://ui.awin.com/merchant-profile/15431)
4. **Campaigns and editorial relevance:** bundles, member/account offers and later rewards modeled accurately; current related-deal continuation and explicit interest controls.
5. **Measure before making speed claims:** attributable target/event timing, then public performance claims backed by production samples.

V35 implements the small browsing and coupon/cart corrections now. It does not pretend the larger feed, account, local-stock or delivery dependencies are completed. The broader active goal continues.
