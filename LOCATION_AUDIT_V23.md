# V23 — source-ZIP browsing and location reliability

September 13, 2026. Follow-through on the public Hidden Clearances comparison in `COMPETITIVE_AUDIT_V20.md`.

## Practical improvement

An area selection previously counted offers reporting its ZIP but could not open that set. A new **Browse listings for ZIP** action opens those existing observations directly, with unrelated filters reset together. The main feed also has an explicit Source ZIP code input, a visible active-location notice, a clear action and shareable filter links. Leading zeros survive; unknown-location offers do not match a selected ZIP. Category/retailer totals continue to describe the full current catalog.

Nearby retailer buttons now reset unrelated filters as well. Their count describes that retailer's catalog, not inventory at the mapped branch. The ZIP notice makes the same distinction: a reported source location does not establish exact branch stock or a shopper's checkout price. No source-location observations are manufactured for empty areas.

The filter uses the existing prepared catalog, without an extra retailer scan or catalog rebuild per ZIP. Query keys, cursor identities, API validation, highlights, pagination, browser state and page tools include the selected ZIP. Five-digit ZIPs are optional public filter state in URLs and copied links; device coordinates are not added to those URLs. Help and privacy copy explain this.

## Independent audit findings fixed

- A pending postal result could replace a newer location choice or live-location session. Superseded work now aborts and cannot update the component.
- Queued GPS callbacks could run after stop, hiding the page, unmounting or replacing the watcher. Generation checks invalidate those callbacks. Starting a new watch also clears the old handle, including rapid starts before a rerender.
- A hung browser lookup could leave the form busy. A 30-second client deadline covers transport and JSON parsing; errors restore the controls. The existing upstream request deadline remains.
- Map-provider retry deadlines were being discarded and replaced with shorter waits. Numeric and HTTP-date Retry-After deadlines now survive the provider layer and HTTP route. Separate postal and map cooldowns apply across changed query inputs; valid cached answers remain usable. These are module-local cooldowns, not durable coordination across every server instance. Existing route abuse limits remain in place.
- Capped map data could return fewer than 100 usable places, so the UI no longer claims the closest 100 results. It describes up to 100 places returned by the search and keeps the map-date/coverage warning.

Cancelling a browser request cannot recall an upstream request already accepted by the server. There are no automatic retries, proxy/location rotations or new map providers in this release.

## Validation and limits

All **1,124 tests pass**, with no failures or skips; TypeScript and the production build pass. New coverage includes 19 source-ZIP tests, 17 actual-component lifecycle tests and 11 actual-provider/route backoff tests. A separate read-only review ran 67 focused tests and found no actionable ZIP issues. Tests use real modules with synthetic network/lifecycle fixtures, not real location permissions.

Local D1 browser fixtures contain 28 current 10001 offers, two 90210 offers, two unknown-location offers and one expired 10001 offer. The feed returned exactly the matching rows, including 24 + 4 pagination. Changing ZIP, clearing it and browsing from the area panel are exercised separately. These fixtures are local only and removed after inspection; they are not production deals.

The browser viewport override did not change the outer page's measured 1280px width. Responsive inspection therefore uses a temporary same-origin **320px iframe**, measures its actual viewport and exercises the real app inside it. This establishes narrow-layout behavior, not physical-device touch, iOS keyboard or GPS compatibility. The temporary harness is removed before packaging. Desktop dark/light controls and responsive input sizing are checked visually; final local and production observations are recorded in `data/v23-*`.

## Source follow-up

CheapShark's first new scheduled head scan succeeded at **11:23:18 UTC**. Its next scheduled recent-price pass succeeded at **11:33:21 UTC**, publishing 59 sales from 60 observations and retaining 119 current rows. The unchanged ten-minute source schedule is established; these counts are not complete gaming coverage or retailer-change detection latency. See `data/v23-cheapshark-scheduled-proof.json`.

Carter's official affiliate page leads to CJ, but no approved product/variant feed or refresh agreement is available in this task. eBay's production Buy APIs require approval; an archived public-page parser sample does not establish a usable authorized production connection. Both remain honestly connection-pending. [Carter's affiliate program](https://www.carters.com/affiliateprogram), [eBay Buy production requirements](https://developer.ebay.com/api-docs/buy/buy-requirements.html#Production).

The main remaining competitor gaps are reviewed product/branch clearance evidence, working missing retailer connections, condition/seller-level discovery, explicit bundle/reward economics and connected account alerts. The broader goal remains active. No near-total coverage, universal legal clearance or faster-than-competitor detection metric is established.
