# Hidden Clearances compared with Price Deals
Updated September 13, 2026, after the 12:08–12:14 UTC public inspection. Price Deals production evidence was captured at 12:11:22–12:11:32 UTC, before the V25 fixes below were published.

## Main finding
The largest competitive gap is **specific local markdowns and curated conditional offers**, not refresh animation or directory size. Our source-ZIP filters and map do not establish a product's price, stock count or aisle at a nearby branch.

A fresh panel of their first **24 in-store posts** supplied exact identifiers for **16 Home Depot products**. All 16 were absent from our current catalog; all 16 passive lookups succeeded. The other eight posts concealed their product identifiers and are **unassessable**, not counted as misses. This is a non-random first-page sample, not a whole-market coverage percentage. Their current retailer purchase availability was not verified. [Public in-store feed](https://www.hiddenclearances.com/deals/in-store)

The expanded public retailer selector contains **130 options plus four primary store chips**. It is much broader than the eight chains emphasized in the previous audit. It also includes duplicate spellings, rewards platforms and ambiguous labels; these 134 choices do not establish 134 separate retailer integrations or reconcile to the homepage's 133-retailer claim. [All Deals](https://www.hiddenclearances.com/deals)

## What we inspected
Fresh public reads covered home, all/online/in-store feeds, the expanded retailer selector, the Kohl's filter, a Home Depot detail, guide, Discord setup and disclaimer. Root browser observations were supplemented by three independent research/code audits. Existing same-day evidence covers selected Amazon/eBay/Disney/LG/reward details, merchant pages, login, policies and the native app publisher listing.

No sign-in, paid features, checkout, notification delivery, private inventory endpoint or competitor backend was accessed. Publicly advertised capabilities are identified below as claims. The full 209-post distribution comes from the completed 10:01 UTC traversal; the fresh page still displayed 209, but the complete set was not crawled again. Newest/oldest post ages cannot prove stock freshness.

## Coverage and missing stores
At 12:11 UTC Price Deals retained **8,780 source observations** across **12 live, four failing and six connection-needed source statuses**. Aggregators and ordinary advertised offers are included. **89.9%** of these rows came from Amazon and Woot. Our 24 named retailer entries and 11 nearby-only brands must not be described as 35 working price feeds.

| Merchant | Their evidence | Our actual capability at 12:11 UTC |
| --- | --- | --- |
| Home Depot | 139 in-store posts in the 10:01 full traversal; 16 exact first-page IDs freshly compared | Four daily advertisements; zero matches for the 16-item panel; branch inventory absent |
| Lowe's | 37 in-store posts in full traversal | Zero rows; feed connection required |
| Walmart | 24 in-store posts in full traversal; online offers also present | Zero current rows; latest request failed with HTTP 412; last successful observation 09:08 UTC |
| Costco | Nine in-store posts in full traversal | 38 warehouse/online advertisements; membership and source-region qualifiers, no verified branch stock |
| Target | Public merchant page and selector with 11 posts | Zero rows; feed connection required |
| Amazon | 482 displayed selector posts; selected Resale/Like New offers | 3,348 retained rows; incomplete seller/condition-specific discovery |
| Woot | 173 displayed selector posts | 4,549 retained rows; rotating head/depth collection |
| Best Buy | Ten displayed selector posts; online offer pages | 180 public-clearance observations; local stock unverified |
| Nike / Ulta | Selector entries | 203 / 30 retained observations |
| Sam's Club / REI | Selector entries | Zero rows; latest collection errors |
| eBay / Disney Store / LG / Mattress Firm | Public offers or campaigns | Directory entries already exist; no active source |
| Foot Locker / ALDI | Selector entries | Nearby-map entries only |
| IKEA / Old Navy | Not named in this captured selector | 26 / 189 observations; this does not prove they never cover these merchants |

The newly visible **high-priority missing merchant candidates** are Kohl's, Dick's Sporting Goods, Macy's, Wayfair, Academy and Samsung. Secondary candidates include Adidas, Zappos, Jomashop, Coach, Crocs, Under Armour, Tractor Supply, Ace Hardware, Walgreens and CVS. They span the shopping categories requested for Price Deals.

The broader inventory includes department/outlet stores, clothing and footwear, outdoor/hardware, direct electronics brands, office stores, pharmacy/beauty and food/delivery services. The complete label-by-label record and grouped expansion map are in **COMPETITOR_STORES_20260913.md** and **audit/hidden-clearances-retailers-20260913.json**.

Root selected Kohl's and saw **27 results**, including clothing, home goods, cameras and fragrance. This confirms actual public offer listings beyond a directory label. Some cards displayed ages of 83 or 100 days; that does not establish whether those retailer offers still work. Kohl's and Macy's each appear under two spellings. A retailer-alias model is preferable to copying those duplicates. [Kohl's example](https://www.hiddenclearances.com/deals/baby-carter-s-kohl-s-3dbce102)

## Feature-by-feature comparison
| Area | Hidden Clearances public experience | Price Deals status and next useful change |
| --- | --- | --- |
| Discovery | All, online and in-store destinations; retailer, category/tag and trending navigation | Categories, retailer/condition/price filters, savings ranking and highlights exist. Add an explicit price-context filter using known evidence; unknown context stays unknown |
| Deal types | Individual prices, sitewide sales, bundles, restocks, freebies, food drops and deferred rewards | Product observations and coupon/cart estimates exist. Add a campaign model for required spend, qualifying items, amount due now and later rewards |
| Local shopping | ZIP entry and advertised stock/aisle details behind sign-in | Maps, distance, source locations and source-ZIP filtering exist. Product × branch price/stock/aisle evidence is missing |
| Community | Describes submitted store/aisle/price findings, review and stale-post archiving | No reviewed sightings, found/not-found workflow or moderation queue |
| Search and filters | Search, retailer options, sorting and tags | Exact supported SKU/ASIN/URL search, pagination, filter links and full URL restoration exist |
| Detail recovery | Dedicated detail pages and related offers | Shared exact-ID details exist. V25 fixes stalled requests and separates check failures from successful unavailable responses |
| Next discovery step | Related in-store cards and return navigation | Add retailer/category continuation or actual unexpired related results; avoid presenting same-category items as equivalent replacements |
| Listing identity | Selected pages disclose product IDs or condition instructions; some local identifiers gated | Identity is retained internally, but needs a clear item/seller/variant/source-branch summary and copy control |
| Coupons | Codes and editorial instructions in selected campaign pages | Coupon candidates, eligibility/expiry, copy controls and conditional savings exist; checkout applicability is not verified |
| Cart planning | No equivalent public cart-import/calculation tool established | Walmart manual/imported lines, saved-sale search, coupon what-ifs and extra-item cost comparison exist. A separate regular-product catalog remains unfinished |
| History and saved items | Native publisher listing advertises saved-item alerts; public history series not established | Observed price history and device-local saved price targets exist; cross-device sync and delivery do not |
| Accounts | Public sign-in/sign-up gates; authenticated flows not tested | Current account API returns 503 ACCOUNTS_NOT_CONFIGURED; forms do not yet establish a functioning account service |
| Alerts | Public Discord setup; immediate-alert wording | Category/channel preferences are preview only. Verified destinations, subscriptions, queue, delivery outcomes and unsubscribe remain incomplete |
| Personalization | Trending/popularity and native saved-item claims | Filter persistence and local saved finds exist; account-linked learning and controlled recommendations outside favorites remain incomplete |
| Mobile and visual design | Compact cards, large ZIP/sign-up prompts, media and testimonial blocks | Dark/light themes, continuous highlights, responsive controls and licensed local fonts exist. V25 recovery controls verified at actual 320px and 1280px widths |
| Images | Product photos and community screenshots | Category artwork intentionally used while product-image permissions are unconfigured. A competing site's image use does not establish reuse rights for us |
| Trust and transparency | Verification/live wording alongside caveats about delayed prices and cached/estimated inventory | Separate observation/check/source-error timestamps, expiry checks and price qualifiers exist. Preserve these distinctions as coverage grows |
| Native app / revenue | Publisher listing advertises camera lookup, saved notifications and store details; public premium/community promotion | No native app, live paid plan or verified affiliate revenue. Resolve useful data and delivery first |
| Policies | Public guide, terms, privacy, disclaimer, affiliate and marketplace pages | How-it-works/privacy/disclosure pages exist; a complete public-launch legal/operator review remains unresolved |

Sources: [Home Depot detail](https://www.hiddenclearances.com/home-depot/deals/40v-hp-brushless-ezclean-600-psi-0-7-gpm-cold-water-electric-b60320ac), [online feed](https://www.hiddenclearances.com/deals/online), [guide](https://www.hiddenclearances.com/guide), [webhook setup](https://www.hiddenclearances.com/webhook-setup), [app publisher description](https://apps.apple.com/us/app/hidden-clearances/id6799002491). Native app claims were read earlier the same day; the app itself was not installed or tested.

## How they add deals, and how fast
Their public descriptions indicate a **hybrid of automated discovery, team selection and community reports**. The homepage advertises minute refreshes and daily store scanning; the webhook page advertises alerts upon publication. None discloses a measured per-retailer detection percentile, collection quota, scanning implementation or actual delivery SLA. There is no evidence from this audit that they use Selenium or any particular scraping vendor. [Homepage](https://www.hiddenclearances.com/), [guide](https://www.hiddenclearances.com/guide), [webhook setup](https://www.hiddenclearances.com/webhook-setup)

Their disclaimer permits delayed price information and cached/estimated inventory. Record creation, record update, first publication, last confirmation and upstream price change are different events. The earlier reviewed Amazon records had separate creation/update fields and null last-confirmation values. Neither site has an established speed advantage from the available evidence. [Disclaimer](https://www.hiddenclearances.com/disclaimer)

Our current minimum intervals are scheduling targets, not whole-store scan times. Amazon rotates one selected page per nominal 30-second turn, while the visitor feed passively refreshes stored data every three seconds. A new successful page does not recheck every retained product.

| Source | Median retained listing age | p95 retained listing age |
| --- | ---: | ---: |
| Amazon | 51.3 minutes | 113.2 minutes |
| Woot | 48.2 minutes | 94.7 minutes |
| Best Buy | 45.9 minutes | 174.6 minutes |

These are measured ages at the 12:11 UTC snapshot, **not retailer-change detection lag**. Product/branch coverage and recovery from failed sources matter more than lowering the browser refresh interval.

Measure next: per-target scheduled/start/commit times, successful revisit gaps, failures, and event-to-alert stages. Collect at least 24 hours with sample counts before offering p50/p95 service claims. Where an upstream change timestamp is unavailable, mark detection lag unknown. Keep exact-identity coverage panels separate from total retained rows.

## Fixes implemented from this audit
V25 changes are bounded to existing behavior:
- Deal-detail requests have a 12-second total deadline covering fetch and response parsing, including cancellation of stale work. A retry action is available after a failed check; normal 15-second background checks remain.
- A temporary error no longer says that an offer is absent. A successful 404 retains the separate unavailable state. Last matching current data/history remains visible during refresh errors.
- Store-directory Browse resets the complete prior filter set to the selected retailer. Source errors are labeled separately from connection-pending states; retained prices disclose the failed latest check.
- Retry/return actions are vertically organized, full-width and at least 44px high. A real 320px iframe viewport and 1280px desktop page were checked without horizontal overflow.

Validation and publication status are recorded in AUDIT.md and the release evidence. This report does not claim new retailer connections, published community stock, real account alerts, or a full Walmart catalog.

## Ordered next work
1. **Local evidence and source recovery:** reviewed exact-item/branch sightings; restore Walmart collection; connect Lowe's and Target price sources. Keep store maps independent from inventory.
2. **Regular Walmart products:** retain trustworthy non-sale product observations from the scans already performed, in a separate searchable catalog. Preserve seller/variant/offer/location identity and expiry; do not fill the deals page with regular prices.
3. **Actual alerts/accounts:** activate available services, then verified destinations, durable subscriptions, deduplication, unsubscribe and delivery measurement.
4. **Missing merchant connections:** investigate Kohl's, Dick's, Macy's, Wayfair, Academy and Samsung first; activate only after a tested source response and clear collection constraints. Do not inflate coverage by adding names alone.
5. **Campaigns and shopper guidance:** represent bundles/sitewide offers/rewards correctly, expose exact identifiers, add context filters and useful related browsing.
6. **Evidence-based speed:** target-level revisit and publication measurements plus repeatable exact-offer panels. Near-total coverage and speed superiority remain unproven.

The full overnight goal stays active. This audit replaces earlier assumptions that the competitor's discoverable merchant roster was limited to a handful of chains.

