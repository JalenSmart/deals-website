# Gaming coverage and retailer access follow-up

September 13, 2026. This continues the active broader goal after the published Walmart product-catalog release. The previous turn made verified progress: the catalog migration was repaired, publication succeeded and live APIs/UI were checked. This follow-up does not mark the goal complete.

## Implemented coverage

The existing GamerPower collector requested only `type=game`, excluding other supported giveaway types. It now makes one request to the documented all-giveaways endpoint at the unchanged ten-minute interval. No extra polling loop, source identity or new retailer count is introduced. The [official API documentation](https://www.gamerpower.com/api-read) permits personal/commercial attributed use, documents games, loot and playtests, and limits requests to ten per second. Existing GamerPower attribution remains visible; this is access to a syndicated feed, not direct retailer inventory or independently confirmed redemption.

A single ordinary request at13:30:45UTC returned98 records:19 Game,74 DLC,4 Early Access and1 Other. All were labeled Active upstream, but five had already-passed end dates and three were platform/app promotions. The inspected parser accepts90 candidates:17 games,71 DLC/reward listings and2 playable tests. No captured response is seeded into production. The scheduled collector fetches its own current response after release.

New behavior:
- Game, DLC/in-game item and playtest labels appear on listing cards and details. The shared featured-card renderer also supports the labels, although current highlight selection excludes zero-price offers.
- Descriptions and instructions are both preserved, including base-game, region, new-account, reward-point and email-signup restrictions.
- Source-listed worth is attributed in details. It is no longer treated as a verified prior selling price or used to fabricate100% markdowns.
- Playtest access is distinguished from a full-game license. Generic platform/app promotions are excluded.
- Duplicate identity conflicts, malformed envelopes/prices/links and incomplete required fields reject a response. Missing or unknown status values fail instead of becoming a successful empty snapshot; known expired entries are excluded. Exact duplicates collapse.
- The API's bare date-times have no documented timezone. Listing expiry conservatively uses the earliest possible instant (UTC+14), and details show the supplied source time with its uncertainty. This can hide an offer early; it does not establish the exact redemption deadline. N/A remains unknown. Live status alone cannot revive an already-expired offer.
- Public images remain absent. HTML embedded in source instructions becomes inert readable text.
- Snapshot withdrawals remove older listings omitted from a successful complete response. Errors retain only normally unexpired prior observations and preserve source backoff.

The90-candidate fixture is a point-in-time source audit, not a promise of90 redeemable offers. Exact provider availability/region/account eligibility is checked by the shopper at the linked giveaway page. Independent audit and focused regression tests cover the fixture's expired/ad rows and restrictions. Full build/test and publication evidence are recorded in `data/v28-*`.

Final independent review caught status-field drift and a separate feed-listing projection that dropped the new labels. Both are repaired. Listing projection, compressed snapshot roundtrip and WebMCP results now retain giveaway distinctions; tool results explicitly require eligibility checks. The production baseline at13:50:25UTC contained19 untyped game rows, including two expired entries; a post-release source fetch must establish the actual new count.

## Physical-store source findings

Macy's public clearance request returned HTTP403 at13:25UTC; collection stopped. Gap's women's-sale page returned HTTP200 at13:26UTC but delivered a loading shell without product cards/prices. An HTTP200 by itself is not a working feed.

An independent Academy inspection made one ordinary request, receiving23 products plus a promotional card. Its strict offline parser accepted15 uniform-price sales with exact SKU/variant/product links, excluding ranges, hidden prices and conditional in-cart prices. Thirteen independent tests passed. Academy's published terms restrict automated extraction; its Impact affiliate route does not itself establish product-feed entitlement, and standard commissions exclude clearance/hot deals. It remains a prepared candidate, not an enabled production connection. Research is retained under the local Temp/pd-v27-retail-expansion handoff; no scraped photos or advertisements are published.

Walmart's HTTP412 happens before response parsing. Archived successful responses still parse correctly, so no evidenced URL/parser repair explains the current failure. The production source preserves its previous cursor. A generic affiliate application is not proof of permission for price tracking/alerts; the required catalog connection remains unavailable. No additional Walmart request or location/identity rotation was made during this diagnosis.

The separate source-deadline prototype remains outside production. It passes10 scoped tests including actual workerd, but it does not provide atomic database ownership fencing. Integrating a partial fence would not resolve the full stale-writer issue; retain this as explicitly unfinished follow-up.

## Remaining priorities

Restore approved usable Walmart/local-store sources, obtain actual branch/product evidence, configure account and alert services, and enable the missing merchants identified in the competitor audit when their data connections are established. Retailer-access failures are not solved by reducing UI refresh intervals or adding directory names. The full goal remains active.
