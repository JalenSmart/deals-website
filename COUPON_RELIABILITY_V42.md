# Coupon matching and source coverage

The follow-up audit found two remaining coupon failures after the V41 browser validation repair.

## Long source coupon identities

The shared coupon feed could expose a valid source candidate whose compound row ID exceeded the cart's 290-character adapter bound. The browser accepted the row but the cart silently omitted it. This affected manual item-ID queries; exact observed-listing queries already used bounded hashed identities.

The feed now replaces only overlong row IDs with a namespaced SHA-256 digest of the complete original scoped row ID. Source candidate IDs, product IDs, seller/variant/offer scope, terms and amounts remain intact. Short row IDs remain unchanged. Hashing runs in batches of at most 32 under the existing lease deadline, and shared cache format v3 prevents reuse of the old projection.

Actual-module checks cover shared projection, browser validation, cart estimates, wrong-seller rejection, cold cache reuse, corrected amounts, distinct candidates/items, Unicode and maximum-length source identities. Independent tests cover lease expiry during hashing, digest failure/recovery and the exact digest namespace. Conditional coupons remain unverified estimates rather than automatic checkout savings.

## Clipboard feedback

Coupon-library copy completion now requires the same current offer/code, active query/store/page and latest request. It checks source expiry and observation freshness, clears old feedback on navigation and ignores completions after unmount. The visual layout is preserved. Twelve actual-component regressions cover these cases.

## Remaining access limits

A passive production check at 20:58 UTC returned HTTP 200 and 9,105 current offers. Walmart's product endpoint returned HTTP 200 with zero current rows and a failed source status; its collector last reported HTTP 412. Sam's Club, REI and Newegg also remained unavailable. Those observations do not prove full Walmart catalog matching or universal store coverage. Existing retailer/affiliate/coupon-provider names and approval status have been requested; Supabase management access does not replace these feeds.

## Expanded publisher coverage

Forty-three merchant-specific DealNews RSS connections now collect independently every ten minutes, with a shared ten-request/minute application budget and publisher-wide cooldown on HTTP 403/429/503. This is a configured cadence, not an upstream update guarantee or complete store catalog. Failed checks preserve bounded saved observations and empty feeds report successful zero counts. The scanner saves full reports in shared storage; priced, unambiguous reports join the main filtered deal feed. Publisher snapshots remain bounded partial selections, not inventory withdrawal lists.

New coupon-page search supports store and code filters, pagination, original descriptions and exact referral links. Full descriptions are detail-only in the main feed, keeping homepage snapshots small. Store directory counts and links distinguish direct observations, individually priced publisher offers and unpriced storewide reports. Marketplace sellers, product identity, local inventory and coupon stacking are not inferred.

Source permission: https://www.dealnews.com/pages/rss.html permits attributed RSS display with original content and links. Descriptions render through a React element/attribute allowlist; arbitrary markup and CSS cannot control the page. Amounts with ambiguous meanings remain promotion reports. Original expiry fields are retained separately; explicit description deadlines and today-only language bound effective validity, and rejected expired records withdraw prior copies. No source challenge, identity rotation or paid entitlement was bypassed.

## Ulta collection depth

Ulta now rotates its published first four listing pages at one request per three minutes: head, page 2, head, page 3, head, page 4. Only the exact listing module is parsed, with strict scalar prices and conflicting duplicate IDs rejected. Depth is bounded and does not assert a complete Ulta catalog.

## Supabase connection

Supabase MCP successfully reached project giwvducirrqwrvdplhlx on September 13. Its public schema is empty. D1 remains the live deal database; management access alone does not configure application authentication or migrate data.
