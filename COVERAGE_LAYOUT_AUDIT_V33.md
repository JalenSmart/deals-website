# Coverage and card alignment audit — V33

2026-09-13. This release makes concrete progress on the active Price Deals goal: additional Steam offers from an existing request, more useful category filtering and aligned readable cards. It does not claim exhaustive retailer coverage, new physical merchant connections, alert delivery or Auth activation.

## More Steam offers from the same request

The prior collector inspected only specials.items from Steam's existing US featured-category response. The captured official response contains 10 discounted Specials, 18 discounted New Releases, one Top Sellers duplicate and one Daily Deal. The new collector combines these into 29 distinct offers. Coming Soon and unpriced marketing spotlights are excluded. This is a dated response comparison, not a stable daily offer count or an exhaustive Steam search.

No endpoint, region, identity or request frequency rotation was added. The source remains one request every five minutes through the shared scanner, with its existing 15-minute observation retention and source backoff. Currency must explicitly be USD; prices are bounded integer cents, identity types bind app/package/bundle routes, and advertised discount percentages must agree with cents within rounding tolerance. Missing structured sections, malformed rows and conflicting duplicate price/discount states fail the complete response. Known expiry is retained; duplicate observations use the earliest supplied deadline. Unknown availability stays unknown. Images are not introduced.

These named sections are a complete featured selection, so the established scoped snapshot withdrawal behavior remains. Leaving the featured selection removes the listing from that source's selection; this is not an assertion that the retailer stopped selling it. Malformed or contradictory responses preserve saved rows until their existing expiry and apply source backoff. Source message and deal note explicitly identify the featured US scope.

Source: [Steam featured response](https://store.steampowered.com/api/featuredcategories?cc=us&l=en). The original public response remains in Temp/pd-v33-steam; the committed fixture contains only consumed public price fields. No extra merchant request is caused by tests.

## More useful categories

The 15:40:57.700 UTC public catalog sample contains 9,007 observations, including 1,892 Other rows. The actual integrated fallback resolves 253 of those rows, leaving 1,639 unknown in that fixed sample: 63 clothing,33 phones,26 electronics,26 home,23 appliances,19 arts,13 health,11 sports,10 computers,9 automotive,8 kids,6 office and6 garden. This is categorization of already observed products, not newly discovered products or a population accuracy percentage.

The helper runs after existing title-based rules abstain. Repeated explicit product types include sweatshirts/blouses/skirts, multi-digit Galaxy/Pixel models, digital picture frames, ink/toner cartridges, cross-stitch kits, range hoods and fans. It avoids inferring a product from brand/model-only text or included accessories. Literal sample fixtures and collision controls cover themed garments/toys/books, manicure lamps with phone holders and sorority wooden paddles.

Zero existing title-derived classifications change on the fixed sample. Some previously published storefront fallback categories become more specific: the full comparison records56 such changes. Explicit gaming-aggregator categories remain protected. Retained deal lookup classifies titles at read time, so no price or observation timestamp rewrite is needed. New Walmart product observations use the same helper; persisted product-index category fields were not migrated and update only on a new observation.

## Readable and aligned cards

Independent flex cards placed prices at different heights when only some had membership/location qualifiers, long titles or coupon controls. Supported multi-column layouts now share semantic row tracks using CSS subgrid. Prices and purchase actions align across each visual row while all real qualifications remain present. Single-column cards retain natural height; unsupported subgrid browsers retain the existing layout plus wrapping/touch improvements.

Listing artwork has consistent media height. Offer/freshness text is at least12px, long coupon tokens wrap, and coupon/purchase controls have44px minimum height. Price/reference/coupon lines stay distinct; eligibility-dependent totals never replace the advertised base price. Only current category artwork was tested; no retailer image permission was enabled.

Actual built fixtures:320px dark,521px light,700px dark and1280px light with125% fixture CSS scaling. Every document/card fits its width. All6 two-column groups at521 and700, and all3 four-column groups at1280, have0px price-top/action-center spread. These are controlled local geometry observations, not an audit of every device/browser or native zoom mode. Measurements and preserved labels are in data/v33-ui-proof.json.

## Verification and source research

- Full suite:1,819 passed; zero failures, skips or cancellations. Includes296 new literal-category/collision checks and18 Steam parsing/provider/scanner checks. Tests use actual integrated modules at their relevant boundaries.
- TypeScript and production build are required before publication. The bundled build helper still has its known Windows npm-path failure; the established npm build is used after that failure. Final output is packaged only after the owned local audit server stops.
- Best Buy collector PID30168 remains running and untouched. Catalog remains Sites D1. No Supabase MCP tools were available; no credential-cache extraction, database migration, account creation or real messages occurred.
- A separate bounded merchant audit found20 conservative Puma style/color price observations, with no prior-price evidence, and47 passing offline parser tests. Four final-sale conflicts were excluded. Its published terms restrict scraping and no partner feed grant is connected. Adidas returned403 and was not retried. Neither became a live source. Their artifacts remain outside the Site in Temp/pd-v33-retail.

Publication status and passive live verification are recorded separately in data/v33-release-status.json, data/v33-production-proof.json and data/v33-follow-through.json. The broad goal remains active: usable merchant connections, exact product-by-branch evidence, richer conditional campaigns, verified account/alert activation and attributable discovery/delivery metrics remain incomplete.