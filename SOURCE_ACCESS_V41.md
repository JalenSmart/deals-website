# Store expansion and remaining connection requirements

September 13, 2026. The preceding release repaired the homepage outage and delivered plain shopping lists and exact saved Walmart matching. A fresh public feed read at 20:43 UTC returned 9,143 current saved offers. Walmart and Sam's Club still returned HTTP 412, REI 520 and Newegg 403. Supabase tools still were not exposed in this running task; this is separate from retailer data access.

## Newly verified sources

One ordinary listing request was made for each of Disney Store, LG, Mattress Firm, Sephora, Bath & Body Works and DSW. No failed source was retried and no alternate identity was used.

| Source | Observed data | Required next step |
| --- | --- | --- |
| Disney Store | 48 tiles, 40 strict discounted USD items with source photos, 37 item-specific instances of one coupon code | Establish a recurring data/display grant. The official CJ affiliate process describes site approval and supplied links; full catalog access was not established. |
| LG | 70 campaign definitions and four featured campaign definitions; no exact priced-product records | Obtain a product feed or other compatible data connection; campaign counts cannot become priced-deal counts. |
| Mattress Firm | HTTP 403 verification page | Establish an available product feed connection. |
| Sephora | HTTP 403 | Approved Rakuten Advertising merchant connection; actual data entitlement still needs verification. |
| DSW | HTTP 200 application shell without usable offers | Approved Impact Radius promotion connection; the program requires offers supplied through its channel and the applicable exclusions/expiry. |
| Bath & Body Works | Two defensible storewide offers; a separate current-looking banner contradicted an expired disclaimer and was rejected | Applicable recurring collection/display grant. No live storewide offer feed was enabled. |

Disney's [terms](https://disneytermsofuse.com/english/), LG's [terms](https://www.lg.com/us/terms), and Bath & Body Works' [terms](https://www.bathandbodyworks.com/customer-care/terms-of-use.html) restrict automated commercial extraction/display. A successful HTTP response does not establish this project's separate rights. These are observed access conditions, not a claim that joining an affiliate program automatically supplies every retailer's feed.

The offline Disney parser and field fixtures passed 21 tests; the offline Bath & Body Works parser passed 12 tests and TypeScript. They are retained in the research workspace, not activated or seeded as current observations. A proposed standalone storewide-offer section remains unimplemented until a usable source connection exists; product coupon rows and cart arithmetic keep their exact listing scope.

## Concrete published repair

The server's supported 300-character source coupon ID limit was still restricted to 200 in the browser response validator. One supported long ID could reject its entire coupon page. The client now accepts the same 300-character bound while retaining the 200-character deal-ID limit. A regression test verifies a 242-character composite ID passes and oversized candidate/deal IDs fail. All 19 request and lifecycle checks, TypeScript, and the production build passed.

## Information needed to continue expansion

The task has asked for existing retailer/affiliate/coupon provider names and approval status, without secret keys. Walmart full-catalog discovery needs a compatible data grant and an actual export/API contract; the documented daily snapshot is not live branch inventory or a fresh cart quote. Supabase MCP access does not substitute for retailer data access. The full all-store/coupon objective remains incomplete.
