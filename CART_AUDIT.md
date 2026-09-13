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
