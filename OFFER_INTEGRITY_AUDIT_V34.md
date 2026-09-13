# Offer integrity and cart qualifications — V34

2026-09-13. This pass addresses comparison-driven pricing and reliability gaps. The full public competitor comparison remains in [COMPETITIVE_AUDIT_V25.md](COMPETITIVE_AUDIT_V25.md), with the prioritized differences in [COMPETITIVE_GAPS_V32.md](COMPETITIVE_GAPS_V32.md). Neither retailer labels nor retained row counts establish complete coverage or a detection-speed advantage.

## Correct immediate coupon prices

Future-order discounts, rebates, cashback, statement/store credit and earned rewards are excluded from immediate coupon arithmetic. Current descriptive terms and codes remain visible separately. An authoritative empty, malformed or expired promotion list cannot fall back to an old raw coupon string. The shared feed observes the same term-expiry boundaries, including through encoded snapshots and coupon-aware filters.

The built 390px browser fixture displayed a $100 item, a $20 immediate SAVE20 discount and an $80 conditional item price. A separate NEXT20 later-order offer and its membership/variant requirements remained visible without reducing that price to $60. The expired-coupon fixture had no coupon block or resurrected raw code. These are synthetic regression cases, not newly discovered merchant coupons. This is a conservative timing guard, not a complete campaign/rewards type system.

## Keep conditions with planned products

Observed Walmart product condition, membership requirement and source-area price context now survive selection, basket persistence, quantity/price editing and extra-item preview acceptance. A renamed or replaced product loses its old identity and qualifications. Conflicting qualifications do not silently merge into an existing exact listing. The normalizer bounds plain-record input and location fields; legacy version-1 baskets remain readable.

Price notes appear beside the observed price, basket line and preview, with wrapping text and correct light/dark planner colors. These notes do not verify membership eligibility, local inventory or a checkout price. The calculator retains its existing separate merchandise, immediate savings, later rewards and unquoted checkout charges.

One pre-existing follow-up remains: accepted extra-item previews currently use manual provenance even when originally selected from a saved observation. Qualifications survive, but the original checked timestamp and saved-product label are not retained. A future fix must validate the still-active preset, exact listing, title, price and observation expiry before retaining catalog provenance; catalog identity alone is insufficient after repricing.

## Amazon observation consistency

Explicit ended/sold-out observations and parseable past deadlines from an exact trusted ASIN URL can withdraw retained observations even without title/current price. A conflicting unreferenced grid price cannot renew an older featured price. Conflicting duplicate grid prices and unknown/upcoming states quarantine fresh publication for that identity without inventing a global withdrawal. Exact ten-character ASIN path matching rejects prefix collisions and untrusted destinations.

The terminal state strings are explicit application policy, not a claimed exhaustive Amazon enum. No endpoint, traversal cursor, request frequency, retention duration or source-rotation change was introduced. Fifty-four targeted checks passed. Eight archived responses produced unchanged material deal output under old/new parsers; their ordinary observations do not establish that synthetic terminal/conflict cases occurred live.

## Home Depot price context

The existing daily-deals endpoint returned four priced products at 16:03:54.922 UTC. Their current/reference prices were $2,849/$6,999; $511.19/$709.99; $2,499/$6,714.93; and $628.92/$789.99. The committed fixture contains consumed public price/context fields, with images/swatches removed.

The new state parser requires exact item and destination identity, one supported pricing context, bounded cent-precise prices and an explicit greater reference price. Conflicting duplicates and conditional, range, hidden, bundled, non-each or ambiguous prices are withheld. Context store 8119 is preserved as source context; availability stays unknown. A missing row in this partial daily selection does not prove sale termination or local stock. Twenty-nine fixture/edge checks and an independent eight-case review cover this boundary.

This strengthens the existing source, adding no physical retailer connection and making no claim to the competitor's branch-clearance inventory. [SOURCE_ACCESS_V34.md](SOURCE_ACCESS_V34.md) documents current Lowe's, Target and Walmart integration requirements from official sources. No feed grant or partner account was acquired.

## Verification

- Full suite: **1,919 passed**, zero failures, skips or cancellations. One initial test-harness dependency omission was corrected to import the actual cart-conditions module; the initial failed run remains in the local evidence log.
- TypeScript and final production build passed. The final build includes the reviewer-found CSS specificity/theme correction. No dependencies or database schema changed.
- Built isolated browser checks: 320px dark cart, 1280px light cart, 390px dark feed/detail. Narrow cart content measured 305px client/scroll width; wide cart 1265px client/scroll width. Visible cart buttons were at least 44px high. The 390px coupon region measured 307px client/scroll width. Outer desktop test-wrapper scrolling is not application overflow.
- Selection, quantity update, reload persistence, extra-item comparison and acceptance retained the tested qualifications. Reload in a second tab retained both lines. Current and expired coupon detail cases behaved as above.
- A no-op pointer-close sequence occurred with nested wrapper scrolling/focus. Keyboard activation worked. Reopening, measuring a 313px dialog scroll, confirming the close button's actual pointer hit and using its fresh accessibility target dismissed successfully. No application cause was established, so no speculative close-handler change was made. Browser error/warning inspection was empty in the checked detail flow.
- Best Buy collector PID 30168 is outside this release and must remain untouched. Catalog storage remains Sites D1; Supabase MCP tools were unavailable. No migration, real account, message, purchase or external application occurred. Product-photo permissions remain disabled.

Publication and passive production evidence are recorded separately in local data/v34-* files. The broad goal remains active: functioning missing merchant connections, exact product-by-branch evidence, typed campaign/reward eligibility, account/alert activation and measured discovery/delivery stages remain outstanding.
