# Coordinated public collector

The external collector supports Best Buy public clearance and the official coupon pages for Office Depot, JCPenney, and Kohl's. `EXTERNAL_COLLECTOR_SOURCES=bestbuy,officedepot,jcpenney,kohls` assigns these sources to the external collector; a configured Best Buy API key keeps API collection hosted. Match the local `PUBLIC_COLLECTOR_SOURCES` setting to the assigned sources. The local default remains Best Buy only. No proxy/location rotation or duplicate source workers are used.

`/api/public-collector` requires its own `PUBLIC_COLLECTOR_TOKEN`. A claimant acquires `scanner:bestbuy`, honors shared next-check/backoff, and receives a 90-second one-use lease and bounded public cursor. Each run requests one source page, revisiting the head every third iteration while advancing depth. Server timing sets a 60-second minimum interval and a 3-hour observation TTL. Source 403/429 pauses for at least 30 minutes; longer Retry-After values prevail.

The server validates the entire batch before writing: exact source/SKU/store destinations, bounded fields, fresh post-claim observations, permitted pagination, no snapshot deletions. Deals, source status, revision, private receipt and lock release commit atomically. Database-time fencing rejects expired/replaced jobs and late failure writes. Lost publish acknowledgements may be retried with identical bytes; the client never follows an uncertain publish with a failure write.

Coupon sources use `promotions-v1`, complete-source snapshots, a 15-minute successful-check interval and a 30-minute observation TTL. A claim reserves a shared 30-minute interval before upstream work; successful acknowledgement replaces it with the normal interval. Persisted per-source cooldowns survive restarts, including longer Retry-After delays. Failed or incomplete checks preserve the previous feed until its original expiry. A complete empty result clears it. Kohl's collection reads Today's Deals and the discovered same-host PrintPass page; full date-only terms are retained without inventing a timezone. Card and Rewards eligibility remain visible, and these store-level offers never become verified item-level cart savings.

Run `npm run scan:public` with private `.env.collector.local` values `SCAN_BASE_URL`, `PUBLIC_COLLECTOR_TOKEN`, and for this private Site, `SITES_API_TOKEN`. Never commit them. The Windows launcher `scripts/start-public-collector.ps1` instead reads current-Windows-account DPAPI-encrypted `data/public-collector-config.dpapi` prepared by the operator. It starts hidden Node, records PID/start time, and writes token-free logs to ignored `data/`. The PC must remain awake and Site access must remain valid. No boot task or hosting purchase is performed. Stop only the recorded, verified process identity.

`IMAGE_SOURCE_PERMISSIONS` is a display control: `*` enables source product photos for all providers, a comma-separated source list enables only those providers, and an empty value hides photos. Production uses `*` following the owner's request to restore product photography. This setting does not establish or grant reuse rights. The UI tries higher-resolution renditions and original source fallbacks; category artwork remains when an exact-product image is unavailable.

Supabase migration `20260913041058_public_collector_completion.sql` adds matching service-role-only guarded initialization/completion RPCs. It was CLI-created and validated with 149 PGlite checks against the existing base migration. It has not been applied remotely; active hosting uses D1.

Validation: 172 normal tests, including 17 atomic SQLite and 38 client transport cases. Eleven local HTTP assertions exercise real D1 claim/publication/replay with saved markup. Fixtures were submitted only locally. Independent review found no blocker in the scoped D1 path. Production ingestion requires a separate real observation check after deployment.

## Commercial-access findings

The owner chose continued broad deal-data collection after being informed of access uncertainty. This does not establish retailer permission. Walmart's general terms restrict systematic collection without written consent. Its default affiliate terms also prohibit price tracking/alerts and require approval for browser extensions. Default affiliate enrollment alone does not approve this tracker; agreements must match actual data, image and product use.

- [Walmart general terms](https://www.walmart.com/help/article/walmart-com-terms-of-use/3b75080af40340d6bbd596f116fae5a0/)
- [Walmart affiliate terms](https://affiliates.walmart.com/terms)
- [Best Buy general terms](https://www.bestbuy.com/site/help-topics/terms-and-conditions/pcmcat204400050067.c?id=pcmcat204400050067)
- [Best Buy API terms and branding](https://developer.bestbuy.com/legal): separate data license and prescribed branding. Plain names may identify stores; the live API requires supplied attribution/logo under those terms or a waiver.
- [FTC guidance](https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking): commission disclosures should be clear and close to links. Feed and detail views now include plain disclosures.

These findings are not legal clearance or a guarantee against complaints. Further review should cover each source's license, affiliate agreement, privacy/account processing and location handling before broader commercial launch.

## Verified production activation

Version 8 was published with the collector assignment and dedicated secret on September 13, 2026. The external Windows collector published four real Best Buy products at 04:42:20 UTC and completed multiple subsequent pages. The production catalog returned those exact SKUs and source state live. No saved fixture was posted to production. All public product-image fields were empty under the default image policy. A subsequent launcher fix compares process start times as UTC ticks so PowerShell JSON date conversion cannot accidentally start a duplicate process; its already-running guard was verified.
