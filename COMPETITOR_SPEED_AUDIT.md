# V20 competitor speed and source evidence

Prepared September 13, 2026. Read-only audit of the current checkout and already saved public responses. No retailer inventory requests, browser actions, production/remote database reads, credentials, deployment or Site edits. Root is independently conducting the current browser traversal.

## Finding

There is still no measured basis to say either site discovers retailer changes faster. Hidden Clearances exposes publication-oriented timestamps and selected posts. Price Deals exposes recorded source observations and scanner status. Neither a minute-refresh claim nor our 30-second configured interval establishes full-retailer coverage or retailer-change-to-publication latency.

The immediate useful improvement is measurement of successful revisit age by target/product, source reliability and identity-matched coverage. Root's current existing-catalog ASIN/SKU/URL search will help investigate exact misses; it must remain distinct from fetching new retailer inventory on demand.

## What their publicly delivered data establishes

The archived detail HTML includes ordinary Next.js page-data chunks, parsed offline as JSON without executing scripts. No guessed API or hidden endpoint was used. The relevant main object contains `id`, `slug`, `retailer`, `category`, `isActive`, `createdAt`, `updatedAt`, `expiresAt`, `deletedAt`, `lastConfirmedWorkingAt`, prices, promotion fields and editorial tags.

| Public field/evidence | Supported interpretation | Unsupported inference |
|---|---|---|
| `createdAt` | Timestamp stored on that published deal record; useful to order observed posts | Retailer price-change time, collector first detection, source completeness |
| `updatedAt` | Record mutation timestamp | Price was rechecked; stock verified; every update is a new deal |
| `lastConfirmedWorkingAt` | A separately named confirmation field exists | Confirmation cadence when null; a known seller/store verification method without further evidence |
| `expiresAt`, JSON-LD `priceValidUntil`, `isActive` | The site's declared publication/offer state at that response | Guaranteed retailer availability through that date |
| HTTP `Date`, response receipt time, page render timing | Timing of the sampled response and transport | Time the retailer was scanned or inventory changed |
| Card “ago” labels | Displayed age at a particular observation | Exact timestamps without field mapping; end-to-end discovery latency |
| `retailer`, tags and category | Their record taxonomy | Every tag is a merchandise category or every badge is a merchant |

Two exact archived examples:

| Detail | Created | Updated | Confirmation | Expiry |
|---|---|---|---|---|
| ASUS B0F732KMQQ / public record `87f74607-13b6-4b93-9d05-daca010ac1c0` | 2026-09-12 23:59:16.531458Z | 23:59:16.868085Z | null | 2026-10-12 23:59:16.544435Z |
| Logitech B07PFB72NL / public record `9aa0a2ea-cac6-49e2-a50a-0dc9737cd93a` | 2026-09-13 03:48:56.416861Z | 03:50:12.470228Z | null | 2026-09-20 03:48:56.424374Z |

Both `category` fields are null. The different create/update times demonstrate why update time cannot simply be renamed found time. Near-seven-day/thirty-day expiries could be publication defaults; these examples do not establish their cause or retailer validity. ASUS JSON-LD declares InStock, but the actual detail says Like New and the confirmation timestamp is null. Structured metadata is an assertion by the site, not an independent stock test. [ASUS detail](https://www.hiddenclearances.com/amazon/deals/amazon-com-asus-rog-xg32ucwmg-32-inch-4k-240hz-glossy-oled-g-sync-gaming-monitor-5bffa1a1), [Logitech detail](https://www.hiddenclearances.com/deals/rare-sale-on-logitech-full-racing-kit-cd9fde7c).

The archived in-store initial payload contains 24 distinct records. Its fields include `sku`, `upc`, `productUrl`, `retailer`, `storeLocation`, `locked`, `createdAt`, `expiresAt`, prices and tags. These 24 have empty category strings; their creation timestamps span September 10 00:47:23Z through September 12 03:09:43Z. The two newest sample rows have SKU values and null `storeLocation`. Thus a public post can expose product identity while withholding or lacking exact local-store evidence. These are 24 initial records, not the complete in-store catalog.

## Current public counts versus claims

Root's **2026-09-13 10:01:14.907Z** browser traversal loaded **209/209** in-store posts through eight Load More actions, deduplicating URLs across hidden desktop/mobile markup: **139 Home Depot, 37 Lowe's, 24 Walmart, 9 Costco**. The first three posts showed one day of age; the final Costco KitchenAid card showed 43 days. This matches the four-chain counts from the 06:33 traversal. Equal counts at two points do not establish that no scans occurred, that the exact set was unchanged, or that stock stayed unchanged. [Public in-store feed](https://www.hiddenclearances.com/deals/in-store).

The archived 04:43 homepage showed claims of 1,408 tracked deals, 133 retailers, 9,000+ daily store scans and minute refreshes. Treat these as dated self-reported counters/marketing claims until the corresponding public records and definitions are enumerated. The archived online page rendered 24 initial posts; that is not a total online-catalog count. Core navigation showed eight chains, while prior detail review found additional named merchants. A static directory, merchant badge, product observation and physical store are different counting units. [Homepage](https://www.hiddenclearances.com/), [Online feed](https://www.hiddenclearances.com/deals/online).

The archived guide describes frequent additions, and the archived disclaimer allows cached/estimated inventory and prices that do not reflect a particular store in real time. Those statements constrain any interpretation of “live.” A current read from the web-tool surface returned HTTP403 for the disclaimer; no retries or bypasses were attempted. This is a retrieval limitation of this audit surface, not evidence their browser site is unavailable. [Guide](https://www.hiddenclearances.com/guide), [Disclaimer](https://www.hiddenclearances.com/disclaimer).

## Price Deals: latest saved production evidence

`data/v19-concurrent-production-proof.json`, captured **09:52:28.945Z**, contains **8,621** retained current observations and **213** coupon discoveries. Source states are **12 live, 4 error, 6 needs-key**. These are dated production observations; this subtask did not perform a new hosted request.

| Source | Current rows then | State / latest successful observation |
|---|---:|---|
| Amazon public departments | 3,222 | live; 09:52:07Z; 30 products on that turn, 75 filters queued |
| Woot | 4,554 | live; 09:52:09Z; newest 60 plus catalog slice 2761–2820 of 9,318 |
| Best Buy public clearance | 220 | live; 09:52:18Z; page 42, two priced listings on that turn |
| Walmart | 46 | error 412; last success 09:08:06Z; last attempt 09:48:20Z |
| Home Depot | 4 | live; featured Daily Deals only; local stock unverified |
| Costco | 38 | live; warehouse/online advertisements; local stock unverified |
| Newegg / Sam's Club / REI | 0 each | errors 403 / 412 / 520 |
| Lowe's / Target / Carter's | 0 each | feed connection required |

Amazon plus Woot contribute **7,776/8,621 = 90.2%**. The larger total is therefore mainly a larger online advertisement set, not evidence that all of Hidden Clearances' selected local or Like New opportunities are covered. Count retained failed-source rows separately from currently healthy collection. Coupon discoveries are not verified checkout discounts.

Five simultaneous feed/coupon reads in that proof returned 200 in **2.504–3.255 seconds**; two detail reads took 0.869–0.907 seconds. This is a small hosted request sample, not p95, retailer discovery time, competitor comparison or a continuing SLA.

## Current scheduling and its practical meaning

| Actual code path | Policy/behavior | Meaning for revisit latency |
|---|---|---|
| `worker/scheduled-scanner.json`, `.mjs` | Minute cron; separate fast/heavy lanes; 55-second polling window, 70-second hard deadline; up to 12 fast or 4 heavy calls; honors returned `nextCheck` | A scheduler wake or successful scan endpoint call can include no due retailer work. It is not a full scan every minute |
| `lib/scanner.ts` | Per-source 90-second lease, due check before/after claim; heavy jobs oldest-due first with 20-second loop budget; next interval begins after processing/writes | Add queueing, request/parse/write time and backoff to nominal intervals; avoid concurrent duplicate collection |
| Amazon public | One selected page per nominal 30-second turn; 1/5 turns general head, 2/5 depth when available, remaining category heads;2-hour retention | With 75 queued targets and continuous depth availability, general-head spacing is nominally 150 sec and 74 category heads need about 92.5 min. These are illustrative arithmetic, not measured results; queued filters are not proof each filter succeeded |
| Woot | Nominal 30 sec; newest 60 every turn plus one independent older 60-row page;2-hour retention | At 9,318 declared source offers, 155 older pages imply about 77.5 min nominal deep rotation, plus actual work/waits. Offset movement, exclusions and failures prevent treating this as exhaustive inventory coverage |
| Best Buy public | Nominal 60 sec; page-one revisits and advancing public-page cursor;3-hour retention; external collector uses server claims | A page 42 success does not refresh pages1–41. Public price/condition/region evidence remains partial; use per-page/product age |
| Walmart | Nominal 30 sec; rotates public clearance/savings/ExtraSavings pages;1-hour retention | The last observed 412 and 40+ minutes since success dominate freshness, irrespective of configured 30 sec |
| Home Depot / IKEA / Costco | 120 sec featured page / 60 sec across 3 public scopes / 1800 sec advertised offers | Source scope and rotation remain as relevant as the floor |

Amazon target errors can cool individual routes for 10–60 minutes, while source errors/backoff can pause the whole source. General scanner backoff honors Retry-After and its exponential formula; it is not a guarantee of a uniform 30-minute maximum or minimum for every failure. Browser catalog/detail reads do not start new retailer scanning.

The main feed's default visible polling is 3 sec, detail polling 15 sec, and saved checks 30 sec only while their panel is open. These are passive reads of stored observations. Feed snapshots retain stable paging; revision/status buckets and bounded same-revision contention fallback also affect display time. Neither fast UI polling nor successful transport freshness renews retailer observation time.

The optional keyed Best Buy path is different from the currently named public source: current official policy allows 50,000 calls/day and 5/sec; Products exposes `priceUpdateDate`, and the separate Buying Options documentation describes newly available open-box checks every five minutes. That documented upstream cycle cannot be accelerated by our UI polling. No keyed Best Buy or Keepa access was established by this task. [Operational policy](https://developer.bestbuy.com/legal), [Pricing attributes](https://bestbuyapis.github.io/api-documentation/#pricing), [Buying Options](https://bestbuyapis.github.io/api-documentation/#buying-options-open-box-api).

## Small, measurable next instrumentation

1. **Source/target health:** Record sanitized source ID, target key, scheduled due time, claim/start/end/commit times, HTTP outcome class, parse completeness, raw priced rows, accepted unique offer identities, withdrawals and next due time. Aggregate queue lateness and successful same-target revisit gaps p50/p95. Keep failures/cooldowns and no-op scheduler calls separate; never log keys, raw bodies or customer locations.
2. **Freshness:** Report median/p95/max `now-lastChecked` across retained rows per source, plus the share over 15 min/1 h and rows retained under an error state. A successful page must not make every stored listing look newly checked. `firstSeen` is our first persisted observation; `priceChangedAt` can reflect receipt/reactivation and is not a retailer event timestamp.
3. **Change latency:** Where the provider supplies an explicitly documented change time, measure source-observed minus provider-change, commit minus source-observed, and first visible feed response minus commit separately. Include timestamp provenance, clocks and sample size; unknown upstream time stays unknown. Current history provides actual observed/recorded pairs, but it is change-only and unsuitable by itself to measure all revisit intervals.
4. **Coverage panel:** Use a bounded, stratified set of publicly posted competitor items, preserving ASIN/SKU, variant, condition, seller, promotion, shipping and source area. Report exact comparable matches, partial identity matches, missing items and incomparable bundles. Recheck against our existing catalog without dispatching new retailer requests. Use a denominator of the reviewed panel—not all deals on the internet—and publish per-retailer/condition/category results.
5. **Publication cadence research:** At an agreed modest interval, capture authorized public listing IDs and their declared timestamps; record the interval between last absent and first present observations. That brackets public appearance time. Deduplicate IDs/URLs, log pagination completeness, and separate edits/removals. Avoid inferring absent means deleted when pagination or filters changed. No recurring collection was started here.

Acceptance for the next measurement pass: at least 24 hours of our successful/error target events with sample counts; per-source p50/p95 lateness/revisit age; exact definitions of discovery versus display; a manually reviewed comparable-offer denominator; no global coverage or superiority claim based on headline counts. Until this exists, describe configured cadence and observed source health, not “faster than Hidden Clearances.”

## Local evidence

- `COMPETITIVE_AUDIT.md` and `data/v19-concurrent-production-proof.json` in the Site checkout.
- `C:/Users/Jonat/AppData/Local/Temp/pd-hidden-asus.html`, `pd-hidden-racing.html`, `pd-hidden-in-store.html`: archived public HTTP page bodies.
- `pd-hidden-asus-public-deals.json`, `pd-hidden-racing-public-deals.json`, `pd-hidden-in-store-public-deals.json` in the same Temp directory: offline JSON extraction of public records, preferring the most complete representation per ID.
- Archived `pd-hidden-home.json`, `pd-hidden-deals-online.json`, `pd-hidden-guide.json`, `pd-hidden-disclaimer.json`: observed page text/HTTP dates, not a new live crawl.
- Root's 10:01:14.907Z complete in-store browser traversal supplied in the task messages.

The local collector log lacks an explicit observed/publication timestamp on every record; its `nextCheck` values are scheduling deadlines. It was not used to manufacture actual posting-latency percentiles.
