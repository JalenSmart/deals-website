[O]

# V34: physical retailer source-access decision

Documentation checked September 13, 2026. Site files were read only. This task made no retailer product/inventory API calls, storefront probes, account applications, credential inspections or configuration changes. Findings distinguish documented capabilities from tested data access.

**No usable, documented, credential-free Lowe’s, Target or Walmart product × branch price/stock feed was established.** Lowe’s is the strongest documented fit for the actual local-clearance gap. Target offers a defined partner product feed; Walmart’s standard affiliate terms present a concrete tracking/alerts constraint. None of these documentation findings activates a merchant.

## Connection decision

| Priority / route | Supported data | Required access and practical limit |
| --- | --- | --- |
| **1. Lowe’s partner catalog** | Separate national and local feeds; local selling price, stock, aisle/bay and promotions. | Partner subscription and SFTP delivery; authenticated APIs also documented. Best match for branch-level evidence. No granted feed or production response was inspected. [Catalog](https://developer.lowes.com/portal/business-components/Product%20Catalog/) |
| **2. Target Merchandiser Datafeed** | TCIN, price, description and other product information. | Approved Target site and vendor-provided feed. Merchant API use requires express Target permission. Reviewed terms do not establish store-level inventory fields. [Terms §§1, 5.5–5.6](https://partners.target.com/termsandconditions) |
| **3. Walmart affiliate data feed** | Official member center advertises data feeds, but public landing page does not supply a usable file/schema, freshness contract or branch-stock capability. | Membership requires approval; a generic feed grant must not be treated as approval for our tracker. [Program](https://affiliates.walmart.com/), [terms](https://affiliates.walmart.com/terms) |
| **Walmart Marketplace catalog search** | Published catalog discovery for the seller item-setup workflow. | Marketplace partner/seller/developer access and credentials; not an anonymous store-inventory service. This would not establish branch markdowns. [Getting started](https://developer.walmart.com/us-marketplace/docs/faq-getting-started), [catalog search](https://developer.walmart.com/us-marketplace/reference/getsearchresult) |
| **Walmart RSS reference** | Terms mention free RSS; no current documented feed URL or complete product schema was located in this bounded review. | Personal, noncommercial use only in those terms. It is not an established public feed for this commercial-style deal site. [RSS terms](https://affiliates.walmart.com/terms) |

## Lowe’s: concrete implementation target

Documented joins include content `product_id`, `item_number`, `title`, `pdp_url`; local price `product_id`, `store_id`, `selling_price`, `stock`, `aisle`, `bay`. Promotions include product/store identity, start/end dates and qualifying quantity/spend. File synchronization is configurable. National data must remain distinct from branch data. [Catalog documentation](https://developer.lowes.com/portal/business-components/Product%20Catalog/)

The item endpoint is `POST https://apis-b2b.lowes.com/lowesx-marketplace-gateway/api/v1/items`, requiring Bearer authorization and `X-Client-Id`; documented limits are 100 omni IDs, or 10 item-number inputs resolving at most 25 omni IDs. Store price requires store context. Documentation still mixes “coming soon” with API examples and contains a GET/POST inconsistency elsewhere; example response bodies are placeholders. Actual response schema and production entitlement remain unverified. [Catalog API documentation](https://developer.lowes.com/portal/business-components/Product%20Catalog/)

Onboarding explicitly calls for organization registration, app setup, credentials and feed subscriptions. The recommended architecture is a daily catalog import, then current detail checks when a product is viewed. That is a documented integration pattern, not a measured maximum stock-update delay or API throughput guarantee. No product-stock webhook delivery contract or source-specific request quota was verified here. [Connection steps](https://developer.lowes.com/portal/contact/), [Product Discovery](https://developer.lowes.com/portal/solutions/product-discovery/)

**Root integration recommendation:** acquire a dated, authorized local-price sample plus the actual feed manifest/schema before implementing the importer. Key observations by product and branch; keep national offers separate. Preserve source file time, observed time and ingestion time independently. Stock alone does not establish a discount; require an explicitly meaningful reference price. Keep member/contract prices scoped to their eligibility. These are design recommendations, not claims that production data was tested.

## Target: useful national catalog, local coverage unproven

The official FAQ describes applying through Impact Radius and participating after acceptance. The terms restrict the feed to the approved site, restrict redistribution and require feed-derived prices in affiliate materials. They do not publish a branch-stock schema, usable anonymous endpoint, update cadence or throughput limit. Obtain the real export and establish whether prices are national online offers or store-specific before assigning location evidence. [Partner FAQ](https://partners.target.com/faqs), [terms §§5.5, 11.3](https://partners.target.com/termsandconditions)

Target’s prior 04:50:28 UTC clearance-page capture returned HTTP 200 but only a navigation/layout shell with no usable priced products. That is neither a working feed nor a confirmed zero-deal result. Its embedded default store ID cannot establish a local offer. This task did not repeat that request. Earlier raw capture evidence remains in the local temporary research directory; the durable coverage comparison is [COMPETITIVE_GAPS_V32.md](COMPETITIVE_GAPS_V32.md).

## Walmart: important access correction

The current affiliate agreement, marked April 2026, expressly prohibits price tracking/alerting functionality on an affiliate website. It also limits content scraping and data-feed redistribution. Therefore standard affiliate membership is **not a documented grant for the existing tracking/history/alert product**; a specifically compatible entitlement would need to be established. This is a contract-scope finding, not a claim about any uninspected existing agreement. [Official terms §3](https://affiliates.walmart.com/terms)

Marketplace’s documented `GET https://marketplace.walmartapis.com/v3/items/walmart/search` searches published products by supported identifiers/keywords for catalog matching. Its existence does not provide permission or evidence for consumer branch inventory. Seller API access is issued through approved Marketplace integration and Seller Center credentials. No such connection was inspected or invoked. [Search reference](https://developer.walmart.com/us-marketplace/reference/getsearchresult), [access guide](https://developer.walmart.com/us-marketplace/docs/faq-getting-started)

## Effect on the current Site

- Keep Lowe’s and Target connection placeholders honest until an actual priced feed is connected. Do not add labels as a substitute for observations.
- Walmart’s existing separate observed-product catalog and listing-scoped coupon path are code capabilities; a documented partner feed could populate them only after its schema, identity and permitted use are validated. This review does not repair the existing collector’s response/access failures.
- Favor Lowe’s local feeds over another national advertised-price list when prioritizing Hidden Clearances parity. The saved competitive audit’s precise gap is nearby markdown evidence, not merely online row count. [Read-only Site comparison](<C:/Users/Jonat/OneDrive/Desktop/Deals Website/COMPETITIVE_GAPS_V32.md>)
- Before any source connection, record feed access, currency, seller/variant identity, price basis, locality, promotion eligibility, update semantics and source-supported withdrawals. Missing records from an incomplete batch must not end offers. This is the proposed implementation acceptance contract.

No parser was fabricated: this docs-only task obtained no new priced response or complete export schema. Existing Lowe’s/Target fixtures remain failure/shell evidence rather than positive parser fixtures. Current web search extraction recovered official Lowe’s and Target documentation text where direct page extraction returned loading/empty shells; capability statements above are documentation claims, not production API observations.
