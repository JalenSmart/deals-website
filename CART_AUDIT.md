# Walmart cart and coupon release

September 13, 2026. This expands the existing shared deal database and competitor-audit follow-up. No checkout, retailer account, alert delivery, branding-image or affiliate-enrollment actions were performed.

## Implemented

- `/coupons`: responsive dark/light shopping-list planner, manual regular-price items by name and optional Walmart product URL/item ID, current saved-product search, inline addition status, editable prices/quantities and explicit local clear controls. Basket/Calculate/Coupon-shelf jump links and document order keep the calculation ahead of longer product results on phones.
- Browser-local versioned basket persistence: 50 lines, 500 units, 99 units per line, integer USD cents, strict URL/identity validation. Invalid saves are not silently overwritten. Storage failures and another tab's update are visible. Restoring a basket never verifies its old prices. Manual coupon estimates remain session-only.
- Coupon matching uses exact saved item IDs and available seller references. Every currently discovered source/manual coupon remains conditional. One eligible-unit estimates are shown individually; unsupported/unknown combinations are not silently stacked. Future Walmart Cash is separate from today's payment. Unknown shipping, tax and fees remain unknown.
- The bounded calculation engine supports explicit pairwise combination rules and exposes a rigorous add-on comparison function. A dedicated browser worker runs only on Calculate. Edits, expiry, timeouts and old jobs invalidate results. Vite's `?worker` import is required here: browser QA caught the framework converting the constructor URL approach into `file:///app/...` in development.
- `/api/coupons` projects coupon metadata already stored with deals into a compressed shared cache. Catalog revision invalidates source changes within a clock bucket; expiry is also rechecked on cache hits. Search, retailer facets and 24-entry pages avoid sending the whole index to each visitor. No retailer scans are started by cart calculations.
- Walmart discovery now includes Extra Savings and alternates current first pages with confirmed deeper pages under the existing shared source cadence. The parser preserves exact item/seller identity, incremental dollar saving and supplied expiry. Minimum/tier rules that cannot support one-unit calculation remain descriptive. Wrong-page responses, partial responses, mismatched product links, malformed prices and expired promotions are rejected.

## Validation

All 422 automated tests pass, along with strict TypeScript and the framework build. The suite includes cart arithmetic/allocation/stacking, persistence attacks and save failures, actual archived Walmart promotion metadata, shared coupon-cache expiry/revision/concurrency, and worker lifecycle tests. Browser QA checked real saved-product addition, numeric manual item entry, conditional $12.50 minus $2.00 = $10.50 merchandise, edit invalidation, local basket restoration, session-only coupons, and 390px/360px layouts. Those phone views had no horizontal overflow or input/button targets below 44px. Dark and light layouts were visually inspected. Browser production-worker verification is required after deployment, because a passing unit test/build cannot prove the emitted worker asset loads.

The archived promotion fixture is an observed public listing from September 13; synthetic coupon examples exist only in tests and temporary local-browser QA. They are not seeded in the live coupon catalog.

## Remaining scope and practical limits

- Search covers products currently saved by connected sources, not Walmart's full inventory. Any other product can be entered manually. A full catalog feed needs actual affiliate/partner access and cannot be claimed connected from documentation alone.
- Anonymous public Extra Savings data lacks complete account, activation and combination rules. No inspected source coupon was promoted to guaranteed checkout acceptance. The cart currently optimizes only supported verified combinations and displays individual conditional estimates for unverified ones.
- There is no import of a customer's existing Walmart cart, automated checkout or aggregate add-to-cart action. Product-review links require the customer to confirm seller/variant. The add-on comparison engine exists; automated add-on suggestions require complete eligibility and comparable charge quotes before claiming a net saving.
- Shared coupon caches are refreshed on requests against the already maintained database. Browser coupon checks run every 30 seconds while visible. This is distinct from retailer discovery latency. Neither 99.9% deal coverage nor a universal detection latency is established.
- Supabase preference/account migrations still need the existing deployment integration. Alert delivery remains preview-only under the accepted scope. Store-specific inventory, community moderation and verified price-history work remain in GOAL.md.

## Primary source references

- [Vite worker imports](https://vite.dev/guide/features#web-workers)
- [Walmart Extra Savings](https://www.walmart.com/shop/savings/extra-savings)
- [Walmart seller promotional-code terms](https://www.walmart.com/help/article/seller-promocodes-customer-terms-and-conditions/95b4360203064554beed861fa7db3376)
- [Walmart Add To Cart documentation](https://walmart.io/docs/atc/v1/add-to-cart) — reviewed, not activated in the planner.

## Shopping-list import and coupon identity — V17 candidate

Imported list text/files stay in the current tab; only reviewed cart items are persisted in the existing browser storage. The strict parser accepts Name/Unit price/Qty plus optional Walmart URL or Item ID, quoted CSV/TSV/pipe, exact cents and explicitly unknown prices. It rejects unknown/duplicate headers, unsafe or mismatched product links, malformed money, control characters and ambiguous pasted cart pages. Limits are 128,000 UTF-8 bytes, 50 total lines, 500 total units and 99 per line. Formula-like names remain literal React text; numeric formulas are rejected.

Previewing does not change the basket. Append reparses against the current basket and normalizes all lines atomically before creating a state update. Imported items have fresh line IDs, manual origin and no seller/variant/listing-offer/check evidence. File-read generations discard late results after edits, replacement reads or unmount. Oversized pastes are explicitly rejected, never silently truncated.

Coupon projection preserves validated item/seller/variant/listing-offer identity; cache format v2 prevents reuse of older incomplete projections. The calculator uses the same identity match for eligibility and allocation. Known mismatch produces no amount; unknown required dimensions require verification without numeric savings. Source IDs up to 200 characters survive persistence for variants/offers. Existing v1 saved baskets restore missing listingOfferId as null. Only fully known four-field identities merge; conflicting or unknown offers remain separate. A title edit detaches source identity with an explanatory editor note; price edits retain identity and clear the old price check; quantity edits retain both.

Selected source snapshots reconcile synchronously before calculation and persist new accepted values across pages. A newer amount/identity cannot revert to an older retained one; complete accepted empty results remove absent selections, while partial pages preserve unseen selections until their original deadline. No reconciliation extends that deadline.

Browser validation used synthetic local lists: 360px light and 320px dark previews, centered buttons at least 44px tall, no horizontal page overflow, exact $15.93 known subtotal with a separately unknown-price line, atomic invalid-ID rejection, cancel and persisted six-unit/three-line basket after reload. Full-catalog access, retailer account-cart import, automatic add-on recommendations and checkout-verified coupons remain unconnected.

## V21 addition — extra-item comparison

The shopper can now preview an item before adding it, compare both baskets using their independently best estimated single immediate coupon, and include separate shipping/tax/fee estimates. A $20 + $5 example with a supplied $10-off-$25 coupon correctly gives a conditional $15 item total; adding $8 shipping instead shows a $23 total, $3 more than the original. An unknown-price example remains unknown. All results are conditional; automatic catalog-wide add-on recommendations and confirmed checkout savings remain unavailable.

Actual-model, worker and controller audits pass. Preview source requests preserve shared endpoint cooldowns and original source deadlines; explicit Add rechecks the current cart. Completed results and entered costs are invalidated by edits/new comparisons. Full details and 1,026-test validation are in ADDON_AUDIT_V21.md.
