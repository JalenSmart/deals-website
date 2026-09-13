# Price Deals — September 13 review and setup handoff

The site is a functioning private deal-discovery and shopping-planning product. It is not yet a public, revenue-producing service with comprehensive retail coverage. This report separates shipped behavior from prepared integrations and remaining dependencies.

Review: https://price-deals-radar.jonathandc-dev.chatgpt.site/

## Shipped across today's work

| Area | Available now | Practical limit |
|---|---|---|
| Discovery and storage | Scheduled Cloudflare scanning, separate coordinated Best Buy collector, shared durable catalog, source leases/backoff, expiry and observation times | Coverage varies by source; failed connections are visible. No claim of every deal or millisecond detection. |
| Browsing | 31 deal categories, searchable store directory/count, filters, source-ZIP and price-context filtering, shareable filter URLs, SKU/ASIN/product-link search, price/savings/date sorting | Directory entries and mapped businesses are not necessarily live product feeds. |
| Presentation | Dark/light themes, continuous featured rail with hover pause, responsive cards, larger controls, accessible dialogs and reduced-motion handling | Source product photography restored in V37, with larger photo areas and high-resolution/original URL fallbacks. Category artwork remains when the source has no usable exact-product photo. |
| Price evidence | Observed listing-price history, original observation times, source-price qualifications, exact listing identity and expired/conflicting-data suppression | History began when the feature was enabled; it is not a backfilled lifetime price history. |
| Coupons | Shared saved coupon shelf, code copying, eligibility terms, eligible price estimates, conservative stacking and separate future-order rewards | No assumption that every coupon stacks. Checkout acceptance, taxes and shipping are not verified totals. |
| Walmart planning cart | Manual and observed-product lookup, shopping-list import with preview, saved local basket, listing-aware estimates and extra-item cost comparison | It is not connected to a Walmart account/cart and does not contain every Walmart SKU. |
| Saved preferences | Browser-local saved finds, target prices, and controllable favorite-store ranking with discovery outside favorites | Verified cross-device accounts and automatic learned search preferences remain unfinished. |
| Location | Opt-in approximate location, ZIP/city selection, nearby mapped shops/food and separate source-ZIP offers | A nearby map entry does not prove branch stock or price. |
| Local evidence — V36 | Exact branch/product/condition reports, operator import/review/withdrawal, private review history, public approved ZIP results, fixed expiry and price requirements | No invented reports or new merchant branch feed. Public customer submissions are not enabled. |
| Account/alert foundations | Account screens, OTP/CAPTCHA integration code, strict request handling, server-cookie/profile protections, alert-preference preview | Production customer Auth and email/SMS/Discord delivery remain disconnected. No real accounts or messages were created by these tests. |
| Trust and revenue groundwork | How-it-works, privacy/data and affiliate-disclosure pages; validated outbound links and affiliate-template support | Affiliate approvals/IDs, a production domain and actual monetization remain to be set up. |

## Competitor comparison

The public Hidden Clearances audit covers its in-store list, expanded store menu, local detail pages, public guides, alert/group setup and mobile presentation. The last complete roster contained130 expanded labels plus four primary stores; these include aliases and intermediaries, not134 demonstrated direct feeds. Its local pages provide branch-oriented evidence and paid stock/detail features that are not established by our ordinary online product rows.

The largest remaining advantages to address are reliable product-by-branch data, exact Amazon seller/condition discovery, functioning alert delivery and additional merchant feeds. Their timestamps and scan-frequency claims do not reveal measured detection latency. We do not have evidence that their private backend uses Selenium, a specific scanning stack or a particular guaranteed speed.

Read the detailed [comparison](COMPETITIVE_AUDIT_V35.md) and [complete store differences](COMPETITOR_STORES_V35.md). Earlier confirmed missing brands such as eBay, Disney Store, LG and Mattress Firm are represented as connection-pending entries; adding a name was not counted as activating a feed.

## What needs setup from you

| Priority | Your decision or account action | Work I can then finish |
|---|---|---|
| 1 — Production identity and email | Choose a domain and transactional email account/sender. My default is a .com: PriceDeals.com if obtainable at an acceptable price, otherwise GetPriceDeals.com. Availability and price are not confirmed. | Connect supported hosting/domain routing, sender DNS, Supabase SMTP and tested sign-in emails. |
| 2 — Supabase access | The existing project is already identified: `giwvducirrqwrvdplhlx`. Its MCP tools are still unavailable in this task, and its account configuration is absent from the live runtime. Enable usable project access; no new Supabase project is needed. | Apply the prepared account/profile migration, configure Auth URLs and Turnstile, and validate signup/profile/session behavior. Keep the existing deal catalog in D1 unless we deliberately migrate it. |
| 3 — Better retail data | Obtain compatible retailer/data-provider access. Best Buy API and exact Amazon/Keepa offer data are practical early targets; Lowe's local-price feed is the strongest branch-data target. Walmart/Target require an actual compatible feed grant and sample. | Implement/test the real schemas, preserve seller/variant/branch identity, and measure successful refresh coverage. A generic affiliate approval is not necessarily a grant for tracking/history/alerts. |
| 4 — Alert destinations | Choose email first; supply a Discord test destination only when ready to authorize a test send. SMS can follow after choosing a provider and sender setup. | Build persisted verified subscriptions, deduplicated delivery jobs, unsubscribe, budgets and actual delivery tests. Existing alert screens currently preview settings only. |
| 5 — Monetization and media | Set up affiliate programs and provide approved tracking IDs plus product-image reuse permissions. Later, connect owned social accounts with posting scopes. | Configure commission links, licensed exact-product imagery, then reviewed social-post automation. No revenue or social posting is active yet. |

My registrar recommendation is [Cloudflare Registrar](https://www.cloudflare.com/products/registrar/) because Cloudflare is already in the stack and its registration/renewal pricing is at cost. This is a recommendation, not an availability check or purchase. For email, [Resend's Supabase SMTP integration](https://resend.com/docs/send-with-supabase-smtp) is a straightforward starting point. Supabase documents [custom SMTP setup](https://supabase.com/docs/guides/auth/auth-smtp) for production email. No extra generic plugin installation is the current bottleneck; working service access and actual data entitlements are.

Keep secret keys in provider settings or local environment files, rather than chat. I can perform code, migrations, DNS and configuration work through available access. Billing, contracts, domain purchase and real test-message destinations remain choices for you.

## Remaining product goals, in order

1. Activate and validate customer Auth plus one working verified email-alert channel.
2. Restore failing retailer sources and connect high-value approved feeds. Improve Amazon exact-condition coverage without discarding seller, shipping or observation-time evidence.
3. Populate the new local-report workflow from real evidence and branch-specific feeds, then add moderated customer submissions.
4. Expand the Walmart observed-product catalog and useful cart data; later consider an actual cart connection. Preserve eligibility and net spending in add-on recommendations.
5. Complete cross-device saved finds and learned preferences with controls and a deliberate amount of exploration.
6. Instrument source revisit, observation-to-database, database-to-feed and alert delivery latency. Use measured coverage samples; 99.9% of all deals/99% of stores is not established or guaranteed.
7. Finish domain/public-launch readiness, affiliate/data/image agreements, operations monitoring and backups. A legal review of the actual commercial/data agreements remains necessary before claiming broad rights or immunity from takedown.
8. Add social publishing with approved accounts/content rules; evaluate a mobile app after the website's data and account flows are reliable.

## Validation and today's stopping point

The final V36 application suite passes **1,995 tests**; TypeScript and production build pass. Actual local D1 tests cover duplicate/replayed writes, simultaneous approvals, transaction rollback, expiry, withdrawal and public/private boundaries. Independent agents reviewed the source, protocol and UI. Mobile checks include320px light and390px dark layouts with long branch text and conditional prices. A close button that scrolled away in the location dialog was fixed to remain reachable; report actions and close control measure44px high.

The new operator review key is independent of all scanner credentials. No production test observations, emails, SMS, Discord messages, purchases or social posts were created. The site audience stays owner-private. Source-specific failures and account/provider setup gaps remain visible.

The overnight improvement automation is paused at your request to close today's work. Scheduled deal collection and the existing Best Buy process are left running; the local Best Buy collector still depends on this computer staying on. The larger product goal is unfinished. Resume implementation only when requested, starting with the priorities above.

Implementation detail: [LOCAL_REPORTS_V36.md](LOCAL_REPORTS_V36.md). Earlier release evidence and accepted scope remain in [README.md](README.md) and [GOAL.md](GOAL.md).
