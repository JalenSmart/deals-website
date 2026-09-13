# Observed listing prices

The detail panel displays real source observations collected after this feature is enabled. It does not infer old prices from MSRP, the store's reference price, discovery time or an advertised discount. The latest check and each retained price change have separate source-observation and database-recording timestamps.

Amounts are USD integer cents. Each listing retains at most 120 price events and eight identity segments; observations older than 30 days are excluded. The latest successful same-price check is also shown. “Lowest shown” means the minimum in these displayed records, not a guaranteed 30-day or lifetime low. The plot contains individual observations without an interpolated line. The expandable table has exact values, local-time labels and keyboard scrolling.

## Identity and source time

The versioned identity includes source, retailer, listing ID/URL, currency, condition, membership, price context, supplied item/seller/variant/offer IDs and source location. A changed identity starts another segment. Missing seller or variant evidence remains unknown and is explained in the panel. Stored URL changes can conservatively split otherwise identical listings.

Walmart, Sam's Club and REI now retain bounded supplied seller, variant and offer identifiers. Same-response identity conflicts remain rejected. None of these fields imply independently confirmed local stock or change coupon eligibility.

Database triggers cover both scheduled scanner writes and atomic external collector completions. Older observations and conflicting same-time prices cannot replace newer saved observations. Same-time nonfinancial metadata updates remain possible. Withdrawal only expires the listing; it never creates a zero-price record. Failed or stale collector transactions do not leave history behind. Retained series watermarks also prevent replay after an expired live row is deleted, while those watermarks remain retained.

## Read consistency and failure handling

`readDeal` captures one listing. The history read requires the captured identity, source time and cents to match both the current stored listing and series watermark. A concurrent change yields a pending history state. The point query is capped at the captured source time. The API rechecks offer expiry after reading history.

History failures preserve a readable active offer with an explicit unavailable state. A failed detail refresh retains its last successful data and displays a warning. Switching listings aborts prior work and clears mismatched history. ETags include the history response.

Visitor reads query saved data; they do not contact retailer sites or start scanning. Scheduled cleanup deletes bounded batches of old events and inactive watermarks. D1 is the active backend. The companion Supabase migration is locally verified and has not been applied remotely. Its tables use RLS and service-role access; functions use SECURITY INVOKER. SHA-256 index keys plus exact raw identity comparisons avoid PostgreSQL's long B-tree key limit.

## Validation

- 34 tests execute the actual D1 migration, identity helper, storage queries and scanner/collector SQL in SQLite.
- One Miniflare/workerd test verifies the actual D1 migration, mixed stale/fresh batches, rollback and bounded writes.
- Model, response and server-render tests check cents, retention, no backfill, watermark matching, expiry during reads and history-aware validators.
- Independent hook audit verifies old-response rejection, retained-data errors, 304, 404 and unmount cleanup.
- Local CUA checks cover the real detail UI at 360 × 800, 390 × 844 and 1440 × 900. Light and dark themes fit their viewports. The record table has no horizontal overflow.

The local synthetic 80-row D1 test reported 14 ms for new observations, 12 ms for newer unchanged prices and 4 ms for equal-time metadata updates. These are local test measurements, not production latency or coverage claims. Synthetic fixtures exist only in local tests/preview storage.

Implementation references: [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/), [SQLite triggers](https://www.sqlite.org/lang_createtrigger.html), [Supabase triggers](https://supabase.com/docs/guides/database/postgres/triggers).
