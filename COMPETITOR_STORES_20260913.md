# Hidden Clearances store coverage versus Price Deals V24/V25 candidate

Audit prepared September 13, 2026. This is a current public store/merchant comparison, supplemented by the dated V20 audit. It is not an authenticated account, API-contract or live retail-stock audit. No Site files, configuration, database or accounts were changed.

## Current totals and what they mean

**The newly inspected competitor retailer selector is materially broader than the eight chains emphasized in the earlier audit.** At **12:12:01.868 UTC**, root opened `More retailers` on [All Deals](https://www.hiddenclearances.com/deals) in the ordinary browser and captured **130 options plus four primary chips** (Home Depot, Lowe's, Walmart, Costco). Labels and counts came from separate child spans, preserving numeric names such as `32degrees` and `Stanley1913`.

The exact raw roster is saved in [pd-competitor-v25-roster.json](C:/Users/Jonat/OneDrive/Desktop/Deals Website/audit/hidden-clearances-retailers-20260913.json). It preserves all 130 labels/counts and the four primary chips. Actual hidden option IDs were not captured; null means unknown. The proposed Price Deals identifiers below are explicit implementation suggestions, not invented competitor API IDs.

The [homepage](https://www.hiddenclearances.com/) independently returned HTTP 200 at **12:10:26.696 UTC** and still advertised **133 retailers covered**. The 134 visible choices must not be described as 134 integrations or forcibly reconciled with that marketing number. The selector contains likely aliases, affiliates, reward platforms and ambiguous labels. `Kohls`/`Kohl S` and `Macys`/`Macy S` must not have their post counts added without checking overlap.

The current Site has **24 named retail-directory entries + 11 nearby-only brands**, and **22 provider entries**. Sixteen providers are enabled in code: fourteen merchant sources and two additional aggregators. The other six are explicit connection placeholders. Four more merchants have directory entries but no provider. Enabled is not the same as responding.

The latest locally saved production proof spans **12:11:22.544–12:11:32.759 UTC**: **8,780 retained current observations**, **12 source statuses live**, **4 errors**, **6 connection-needed**. The twelve live sources include CheapShark and GamerPower; thus ten named merchant sources had successful retained observations. These counts are not confirmed purchasable inventory and cannot be compared directly with competitor editorial-post counts. Source files: `lib/stores.ts`, `lib/providers.ts`, `lib/retailers.ts`, `data/competitor-audit-20260913-panel.json`.

## Navigation, selector and actual posts are different evidence

| Evidence level | Freshly established |
| --- | --- |
| Sidebar navigation | Six merchant links: Home Depot, Lowe's, Costco, Walmart, Amazon, Target |
| Online explanatory merchant links | Amazon, Walmart, Target, Best Buy, Woot; together with sidebar, eight distinct core chains |
| All Deals primary chips | Home Depot, Lowe's, Walmart, Costco |
| Expanded More retailers selector | 130 labels with displayed post counts; see complete JSON |
| Actual first online page | 24 cards, including Woot, Amazon, Walmart, Home Depot, eBay, a SHEIN reward post, a Disney Store campaign and an LG bundle post |
| Actual first in-store page | 24 of 209 reported posts; Home Depot, Lowe's, Walmart, Costco appear in those cards |
| Selected Kohl's results | Root selected the actual `Kohls` option: 27 reported posts, 24 initial cards, including Carter's baby apparel at $3, a Disney plush throw at $0.75 and a Fujifilm Instax bundle at $26 |
| Full in-store distribution | Latest complete traversal remains the earlier **10:01 UTC** root observation: 139 Home Depot, 37 Lowe's, 24 Walmart, 9 Costco. It was not recrawled here |

Fresh source files supplied by root were `pd-competitor-v25-online.html` (saved 12:08:32 UTC) and `pd-competitor-v25-in-store.html` (saved 12:08:02 UTC). This agent reused them and made only two ordinary page requests (home and All Deals) plus one first-party search that returned no results. No repeated crawl was needed.

The first online page labels the Disney offer `App`, the LG bundle `Howl`, and the SHEIN reward `Shopback`. Their recognizable underlying merchant names are established by the actual post titles/details; the raw selector badge alone is not an inventory-provider identity. Likewise the Versace post mentions Kohl's and Macy's as comparison prices; that single mention is not itself evidence that those stores supplied the advertised offer. Their separate selector entries are additional evidence of published categories/posts, not of official retailer integrations.

The separate Kohl's selection does establish an actual public offer list, beyond a navigation label. Root observed displayed ages of 5, 6 and 11 days on some posts and 83 and 100 days on kitchen-mixer posts. The filter was selected on [All Deals](https://www.hiddenclearances.com/deals); that URL need not preserve the selected filter. These are advertised post prices and ages, not independently verified current Kohl's purchase prices or inventory. Carter's here is a product brand sold through Kohl's, not evidence of a connected Carter's retailer feed.

For a bounded identity comparison, root took the initial 24-card [in-store panel](https://www.hiddenclearances.com/deals/in-store), saved at 12:08:02.543 UTC, and passively checked its public item identifiers against Price Deals between 12:11:22 and 12:11:32 UTC. **All 16 Home Depot items with exact public identifiers were absent from the current Price Deals catalog; the other eight cards lacked public identifiers and were unassessable.** This demonstrates a concrete gap in that nonrandom initial panel, not a sitewide coverage percentage, price comparison or proof of current local stock. The production summary also had no source-linked ZIP groups (`localZipCounts: []`).

## Core overlap and operational gaps

| Merchant / Price Deals ID | Competitor evidence | Price Deals at 12:11 UTC |
| --- | --- | --- |
| Amazon / `amazon` | Selector 482; fresh actual online cards | 3,348 observations, live public discovery. Seller/Like New coverage remains partial |
| Woot / `woot` | Selector 173; fresh actual online cards | 4,549, live. Different selection and counting unit |
| Home Depot / `homedepot` | Primary chip; online and in-store posts | 4, live featured Daily Deals. No product × nearby-branch stock |
| Lowe's / `lowes` | Primary chip; in-store posts | 0, connection needed. Official partner store-price/feed work remains unconnected |
| Walmart / `walmart` | Primary chip; online and in-store posts | 0, latest HTTP 412; last success 09:08 UTC. Source-ZIP UI does not restore missing observations |
| Costco / `costco` | Primary chip; in-store posts | 38, live warehouse/online advertisements; membership and local-stock uncertainty remain |
| Target / `target` | Selector 11; merchant navigation | 0, approved-feed connection needed |
| Best Buy / `bestbuy` | Selector 10; earlier actual merchant detail evidence | 180, live public-clearance collector; partial selection, local stock unknown |
| Nike / `nike` | Selector 10 | 203, live sale/regular-catalog observations |
| Sam's Club / `samsclub` | Selector 11 | 0, HTTP 412 |
| REI / `rei` | Selector 1 | 0, HTTP 520 |
| Steam / `steam` | `Steampowered` selector 1; probable brand alias | 10 direct Steam observations plus 22 CheapShark observations, totaling 32 under the Steam merchant label. Do not create a second Steam retailer ID |
| Ulta / `ulta` | Selector 1 | 30, live |
| eBay / `ebay` | Selector 3; actual current online card | Directory only. Offline parser exists; no active connection |
| Mattress Firm / `mattressfirm` | Selector 3; earlier actual offer detail | Directory only |
| Disney Store / `disneystore` | Actual current sitewide campaign, labeled App | Directory only. New offline proposal accepts 41 numeric-item observations from its own 11:59 UTC public sample; no source activated |
| LG / `lg` | Actual current qualifying-purchase bundle, labeled Howl | Directory only |
| Foot Locker / `footlocker` | Selector 6 | Nearby-brand map entry only; no price feed |
| ALDI / `aldi` | Selector 1 | Nearby-brand map entry only; no price feed |
| Amazon Business | Separate selector 2 | Existing Amazon merchant identity; business eligibility is a missing channel/offer qualifier, not automatically a new retailer |

Additional successful Price Deals merchant sources are **IKEA 26** and **Old Navy 189**. They did not appear in the captured competitor selector under those names. That observation is narrower than claiming the competitor never posts them. **Newegg** remains enabled but empty/HTTP 403; **Micro Center, B&H Photo, Adorama and Carter's** remain connection placeholders. They were also absent under those names in the captured selector. CheapShark **184** and GamerPower **19** are live aggregators, not two additional chain retailers; CheapShark's dynamic merchant labels must not inflate the named-store count.

The same current summary does establish useful additional gaming-merchant coverage through CheapShark: DreamGame, Epic Games Store, Fanatical, GameBillet, GamersGate, Gamesplanet, GOG, GreenManGaming, Humble Store, IndieGala and WinGameStore, as well as Steam. These are actual retained retailer labels supplied through one aggregator, not eleven new independently connected collector services. The bounded progressive feed does not represent their complete catalogs.

## Recognizable additional merchant gaps, grouped for implementation

Below, each label/count is the observed selector text. An arrow gives a **proposed Price Deals ID** for a merchant that is absent from the current named retailer directory and providers, except where explicitly marked as already nearby-only. These are source-investigation candidates, not claimed approved feeds or verified current product offers.

| Group | Observed merchant labels/counts → proposed IDs |
| --- | --- |
| Department, outlet and general marketplaces | `Kohls` 27 and `Kohl S` 5 → `kohls` (alias relationship likely; do not sum); `Macys` 14 and `Macy S` 2 → `macys` (same caveat); `Simon` 15 → `simon` (confirm outlet-marketplace identity); `Morningsave` 7 → `morningsave`; `Qvc` 5 → `qvc`; `Hsn` 2 → `hsn`; `Aliexpress` 1 → `aliexpress`; `Jcpenney` 1 → `jcpenney`; `Nordstrom` 1 → `nordstrom`; `Temu` 1 → `temu` |
| Clothing, shoes and accessories | `Michaelkors` 8 → `michaelkors`; `Adidas` 6 → `adidas`; `Jomashop` 4 → `jomashop`; `Zappos` 4 → `zappos`; `Coach` 3 → `coach`; `Crocs` 3 → `crocs`; `Finishline` 3 → `finishline`; `Katespadeoutlet` 3 → `katespadeoutlet`; `Merrell` 3 → `merrell`; `Revolve` 3 → `revolve`; `Underarmour` 3 → `underarmour`; `Urbanoutfitters` 3 → `urbanoutfitters`; `Victoriassecret` 3 → `victoriassecret`; `Gap` 2 → `gap`; `Jcrew` 2 → `jcrew`; `Shopbop` 2 → `shopbop`; `Tillys` 2 → `tillys`; `32degrees` 1 → `thirtytwodegrees`; `Aeropostale` 1 → `aeropostale`; `Asos` 1 → `asos`; `Childrensplace` 1 → `childrensplace`; `Ethika` 1 → `ethika`; `Gapfactory` 1 → `gapfactory`; `Jdsports` 1 → `jdsports`; `Journeys` 1 → `journeys`; `Lanebryant` 1 → `lanebryant`; `Loungefly` 1 → `loungefly`; `Oofos` 1 → `oofos`; `Sperry` 1 → `sperry`; `Spirithalloween` 1 → `spirithalloween`; `Ugg` 1 → `ugg`; `Wrangler` 1 → `wrangler` |
| Sports, outdoor and hardware | `Dickssportinggoods` 19 → `dickssportinggoods`; `Academy` 11 → `academy`; `Tractorsupply` 3 → `tractorsupply`; `Acehardware` 2 → `acehardware`; `Backcountry` 2 → `backcountry`; `Columbia` 2 → `columbia`; `Fanatics` 2 → `fanatics` |
| Home, electronics, office and direct brands | `Wayfair` 13 → `wayfair`; `Samsung` 10 → `samsung`; `Beatbot` 2 → `beatbot`; `Stanley1913` 2 → `stanley1913`; `Hp` 1 → `hp`; `Officedepot` 1 → `officedepot`; `Ring` 1 → `ring`; `Sharkninja` 1 → `sharkninja`; `Sodastream` 1 → `sodastream`; `Staples` 1 → `staples`; `Trulyfree` 1 → `trulyfree`; `Waterdropfilter` 1 → `waterdropfilter` |
| Beauty, pharmacy and wellness | `Walgreens` 3 → `walgreens`; `Cvs` 2 → `cvs`; `Iherb` 1 → `iherb`; `Kyliecosmetics` 1 → `kyliecosmetics`; `Pipingrock` 1 → `pipingrock` |
| Food, delivery, entertainment and services | `Dominos` 2 → `dominos`; `Atomtickets` 1 → `atomtickets`; `Boostmobile` 1 → `boostmobile`; `Carlsjr` 1 → `carlsjr`; `Chick-fil-a` 1 → `chickfila`; `Doordash` 1 → `doordash`; `Elpolloloco` 1 → `elpolloloco`; `Heineken` 1 → `heineken` (brand campaign, not assumed a store catalog); `Instacart` 1 → `instacart` (delivery platform); `Metrobyt Mobile` 1 → `metrobytmobile`; `Shippo` 1 → `shippo` (shipping service); `Tomthumb` 1 → `tomthumb` |

`Ae` 4 may refer to American Eagle, but its exact destination was not verified in this pass. `Wonder` 2 may refer to the food-ordering brand; that identity also remains unresolved. Do not silently create canonical brand mappings from these generic labels. The actual SHEIN/Shopback card establishes a **SHEIN campaign gap (`shein`, proposed)** even though SHEIN is not a standalone selector label. It requires separate upfront spend and later rewards rather than a zero-price cart assumption.

## Other selector labels that cannot be counted as additional retail feeds

Recognizable rewards/finance/offer platforms include `Cashinstyle` 14, `Rakuten` 11, `Topcashback` 10, `Shopback` 5, `Capitaloneshopping` 2, `Groupon` 2, `Inboxdollars` 2, `Onepay` 2, `Gemini` 1, `Gemsloot` 1 and `Klarna` 1. Their posts need campaign modeling: qualifying purchase/deposit, new-account eligibility, deferred reward, redemption restrictions and expiry. They are not comparable to a single-SKU immediate markdown. Exact destination and terms were not independently opened for each.

Preserve but leave unresolved the labels `App` 100, `Secretclearances` 16, `Inflcm` 7, `Pricewised` 7, `Sjv` 7, `Howl` 4, `Shop` 3, `7tiv` 2, `Images Na` 2, `Pricedmy` 2, `Refs` 2, `Auth` 1, `Bestbuycreators` 1, `Blackboxdeals` 1, `Flipper` 1, `Join` 1, `Oken` 1, `Pxf` 1, `Start` 1, `Szzl` 1, `Tiktok` 1, `Trendingfindz` 1 and `Try` 1. This set mixes publishers, affiliate/link platforms, generic names and possible services. Some may route to real merchants; their destination cannot be established merely from the label. In particular, `Images Na` is not evidence of a distinct retailer, and `Bestbuycreators` is not a second established Best Buy catalog.

The full 130-option JSON is the authoritative raw inventory for this audit, including every ambiguous spelling and count. The category tables are a review map, not a claim that all candidates have active directly connected feeds.

## Useful priorities from this comparison

1. **Restore or connect overlapping sources with proven demand:** Walmart, Target and Lowe's, then Sam's Club/REI. These already have matching directory entries and competitor posts; adding labels would not address their missing current prices. Local branch evidence is a separate problem from online-feed success.
2. **Investigate one high-value missing merchant feed at a time:** Kohl's, Dick's Sporting Goods, Macy's, Wayfair, Academy and Samsung have substantial public selector counts. Confirm the actual merchant identity, official connection and exact SKU/variant price fixture before activation. Counts alone do not justify reusing third-party card prices or assuming complete inventory.
3. **Use the prepared Disney/eBay work without overstating it:** Disney now has 41 strict offline item observations and expiry/coupon tests; eBay has an archived 88-listing fixture and tests. Neither task activated a recurring source. Their actual access limits and partner routes are documented in the corresponding Temp reports.
4. **Add a campaign/editorial offer shape:** sitewide Disney markdown claims, LG qualifying-purchase bundles, SHEIN cashback, food drops and account rewards do not fit one unconditional product-price row. Preserve channel, exact qualifying items, required spend, immediate amount, future amount, membership/account limits and source evidence.

The actual missing capability is broad merchant and campaign coverage with trustworthy identity and price evidence. The newly captured 130-label selector closes the earlier audit's roster uncertainty; it does not establish backend ingestion methods, retailer contracts, live stock or detector speed. All Deals currently advertises minute refreshes, but page/feed refresh and upstream retailer detection remain distinct.
