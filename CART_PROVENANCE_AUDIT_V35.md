# V35 — usable filters, coupon copying and cart provenance

## Shipped behavior

- The STORES navigation now opens the searchable store directory through **Browse all stores**, closing mobile navigation. Opening the directory preserves the current filters and selected offer; choosing a retailer keeps the existing deliberate filter reset behavior.
- Active search/category/store/condition/price/discount/source-area/coupon constraints remain visible when advanced Filters is collapsed. Each chip removes only its own constraint; Clear all retains the selected-deal URL. Invalid draft prices/ZIPs are explicitly labeled as not applied.
- A 144-character unbroken search exposed horizontal overflow in the older result summary. The summary now wraps within its available width; rebuilt 320px light-mode browser inspection confirmed the correction.
- Additional coupon codes have copy controls and accessible feedback. A future-order benefit remains separate from the current item estimate. Copy feedback belongs to the current code/offer/request: replaced or expired codes and late requests cannot overwrite the latest result; failures clear prior success; unmount invalidates completions. Already dispatched clipboard writes cannot be canceled.
- An unchanged, current saved Walmart extra-item preview retains its original source check time on acceptance. Exact product/seller/variant/offer/listing identity, title, unit price, qualifiers, timestamp and preset token are revalidated at acceptance. Quantity-only changes preserve provenance; repricing, renaming, replaced presets and expired observations use manual attribution. Editing a price and typing it back does not restore source attribution. All prices remain unverified checkout estimates.

## Validation

**1,946 tests pass**, including actual-module regressions for source timestamps, stale parent callbacks, expiry, edited previews, asynchronous clipboard ownership and URL-preserving filter changes. TypeScript and production build pass. The Sites build helper hit its known Windows npm-path issue; the normal project build succeeded. No dependency or schema changes.

Built browser checks used isolated local API fixtures, with all outbound actions and nonfixture API routes blocked. No retailer/cart/account/notification mutation occurred. A 320px cart preview/acceptance showed original checked time; repricing $12.50 to $12.51 changed attribution to manual while retaining membership/source-area notes. The 390px viewport exposed 375px usable width: filter chips fit without document overflow and all measured chip/code buttons were at least 44px high. Additional NEXT20 copied successfully while today’s conditional total stayed $80. Mobile navigation opened the directory correctly. Additional narrow/light checks and release proof are recorded in data/v35-*.

## Coverage and remaining work

No new merchant, account or alert service was activated, and no source cadence changed. Best Buy’s existing public collector was left running untouched. [Competitor comparison](COMPETITIVE_AUDIT_V35.md) prioritizes exact local evidence, live alerts and real feed access. [Source recheck](SOURCE_COVERAGE_RECHECK_V35.md) records why current candidate responses do not establish new coverage. The full active goal remains incomplete.
