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

278 automated tests passed; strict TypeScript and production build passed. New tests cover 10,000-row query parity, full traversal under revision changes, stale response races, bounded resets, coupon transitions, malformed cursors, compressed-size/decompression limits and a reproduced concurrent rebuild race.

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

## Remaining work

Walmart cart/coupon integration, account preference ranking, additional verified source adapters and alert delivery remain separately tracked in GOAL.md. Production body-size measurement and live API checks follow deployment; local figures above must not be presented as production measurements.
