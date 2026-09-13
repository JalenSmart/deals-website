# Reduced public listing fixtures

These JSON files contain only listing fields consumed by the integrity parser and its duplicate checks. They were derived locally from already archived September 13, 2026 public HTML; no new retailer request was made.

| File | Source archive | Expected deals | Explicit withdrawals |
|---|---|---:|---:|
| sams-clearance-p1.json | pd-retail-audit/samsclearance.html | 31 | 6 |
| sams-clearance-p2.json | pd-retail-audit/samsclearance2.html | 34 | 6 |
| sams-savings-p1.json | pd-retail-audit/samssavings.html | 16 | 1 |
| rei-deals-p1.json | pd-reilist.html | 6 | 0 |

The Sam's files represent `props.pageProps.initialData`; the REI file represents `ProductSearch.products.searchResults`. The tests wrap them in the corresponding minimal script element to exercise actual production parsers.

Full addresses, ZIP/city region, access points, tokens, cookies, account/session data, HTTP headers, raw scripts/HTML and promotion popup HTML are excluded. Store ID remains as source evidence. Seller/offer/variant IDs are public product identity fields, not access credentials. Product image URLs remain only where the parser consumes them; fixtures confer no image-reuse permission.

The reduction script rejects private-state property names and embedded HTML/script tags recursively. These are historical fixtures, never fresh inventory or coupons to seed into live storage. REI outlet IDs C13658/C13659 are deliberately retained as real identifier examples.
