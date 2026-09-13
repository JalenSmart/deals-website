# V29: Price context and exact listing guidance

Prepared September 13, 2026. This implements two gaps identified by the Hidden Clearances audit: browsing by the kind of price evidence and helping shoppers match the exact merchant listing. It also improves the mobile detail panel. Publication and post-release checks are recorded in the ignored data/v29-* evidence files.

## What changed
- Added a shareable Price context filter: all contexts, online advertised, warehouse advertised, source-area prices and unspecified by source. Missing source evidence stays unknown; warehouse or ZIP labels do not establish branch stock.
- The context participates in server filtering, pagination/cursor identity, highlights, WebMCP tools and URL restoration. Changing it cancels outdated feed work and resets paging. All-context queries preserve the existing canonical default. Source-wide catalog totals keep their original meaning.
- Deal details show a selectable, copyable ASIN, SKU or product ID where the record and canonical link agree. Supplied seller, variant and offer identifiers preserve case. Conflicting identities produce an explicit caution and an internal listing reference instead of a guessed merchant identifier.
- Optional seller/variant identifiers are collapsed initially. The text-only detail panel no longer reserves half the dialog for absent product imagery. Long deal instructions scroll with the panel, and its close control remains accessible.

## Independent audit fixes
The independent executable audit reproduced three defects before release: a numeric item identifier crashed product matching; conflicting known record/link identifiers could escape the conflict message; and a completed clipboard request for the former seller could mark a refreshed seller as copied. All three were fixed with input validation, conflict-aware identifier resolution and copy invalidation tied to the actual identity values.

## Validation
- Full suite: 1,324 tests passed, zero failed (data/test-v29-full.log).
- After final presentation/accessibility changes: 25 relevant UI, lifecycle and tool tests passed (data/test-v29-final-ui.log).
- TypeScript and production build passed (data/typecheck-v29.log and data/build-v29.log).
- Local browser checks used an isolated HTTP fixture with four explicitly synthetic price contexts and the real feed/filter implementation. No fixture was written to production or a retailer.
- Real inner browser widths 320 and 390 px: no horizontal content overflow; identifiers stay within the panel; copy buttons and close control measure at least 44 x 44 px. ASIN and seller copy confirmations worked. The warehouse filter returned only its one matching fixture and persisted its query parameter.
- At 1280 px, both dark and light details were inspected; the dialog measured 740 px without the unused image column. Long notes had no nested height-limited scroller.
- The local audit wrapper's iframe could extend outside the outer tool viewport; off-viewport pointer actions sometimes needed keyboard activation. Inner viewport dimensions and overflow were measured independently. Final production interaction is checked without that wrapper.

## Merchant investigation arising from the competitor roster
| Merchant | Direct evidence, September 13 UTC | Current conclusion |
| --- | --- | --- |
| Kohl's | Clearance request at 13:58:32 returned 403 | No usable live listing fixture. Official affiliate page confirms reviewed Impact Radius enrollment; feed entitlement remains unverified. |
| DICK'S Sporting Goods | Sale request at 13:58:32 returned 403 and a page asking for a 12-hour wait | No retry scheduled, no usable live feed; current partner schema and access are unverified. |
| Samsung US | Monitor/memory page at 13:58:37 returned 200 and 21 exact product-link targets | No exact product prices in that response. Credits, bundles and up-to language stay conditional. |
| Wayfair | Sale hub at 13:58:41 returned 200 and 33 event links; one linked rug event at 14:05:30 returned six priced displayed variants | Useful offline parsing evidence; not an approved feed or complete category scan. No recurring connection enabled. |

Primary routes: [Kohl's affiliate program](https://www.kohls.com/info/affiliate-program), [DICK'S affiliate route](https://www.dickssportinggoods.com/s/affiliate), [Samsung US offers](https://www.samsung.com/us/shop/memory-monitor-storage-offers/), [Wayfair partner page](https://www.aboutwayfair.com/partner-with-us), [Wayfair event inspected](https://www.wayfair.com/curated/area-rug-clearance~ev629793.html?group_id=11642&root=48-hour-clearance).

The Wayfair event advertises 355 category SKUs, but only six displayed priced variants were observed. A lower listing-level clearance amount lacking exact variant/condition/seller identity must not replace the selected variant's price. Search-indexed prices and expired promotions were not imported as live prices. No new product-image rights or licensed merchant feed access was established.

Research artifacts remain outside the Site at C:/Users/Jonat/AppData/Local/Temp/pd-v29-retail-sources/ and C:/Users/Jonat/AppData/Local/Temp/pd-v29-electronics-home/. Raw denial pages can include connection diagnostics and are not bundled into the Site.

## Remaining priorities
Verified product/branch clearance evidence, recovery of failing Walmart and other sources, approved missing merchant connections, and configured account/alert services remain incomplete. The current database is Sites D1. Supabase tools are still unavailable in this task, so no remote Supabase migration or authentication activation is claimed.

This release adds no provider, scan request, schema, product image or account service. See COMPETITIVE_AUDIT_V25.md and COMPETITOR_STORES_20260913.md for the full comparison and store inventory. Neither posting ages nor catalog counts establish a detection-speed advantage. The broader goal remains active.
