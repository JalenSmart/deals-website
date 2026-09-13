# V22 — discovery continuity and listing freshness

September 13, 2026. This batch follows the public competitor comparison in COMPETITIVE_AUDIT_V20.md. It addresses missed discovery pages, uneven source coverage and visibility into retained prices. It does not establish complete store coverage or retailer-to-site detection latency.

## Amazon: preserve distinct unpriced pages

The pagination loop detector previously compared only identities with usable prices. Two different pages without usable prices produced the same empty fingerprint, clearing the depth cursor prematurely. It now compares bounded raw ASIN sets from supported USD/amazon.com grids before filtering prices and titles. Those identities guide traversal only; they do not become published deals without valid listing evidence.

A synthetic four-request regression previously visited offsets **0, 30, 0, 30**, missing a priced third page. The fixed implementation visits **0, 30, 0, 60** and records that price with the same four requests. Repeated raw identity sets still stop a continuation, ordering and duplicates are ignored, and the raw-v1 prefix avoids confusing old saved fingerprints. Eight archived widgets retain identical existing price, coupon, withdrawal-observation and cursor outputs. Thirteen portable regression tests run against the actual modules; the before/after experiment is retained in data/v22-amazon-cursor-proof.json. This controlled example is not a measured percentage increase in live Amazon coverage.

## CheapShark: bounded rotating discovery

The previous source read only its first 60 deals and refreshed its store registry every ten minutes. The collector now makes one deals request per successful ten-minute run, rotating **head, recent price observations, depth page 1; head, recent, depth page 2; head, recent, depth page 3**. Store metadata is cached for 24 hours, with a single preceding refresh when required. The shared source lease, failure backoff, Retry-After handling and descriptive User-Agent remain in force.

This targets 30-minute revisits for head/recent pages and 90-minute revisits per depth page. Two-hour retention gives the depth cycle a nominal 30-minute margin; delays or failures can still expire observations. Changing page membership means the retained count need not equal four pages. Every batch uses snapshot:false, so omission from one page never withdraws the whole source. Confirmed, consistent regular-price observations withdraw exact canonical deal IDs and bounded legacy encoding aliases. Unknown prices, contradictory rows and inactive stores cannot renew a sale. Unobserved ended sales rely on expiry; a recent page can miss changes.

The publisher describes prices as generally updated about hourly, with variation. Its public API supports 60-row, zero-indexed pages, Recent sorting, USD prices and Unix-second dates. It requires CheapShark redirect links and documents 429/Retry-After, without a universal numeric quota. It discourages excessive automated catalog caching; this small rotating set does not seek to copy the complete API catalog. [Official API documentation](https://www.postman.com/cheapshark/cheapshark-s-public-workspace/documentation/7h22uhl/cheapshark-api).

Two research requests at 10:55 UTC returned 35 registry entries, 14 explicitly active stores and one 60-row page. The sampled Recent query with desc=1 was oldest-first, so the implementation uses the documented default direction. Default Recent ordering and actual regular-price withdrawals were not established by that sample; inspect subsequent scheduled observations before claiming live evidence. Tests cover the expected transport and withdrawal behavior with fixtures. Customer redirects were not automatically requested.

The helper validates decimal money, source IDs, active flags, dates, page shapes and cursor size. Canonical redirect tokens are encoded exactly once. Sixteen tests include a twelve-run request/TTL sequence, source-error propagation without immediate retries, empty pages, alias withdrawals and the production normalizer/outbound checks. Image permissions are unchanged.

## Show the age of actual listings

Scanner status now has expandable **Listing freshness** details: checked within 15 minutes, median age, the age covering 95% of usable checks, oldest observation, observations over an hour old and unknown/future timestamps. Counts cover the entire surviving source catalog, independent of the visible filter/page. They are recalculated at response time; an expired row leaves both count and statistics. A fresh source request does not refresh the ages of unrelated retained listings.

Seven regression tests cover exact boundaries, percentiles, filters, expiry, unknown times, stored snapshot roundtrips and isolation between requests. Native details controls preserve keyboard interaction. Status dots and counts now stay aligned with their source; mobile values remain on one line.

An independent synthetic Node benchmark at 8,000 rows measured a full-results page median of about **2.18 ms**, versus **1.40 ms** with only freshness calculations removed. This is local CPU work, not production response latency. The 100,000-row fixture exceeded the unchanged 24 MB raw cache limit; the logical input guard is not supported production capacity. Memory snapshots include test runtime and fixtures and cannot establish Worker headroom. Evidence: data/v22-freshness-benchmark.json.

## Coupon browsing as other categories grow

The coupon projection previously rejected the whole catalog at 20,001 rows, even when almost none contained coupons. Raw input now shares the feed's 100,000-row guard. The separate limits of 20,000 resolved coupon-bearing deals and 50,000 output candidates remain. Only deals producing valid current candidates count toward the coupon-bearing cap. Latest-observation/conflict resolution occurs before projection, so a newer couponless observation still withdraws an older coupon rather than resurrecting it. Output is never silently truncated; codec and storage limits remain separate constraints.

Fifteen added growth regressions cover unrelated large catalogs, qualifying output boundaries, updated couponless rows and invalid/expired candidates. Existing cache error tests now exercise the new raw-input boundary.

## Validation and remaining priorities

All **1,077 tests pass without skips**, TypeScript checking passes and the production build succeeds. Test VM harnesses load the new actual freshness module rather than mocking away the behavior. Actual browser checks at **320px dark** and **1440px light** show no horizontal document overflow or browser errors. Three synthetic local observations yield one recently checked listing, a middle-age median and one observation over an hour old. Summary controls measure 55px and 44px tall respectively; mobile ages remain single-line and desktop values share a baseline. Synthetic fixtures are removed after inspection. Terminal private deployment verification is recorded separately in data/v22-*.

The broader goal remains active. Priority gaps from the competitor audit are branch/SKU clearance evidence, missing connected retailer feeds, supported condition/seller discovery, structured campaigns/bundles/rewards, and activated accounts/alerts once required services are available. Public post ages cannot reveal Hidden Clearances' internal scan intervals; no detection-speed superiority or near-total coverage is claimed. The Walmart planner remains a saved/manual catalog tool, not access to every Walmart product or a shopper's retailer cart.
