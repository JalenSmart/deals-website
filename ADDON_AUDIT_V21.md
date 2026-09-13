# Walmart extra-item comparison — V21

September 13, 2026. Implements the next bounded cart requirement after the public Hidden Clearances comparison in `COMPETITIVE_AUDIT_V20.md`.

## What shoppers can do

Preview one manual item or a currently saved Walmart product, look up its captured product-specific coupon candidates, select up to ten offers, and compare the original basket with the extra item. The result counts all added units and the original basket's best estimated standalone immediate coupon. Optional shipping, tax and fees compare the two displayed scenarios. An explicit Add appends to this browser's planning basket after rechecking its current state and capacity.

This is a conditional single-item comparison, not automatic catalog-wide candidate selection, Walmart account/cart access, checkout verification, coupon stacking, stock verification or a lowest-checkout-price guarantee. Every current manual/source offer and item price remains unverified. Future Cash is displayed separately and never deducted from today's amount. An unknown relevant item/seller/variant/listing identity or item price prevents a numerical claim of benefit.

## Fixes found by independent review

- An unidentified baseline line could already satisfy a product-specific coupon threshold. The comparison guards both baskets instead of treating the original offer as definitely ineligible and manufacturing an incremental saving.
- A selected preview coupon now survives pagination only until its original bounded retention deadline. Newer source evidence replaces older evidence; complete absence removes it. The retained deadline reaches click-time calculation checks.
- Removed basket items cannot leave duplicate source offers in the preview calculation. Each coupon ID appears once.
- Later product requests win over earlier responses. Manual draft edits and explicit clearing invalidate pending saved-product previews; neither can be overwritten by a late response.
- Clearing the basket resets the local preview, selected coupons, retained previews and worker state. The actual Add checks the current basket again, rejects repeated stale submissions and preserves identity without promoting price verification.
- Completed results do not revive after editing and reverting, or remain actionable during a failed same-input recalculation. Shipping/tax/fee inputs reset after edits and new comparisons. Worker failure, timeout, supersession, unmount and offer deadlines reject stale responses.
- Root's desktop browser audit caught the sticky summary covering the comparison. The extra-item/search panels now sit outside its containing workspace. Shorter price/quantity labels align the controls on phones and desktop; action targets are at least 44px tall.

## Validation

All **1,026 tests pass**, with no failures or skips; TypeScript and the production build pass. The 90 new checks comprise 36 model checks, 14 independent arithmetic/identity cases, 9 draft/money/charge cases, 20 actual-worker lifecycle cases and 11 actual-page integration cases. Synthetic fixtures are test data, not live promotions.

Root exercised the built app at 320px and 360px in dark mode and 1440px in light mode. New price/quantity inputs align, inputs use 16px text and 46px heights, the coupon-edit link is 44px tall, comparison cards stack on phones, and no horizontal overflow was observed. Browser error logs were empty. The final desktop check confirms the summary no longer overlaps the comparison.

The local example used a $20 basket and a supplied $10-off-$25 rule: adding a $5 item produced a conditional $15 merchandise total, a $5 reduction. Entering $8 additional shipping changed the estimated total to $23, correctly showing $3 more overall. Editing/reverting required a new comparison, explicit Add produced exactly one extra line, and Clear removed all local fixtures. A separate initially blank-price preview displayed unknown totals and the correct missing-price/eligibility message.

No live retailer checkout, notification, account mutation or production demo records were used. Tests for saved-product requests/coupon pagination use actual controller modules with synthetic responses; a full live Walmart catalog is unavailable. Final release/production evidence is recorded under `data/v21-*` after publication. Source scheduling, source quotas/backoff, account configuration, image permissions and owner-private access remain unchanged.

## Remaining work

The shared database already serves retained observations, and background discovery has its own schedule. This feature does not create extra retailer scans per visitor. Walmart's latest V20 production attempt returned HTTP 412 and had zero current retained offers; a manual workflow remains usable during source failure. Recheck `data/v21-production-proof.json` for the later source snapshot rather than treating that earlier state as permanent.

Full regular-price Walmart catalog access, verified condition/store-level inventory, automatic useful-item candidate discovery, richer campaign/bundle rules, account synchronization and real alerts remain unfinished. The competitor's public posting times still do not reveal its internal scan/detection latency, and neither catalog counts nor passing tests establish near-total deal coverage.
