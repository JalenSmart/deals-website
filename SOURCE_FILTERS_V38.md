# Shopping filters and source completion audit

September 13, 2026. This manual release does not resume the paused overnight task.

## Delivered

- Multi-select product types: shirts/tops, pants/shorts, jeans, dresses/skirts, outerwear, underwear/socks, activewear, sleepwear, shoes/accessories, diapers/changing, feeding, strollers, child car seats, nursery and toys.
- Baby/child age groups from 0–3 months through 13–17 years; adult alpha sizes XXS–5XL and explicitly stated waist sizes 28–48; women, men, unisex, baby/toddler and kids/teens.
- Each group matches any selected option; different groups must all match. Filters apply to the entire current saved catalog before pagination. Unknown attributes are excluded only when the corresponding filter is selected.
- Browser links, back/forward navigation, active chips, clear/reset, request identity, shared-cache format and query-bound cursors support the same selections. Choosing a different category clears prior shopping facets atomically; a simultaneous category-and-facets action preserves the new choices.
- The detail view shows actual source age text, not expanded filter buckets. Explicit size descriptions do not assert that a variant is selectable, in stock, or available at the displayed price.
- Compact two-column mobile controls, native labelled checkboxes, mutually exclusive disclosure panels and Escape-to-close with focus restoration.
- Directory entries distinguish a missing data connection, first scan, temporary error, no current offers and store-link-only coverage. Every known retailer has a direct shopping link. Last successful collection is shown when supplied.

## What “pending” actually meant

At the 19:21 UTC read, all 9,000 current listings had a source photo URL. This is URL coverage, not a promise that every remote image always loads or that every source has a large original. Existing rendition fallback and image-failure handling remain active.

The same observation had 12 live sources, four source errors and six unconnected entries. Walmart and Sam’s Club returned HTTP 412, REI 520, and Newegg 403. Their existing adapters retain their scheduled retries and backoff; a blocked request is never saved as a fresh price check. Sam’s Club had previously recovered through the same adapter, demonstrating intermittent source availability rather than a missing parser. The running Best Buy collector was not changed.

| Remaining source | Required next step |
|---|---|
| Lowe’s | Partner product/price feed access, then its importer. |
| Target | Approved product feed access, then a TCIN-based importer. |
| Micro Center | Establish an available product/branch data connection; no verified open API entitlement. |
| B&H Photo | Establish feed format and permitted display access, then its importer. |
| Adorama | Resolve applicable product-price terms and obtain its feed before writing the importer. |
| Carter’s | Obtain a working retailer feed; public collection received a verification challenge. |
| eBay | The featured-discount importer is implemented and tested but remains disconnected until source access is established. |
| Disney Store, LG, Mattress Firm | Direct store links are available; these are not active price feeds. |

The first six entries were hard-coded unconfigured placeholders. Merely adding an arbitrary API key cannot make them work. No credentials, commercial permission, price, coupon, seller, branch stock or coverage measurement was invented to mark them complete.

## eBay implementation and activation

`lib/ebay-collector.ts` uses the existing bounded request and SourceError handling. `lib/ebay-featured-sales.mjs` only accepts exact observed USD listing prices with an explicitly higher comparison price. A real captured page supplied 69 qualifying discounted listings; conflicting duplicate cards are suppressed. Missing featured cards are not treated as withdrawals (`snapshot:false`, `withdraw:[]`).

Product images are bound to their exact listing card, including the observed `data-config-src` lazy-photo field. The sanitized current fixture retains 22 direct image bindings; an archived fixture verifies 65 deferred bindings. These fixtures are tests only and are not seeded into the live catalog.

The configured provider defaults off. `EBAY_FEATURED_ACCESS_CONFIRMED=true` enables one page per 10 minutes with a 30-minute retention bound through the existing shared scanner lease. This is an application interval, not a claimed retailer quota. Do not set this flag unless website data access has actually been established; an API-only entitlement would need its matching API adapter. No runtime variable was added in this release.

[eBay’s agreement](https://www.ebay.com/help/policies/member-behaviour-policies/user-agreement?id=4259) requires express permission for this automated extraction. Alternatives with documented onboarding are its [Deal API](https://developer.ebay.com/api-docs/buy/api-deal.html) and [EPN data feeds](https://partnernetwork.ebay.com/solutions/scale-listings-on-your-site-with-data-feeds). A successful HTTP response alone is not access authorization.

Additional setup evidence: [Lowe’s catalog](https://developer.lowes.com/portal/business-components/Product%20Catalog/), [Target partner terms](https://partners.target.com/termsandconditions), [Carter’s affiliate program](https://www.carters.com/affiliateprogram), [B&H affiliate portal](https://affiliates.bhphotovideo.com/app/), [Adorama program](https://www.adorama.com/g/adorama-affiliate-program) and [Adorama agreement](https://www.adorama.com/api/getContent?contentName=Affiliate_Agreement&output=desktop). Adorama’s public pages conflict about platform and price-display terms; onboarding must resolve the applicable agreement.

## Validation

Independent agents audited source extraction, facet classification, browser-state integration and actual filter components. Regressions include generic “sizes” misread as S, nail top coat as outerwear, home/pet product collisions, ownership duration mistaken for child age, cross-query cursors, filter persistence and Escape behavior. The full repository test suite, TypeScript check and production build are required before publication.
