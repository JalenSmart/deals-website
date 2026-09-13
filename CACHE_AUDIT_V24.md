# V24 — preserve shared cache work through request cancellation

## Production trigger

V23 published successfully at 11:43:20 UTC. Its first concurrent verification returned 200 for the default feed and coupons, but 503 for both ZIP queries. A second sample also returned the specific **feed is updating** error. Worker logs measured approximately 2.7 seconds of wall time and 15–20 ms CPU for these failures; they also showed separate browser requests canceled around 600 ms. The original unsuccessful proof is retained in `data/v23-production-proof.json`, with subsequent evidence in `data/v23-zip-followup.json` and a header-free log summary.

The fixed retry sequence could finish in 2.16 seconds, and the 2.5-second deadline also included snapshot reading and decoding. A working leader taking roughly three seconds can therefore succeed after waiting peers already fail. A separate lifecycle weakness existed: shared feed/coupon promises were not registered with the Worker request context, so interruption of their initiating request could stop work needed by other visitors. The logs support investigating that mechanism; they do not alone prove which canceled request held a particular build lease.

## Changes

The feed wait now allows up to five seconds with wider backoff and the same eight pointer-read slots. Existing 20-second ownership fences, bounded flight count, snapshot/cursor identity, response-time coupon/offer expiry, and same-revision fallback remain unchanged. More time waiting for shared data does not trigger additional retailer scans.

Both feed and coupon cache flights register their complete promise with Cloudflare's importable `waitUntil`. That promise includes shared memo publication and flight cleanup. Active callers still receive actual failures; the separately registered completion handler settles without an unhandled background rejection. The ordinary owner finally-block still releases its own lease. This is bounded request-lifetime work, not a new queue, polling daemon or retry loop. Cloudflare supports this API specifically for work continuing beyond the request lifecycle. [Importable waitUntil](https://developers.cloudflare.com/changelog/post/2025-08-08-add-waituntil-cloudflare-workers/), [Worker execution context](https://developers.cloudflare.com/workers/runtime-apis/context/).

No cache format, schema, source interval, retailer permissions, coupon calculation, location filter or site audience changes are included.

## Verification

Six new actual-engine tests cover three- and 4.2-second publication, distinct ZIP peers sharing one preparation, bounded reads, foreign-owner expiry recovery, late callbacks, expired listings/coupons and cursor rejection. Ten additional tests exercise both real cache modules with gated storage: one shared registration, actual client errors, safe background settlement, release completion and capacity recovery after four failures. VM tests establish application promise behavior, not a real production client-disconnect guarantee.

All **1,140 tests pass**, with no failures or skips. The generated Worker builds, passes TypeScript and returns 200 for two local ZIP requests and the coupon API using the actual runtime import. Local fixtures from V23 were already removed; these return valid empty catalogs. No physical-mobile rerun is needed for this server-only change; V23's measured 320px frame and desktop checks remain the UI evidence.

Final full-suite and production outcomes are recorded in `data/test-v24-final-pass.log`, `data/v24-worker-runtime-proof.json`, `data/v24-production-proof.json` and `data/v24-release-status.json` after those steps finish. An initial full run exposed a timing assumption in the new test helper: 100 event-loop turns could finish before actual compression under concurrent load. It now awaits the observed stage with a bounded wall-clock deadline. A five-second waiter can still return a temporary error if its owner cannot finish or has already been abandoned; this patch does not guarantee universal availability. Browser queries retain retry handling and explicit unavailable states.

The broader competitor/coverage goal remains active, with reviewed branch-specific deal evidence, missing source connections and activated account alerts still outstanding.
