# V30: Make existing deals easier to find

September 13, 2026. The prior goal turn published V29 successfully. This pass fixes category gaps in already-observed products and records two concrete partner-feed routes. It does not add a retailer source or claim broader market coverage.

## Evidence and changes

A passive production sample at 14:29:34 UTC contained 182 distinct listings: 96 ranked Other finds, 48 Nike products and 38 Costco advertisements. All 48 sampled Nike products were already in Shoes. The overall Other count was 2,011; that number is a bucket size, not a verified error count.

The updated classifier resolves 65 of those sampled Other listings into explicit product categories. Examples include ice makers, espresso machines, steam mops, dining chairs, storage bins/sheds, networking equipment, singular watch titles, groceries, and books with explicit formats or volume numbers. The sample is not random and cannot establish catalog-wide accuracy. Ambiguous titles such as Great Expectations and incomplete product names still remain Other without stronger evidence.

The implementation runs through the existing ingestion/read-time classification path. Retained deals receive the correction when read; it does not change their original observation time, price, expiry, seller or stock evidence. Corrected Woot sports/computers storefront fallbacks apply only when a more specific product kind is absent. Game aggregators keep their explicit gaming categories.

Independent review reproduced and helped repair collisions involving:

- A SpongeBob PlayStation game containing the word Bikini.
- An Apple Watch band whose color is Baby Bluejeans.
- A coffee brewer mentioning K-Cup pods and a water maker mentioning sparkling water.
- An Ottoman Crop Top garment, blank hardcover journals, and Surface/Galaxy Book laptop models.
- Patio coffee tables, boys' clogs, gaming-themed clothing and skincare containing honey.

The same review includes actual Nike Book 2 basketball shoes, toy appliances, craft kits, media about products and pet food as preservation cases. Historical saved examples are explicitly labeled separately from the fresh sample. New rules identify product nouns; they do not infer categories from a famous title, retailer alone or price.

The detail reference text now removes trailing source punctuation and explains a List comparison as an advertised list price. The price-context helper clarifies that unspecified offers may also be online. Neither change upgrades a retailer reference into measured price history or confirms local stock.

## Validation and publication evidence

- 218 focused classification and ambiguity checks passed, including 75 new regression/preservation checks.
- All 1,399 tests, TypeScript and the production build passed. Full-suite results and final release checks are retained in data/test-v30-full.log, data/typecheck-v30.log, data/build-v30.log and data/v30-*.
- The before/after table for the fixed 182-listing sample is data/v30-category-diff.json. It is an offline comparison against captured data, not 65 new retailer observations.
- Post-publication category/detail and browser checks must be read from the release evidence before claiming live verification.

## Missing store connections: concrete next routes

**Under Armour US** links from its [official affiliate page](https://www.underarmour.com/en-us/t/ua-affiliate-program/) to [Awin advertiser 15431](https://ui.awin.com/merchant-profile/15431), which advertises a product feed updated daily. This is a real retailer-specific feed offering, but this project's approval and feed credentials are unverified. The account's actual feed format, currency, style/color/size identity, availability and update fields still need validation.

One public sale-page request returned 24 visible tiles out of 34 advertised products. An offline parser accepted 23 exact style/color observations and passed 12 tests; one unmatched shape was excluded. Embedded currency fields were empty, so the prototype preserves unknown currency plus the US-dollar display context. It does not invent a size SKU, checkout stock, coupon or expiration. The approved Awin feed is the connection target; no repeated page collector was enabled. [Awin feed access](https://success.awin.com/articles/en_US/Knowledge/How-can-I-access-a-Product-Feed) and [current feed limits](https://success.awin.com/articles/en_US/Knowledge/Product-Data-Feed-FAQ) distinguish feed credentials from Publisher API keys and constrain repeated downloads. An advertised daily file is not an instant restock service.

**Jomashop** explicitly offers a CJ product feed in its [official affiliate-program article](https://help.jomashop.com/hc/en-us/articles/11923106976027-Affiliate-Program). Its sole public Jomadeals request returned a script-dependent shell with no usable prices. No hidden endpoint or product schema was guessed. An approved feed grant and real sample are the next requirements. [CJ product-feed documentation](https://developers.cj.com/docs/data-imports/product-feeds) describes searches and exports whose visibility may depend on publisher access.

Research artifacts and exact response metadata remain outside the Site in C:/Users/Jonat/AppData/Local/Temp/pd-v30-retail-sources/. No retailer media, account, subscription or source was activated.

## Next activation work

A parallel account audit found a concrete frontend defect: the server can require CAPTCHA, but the current signup form has no challenge widget/token path. Enabling that requirement would reject every attempt. Email OTP and profile code exist, yet favorite stores do not influence ranking and alert subscriptions/delivery are unimplemented. See C:/Users/Jonat/AppData/Local/Temp/pd-v30-account-audit/README.md for the dependency map and 29 passing local account tests.

Next, implement account readiness, bounded signup requests and challenge completion/expiry handling, then private preference-aware recommendations. Supabase tools remain unavailable here; actual remote configuration is unverified. Account setup uses a publishable key and does not need a service-role key. Adding the latter would also switch catalog storage away from the current Sites D1, so it is not an account-setup shortcut.

The broader goal remains active. Failing Walmart, Sam's Club, REI and Newegg sources, verified local product/branch evidence, approved missing merchant feeds, and actual account/alert delivery remain material gaps.
