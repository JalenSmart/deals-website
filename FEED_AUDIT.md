# Catalog delivery audit — 13 September 2026

The competitive comparison in COMPETITIVE_AUDIT.md identified navigation, freshness and sharing gaps. This pass preserves those improvements while replacing the browser's repeated full-catalog download with bounded server-filtered pages.

## Delivered behavior

- Initial feed: up to 24 results, 24 featured picks, and global category, retailer, source and source-ZIP summaries. All filters and sorting apply before paging.
- Automatic visible-tab refresh every three seconds; unchanged responses use ETags. A changed source revision rebuilds the shared prepared catalog; a ten-second status bucket also refreshes source health. These intervals describe our feed delivery, not retailer discovery latency.
- Load more continues the same immutable, query-bound snapshot. Refreshing several loaded pages constructs a complete replacement before swapping; partial failures retain the last complete matching result set.
- Prepared public catalogs are persisted for 120 seconds and survive server-process changes. Raw search terms and account preferences are not stored in those snapshots.
- Individual database TTLs, known offer endings and coupon expiry boundaries remain enforced. Expired snapshot cursors receive RESET_REQUIRED rather than applying an old offset to a new order.
- Shared offer details use an independent exact-ID lookup, including items outside the visible pages. Image restrictions and outbound affiliate routing remain enforced.
- Store directory and nearby-retailer counts use global summaries. Source ZIP counts are location evidence supplied by the source, not a claim of confirmed local stock.

## Verification

280 automated tests passed; strict TypeScript and production build passed. New tests cover 10,000-row query parity, full traversal under revision changes, stale response races, bounded resets, coupon transitions, malformed cursors, compressed-size/decompression limits and a reproduced concurrent rebuild race.

Real local data measurements (UTF-8 JSON body bytes, before HTTP compression):

| UTC time | Current catalog rows | Full catalog | Initial page | Reduction |
|---|---:|---:|---:|---:|
| 05:18:23 | 967 | 936,738 bytes | 38,580 bytes | 95.88% |
| 05:25:43 | 1,707 | 1,549,608 bytes | 39,067 bytes | 97.48% |

Twenty HTTP assertions checked paging, global counts, filtering, invalid parameters, query/cursor mismatch, off-page detail lookup and ETag revalidation. A separate restart check at 05:31:42 UTC resumed the same persisted snapshot in a new server process: 24 continuation rows, no overlap with the first page.

Browser checks: desktop search and 24-to-48 paging; real 390px and 360px iframe viewports with no horizontal overflow; aligned 44px phone header controls; full mobile detail loading; two equal-width 44px share controls and successful copy-link feedback. The narrow preview caught and fixed an initial scroll jump caused by restoring an anchor before someone had scrolled into the results. Independent agents reviewed the feed engine, request coordinator, compression codec, database and cache concurrency. Mobile screenshots were inspected by the primary agent; subagents did not have access to the active browser surface.

## Database checks and limits

D1 remains active. The CLI-created Supabase migration 20260913051101_feed_storage_expiry.sql has not been applied remotely. Independent PGlite validation passed 49 schema/permission/expiry checks and 23 keyset checks over 10,001 rows with concurrent insert, deletion, expiry and price-update cases. The new keyset RPC avoids the duplicated page boundary observed with offset pagination; RPCs remain service-role-only and security-invoker.

The codec passed nine additional local workerd checks. Encoded snapshots are limited to 1.8 MB and decoded JSON to 24 MB; oversized catalogs fail explicitly instead of silently dropping offers. Further growth requires partitioned preparation or direct indexed search. This release reduces delivery payloads; it does not establish any percentage of all retail deals found, independently verified local stock, or competitor discovery speed.

## Production verification and follow-up

Version 10 deployed successfully at 05:34:15 UTC. At 05:34:56 UTC the production API returned 8,020 current offers: the legacy response was 7,255,652 UTF-8 bytes and the initial paged response was 37,209 bytes, a 99.49% reduction before HTTP compression. Continuation returned 24 rows from the same snapshot with no duplicate first-page IDs; off-page exact lookup returned the matching Amazon item. Best Buy reported 103 current offers and last success at 05:34:06 UTC. Public product-image fields remained empty as configured.

The live browser confirmed global counts and exact shared details, and caught a manual load-more click overlapping automatic refresh. The follow-up queues one click after the active refresh and uses the resulting snapshot cursor, cancels that intent on filter changes, and keeps the button available during background refresh. Two regression tests cover the overlap and query-change cases. A single browser click then loaded 48 distinct cards locally.

## Remaining work

The September 13 competitive follow-up also removes visitor-triggered collection from both public catalog routes. Scheduled and authenticated scanning remain independent. Highest-price and ending-soon sorting now operate on the complete prepared catalog before pagination.

At 07:03 UTC, a parallel production check reproduced a temporary 503 when another instance held the same catalog-build lease. The follow-up shares one local in-flight promise per revision/status bucket and waits at most 1.2 seconds for a remote owner's exact shared pointer. Failed builds clean up; expired/wrong-revision pointers are rejected; cursor reads remain independent. Fifteen regression checks cover these races, including stalled pointer reads and bounded revision churn. The existing three-second Retry-After remains the fallback when no valid snapshot becomes available within that wait. No retailer scan is triggered by the waiter.

The Walmart cart planner and coupon shelf are now live (CART_AUDIT.md). Full-catalog/cart-import access, account preference ranking, additional verified source adapters and alert delivery remain separately tracked in GOAL.md. Coverage and discovery-speed claims require separate source-level measurements; the body-size figures establish delivery efficiency only.
