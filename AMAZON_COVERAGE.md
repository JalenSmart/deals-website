# Amazon coverage and restock latency

Verified September 12–13, 2026. Product findings are observations, not guaranteed checkout availability.

## What changed

Amazon public discovery now reads both featured cards and published product-grid JSON. Research found 264 distinct sale ASINs across eight saved responses and explicit coupon totals for 20 products; a ninth request verified the department route. Live local ingestion grew from 30 to 90 active Amazon offers during initial integration. Counts continue changing as pages are visited and offers expire.

Discovery preserves 35 advertised bubble/filter IDs, 30 department choices, and linked promotion views (72 distinct URLs after exact URL deduplication). Each category response must confirm the requested initialBubbleId or selected department. The scanner uses returned nextIndex and last raw ASIN, checks requested offsets, and detects repeated pages. One Amazon request is performed per source run. General-feed heads, category heads and deeper pages alternate so the scanner can find new offers while exploring older ones.

The public cadence is an internal 30-second minimum between completed source runs, plus queue/network time. It is not an Amazon-approved allowance or a guaranteed safe ceiling. All jobs share the same persistent source lease and nextCheck. HTTP 429/403, Retry-After and verification pages pause the shared source. Broken category formats or 404s cool down individually so other categories can continue. No proxy or location rotation multiplies the budget.

Observed public prices expire after two hours at most (earlier when Amazon supplies an end time). Unvisited products are never refreshed merely because another page was fetched. Only explicit invalidation or elapsed source expiry withdraws an observed product immediately; missing comparison metadata is uncertain. The scanner does not guarantee exhaustive Amazon coverage or a fixed complete-catalog refresh time.

Explicit Amazon coupon totals become separate conditional offers: base price unchanged, clipping/account/variant conditions displayed, no assumed stacking. List/reference prices are labeled as retailer references, not independently verified historical prices.

The app now offers 31 categories, including trading cards, shoes, health, books, office, arts, music, garden, travel and Other. All existing active rows are reclassified on read, and unknown merchandise remains visible.

## Parallel execution

The authenticated scan endpoint supports fast, heavy and all execution lanes. Fast API requests and heavy HTML jobs can proceed independently, retaining the same per-source leases, retries and quota keys. The scheduled Cloudflare Worker starts both lanes concurrently: at most 12 fast plus 4 heavy service calls per cron invocation. These are calls to our scan service, not permission to multiply retailer requests. Default full-scan callers remain compatible.

Multiple workers help when they cover distinct retailers, SKUs or fulfillment regions. Duplicating the same request from different regions does not guarantee fresher data and can increase upstream pressure. Regional stock observations must include store/ZIP, seller, variant and fulfillment method.

## Pokémon/restock findings and next implementation

Fast restock monitoring should keep permanent watched SKUs and stock observations separately from discount cards. A full-price item returning to stock is useful even without a sale. Detect explicit out-of-stock to in-stock transitions; unknown/error responses must not manufacture transitions. Follow source inventory updates, then deduplicate and deliver alerts as soon as practical. Record source time, observation time, event time and delivery time to measure actual lag.

This release separates execution lanes. It does not activate permanent restock watchlists, automatic checkout or external notifications. Existing Best Buy sale-card refresh remains approximately five minutes and requires its API key. Account/alert delivery activation remains pending the accepted service setup.

Best Buy documents online availability, batched product queries and near-real-time local store queries, with 50,000 requests/day and 5/second per API key. For example, one online batch/10seconds consumes8,640/day before other work. Its generic inStoreAvailability is not branch-specific stock.
- [Best Buy inventory documentation](https://bestbuyapis.github.io/api-documentation/#in-store-availability)
- [Best Buy rate limits](https://developer.bestbuy.com/legal#rate-limit)

Pokémon Center does not provide restock schedules through support. Public evidence does not establish how any particular reseller gets early access.
- [Pokémon Center restock guidance](https://support.pokemoncenter.com/hc/en-us/articles/23363169957012-How-often-does-Pok%C3%A9mon-Center-restock-items)

Target's customer notifications may exclude high-demand products and do not report store inventory. Walmart Marketplace inventory webhooks cover the authenticated seller's inventory, not an arbitrary retail product catalog.
- [Target notifications](https://www.target.com/help/article/000063023)
- [Walmart inventory scope](https://developer.walmart.com/us-marketplace/docs/inventory-api-overview)
- [Walmart notifications](https://developer.walmart.com/us-marketplace/docs/notifications-overview)

## Larger Amazon data connections

Keepa Deal Requests cost five tokens for up to150 rows, support category partitions and page up to10,000 ASINs per query. Observations may be up to12hours old; this is useful discovery/history, not guaranteed immediate restocks. Read token/refill fields on every response; don't assume missing budget data permits more calls. The existing adapter is unactivated without a key. Future work should interleave category/type front pages, add category partitions near the10k ceiling, and preserve token envelopes on errors.
- [Keepa deals](https://keepa.com/api-docs/deals.html)
- [Keepa request/token fields](https://keepa.com/api-docs/request-basics.html)
- [Keepa plans and tokens](https://keepa.com/api-docs/plans-tokens.html)

Amazon's current official integration is Creators API. Its documented initial allowance is up to1request/second and8,640/day; both limits apply. SearchItems caps at10pages of10items; GetItems batches up to10ASINs. It is not an exhaustive catalog stream. Access requires the Associates onboarding requirements.
- [Creators API quotas](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/concepts/api-rates)
- [SearchItems](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/api-reference/operations/search-items)
- [GetItems](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/api-reference/operations/get-items)
- [Onboarding](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/onboarding/register-for-creators-api)

Polling frequency is only one part of latency. Source caches and delivery networks add time; no credible evidence supports a promise of always beating other shoppers.

## Amazon Like New offer coverage

The September 13 archive audit examined nine Amazon responses: 300 product-grid rows and 293 distinct ASINs. Neither ASUS `B0F732KMQQ` nor Logitech `B07PFB72NL` appeared in the raw responses. Hidden Clearances described those deals as Like New; its advertised prices were not independently confirmed on Amazon. The archived grids contain some offerListingIds but no seller or condition fields. Opaque buyingOptionStereotype values cannot establish Like New. Archived navigation exposes Amazon Resale links, but those response formats remain unverified.

A separate, unconnected Keepa Product API prototype preserves exact ASIN, seller, offerId, condition/subcondition, source time and separate shipping. Keepa condition 2 is Used–Like New; its stable offerId is not an Amazon checkout identifier. Only indexed live offers with fresh source observations qualify; missing offers and upstream errors do not create sold-out events. The API's capped offer selection cannot guarantee every listing. [Offer schema](https://keepa.com/api-docs/offer-object.html), [Product schema](https://keepa.com/api-docs/product-object.html)

The proposed two-ASIN watch requires a paid API entitlement and private key. Requesting 20 offers per ASIN with forced refresh conservatively reserves 26 tokens; actual consumption varies. Existing Deal Request summaries do not provide equivalent exact-offer identity. No current Keepa connection, live condition-specific prices or redistribution license was verified. [Product requests](https://keepa.com/api-docs/product.html), [Plans](https://keepa.com/api-docs/plans-tokens.html)

Creators OffersV2 only exposes featured Buy Box listings and omits listing IDs and shipping charges. It therefore cannot promise all secondary Like New inventory. Access and content reuse remain subject to onboarding and the applicable license; this release activates neither connector. [OffersV2](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/api-reference/resources/offersV2), [Onboarding](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/onboarding/register-for-creators-api), [IP License](https://affiliate-program.amazon.com/help/operating/policies/#Associates%20Program%20IP%20License)

The external pure prototype passes 50 synthetic regression tests and strict TypeScript checking. Its verified live offer fixture remains empty.
