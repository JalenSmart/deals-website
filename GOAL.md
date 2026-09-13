# Active product requirements

Build in C:\Users\Jonat\OneDrive\Desktop\Deals Website.

- Attractive, responsive, working multi-store deal website, including Amazon, Best Buy, Carter's and broad gaming/clothing/electronics coverage.
- Main page ranks biggest deals and shows when offers became available when known; distinguish first discovery from source publication.
- Dedicated category sections including clothing, electronics, gaming, baby/kids, home, beauty, sports.
- Continuous discovery with maximum available useful throughput, parallel source workers and no arbitrary application cooldowns. Respect upstream capacity and retry signals to keep service functioning.
- Supabase integration, durable product state and first-seen times, source status, migrations and setup.
- Future affiliate support: validated server-side outbound redirects, per-retailer templates, click accounting and disclosure.
- Category-based alerts via email, SMS and Discord webhook (added September 12, 2026).
- Alert protections: verified subscriptions/consent, unsubscribe, destination validation, bounded delivery, deduplication, signup abuse protection, encrypted destinations, server-only credentials and authenticated administration/ingestion.
- Verify real ingestion, UI behavior on desktop/mobile, backend invariants and deployment. Do not label simulated products or disconnected sources as live.
- Dark and light modes, restrained motion/effects, organized store/category navigation, readable responsive cards and keyboard-accessible dialogs.
- Expand discovery beyond sale landing pages: catalog pagination, individual product observation, observed price changes and wider source coverage. Track coverage accurately; do not claim every product or hidden deal is discoverable.
- Maximize useful scanning throughput through batching, shared source budgets, prioritization, independent workers and source cache awareness. Respect retry signals; location rotation is not a substitute for upstream capacity.
- Independent subagent audits of functionality, visuals/accessibility and security; fix discovered issues and verify the results autonomously.
- Discover source-published coupons and promotion rules. Show regular price, current price, eligible coupon price, codes and instructions. Combine coupons only when stacking and eligibility are explicitly supported; label conditional/unverified offers and never invent checkout savings.

## Current state

Worth a closer look: up to 24 varied picks, chronological browsing, smooth continuous rightward scrolling with a seamless loop, hover pause and automatic resume on pointer leave, previous/next controls, native horizontal touch scrolling, reduced-motion support and pause while keyboard focus is inside. Arrow clicks and touch gestures never require a resume button. An explicit motion toggle remains available. Preserve browsing position across refreshed data and pause while a dialog is open.

September 13 expansion: all advertised Amazon categories and paginated grids; 31 UI categories with searchable navigation and Other; independent fast/heavy scanner lanes sharing source budgets. Record restock tracking separately from discount discovery: permanent watched SKUs, explicit stock transitions, and measured detection/delivery latency are required for future Pokémon-style restock alerts. No geographic rotation to evade a retailer's shared allowance. Technical findings and current limits are in AMAZON_COVERAGE.md.

Latest expansion: add Walmart, Lowe's, Home Depot, IKEA, Sam's Club, Micro Center and other verified major retailers; maintain explicit connection and location/membership conditions. Improve image quality with verified larger original assets, fallback chains and uncropped gaming artwork. Evaluate the requested Higgsfield integration; installation returned an authenticated Runway connection, so Higgsfield itself remains unconfirmed.

The responsive dark/light interface, persistent D1 storage, independent scanner, source adapters, validated redirects, coupon planner and code instructions are implemented. Coupon estimates can drive price filters and sorting. Supabase's 12 RPCs and migration are implemented; independent database and provider audits pass. Security and visual findings have been fixed and browser-tested. Details and coverage limits are recorded in README.md and AUDIT.md.

Amazon advertised grids and featured offers, Woot, Newegg, Nike, Old Navy, Ulta and gaming feeds collect actual products. Best Buy now has a public-clearance fallback with exact-SKU originals, partial-page semantics, pagination and discovery recovery; local collection is verified and source status records hosted results. The enhanced Best Buy catalog API and Amazon/Keepa still require keys. Carter's browser collector is implemented but the retailer returned HTTP 403 here, so live collection remains unavailable. Alerts are preview-only by the accepted scope. The production Cloudflare scanner is connected and scheduled.

Existing Site registration is recorded in .openai/hosting.json; reuse it. The site is published with owner-private access at https://price-deals-radar.jonathandc-dev.chatgpt.site. Its first production check collected 542 offers from seven responding sources. Newegg works locally but rejected the hosted worker. Source credentials remain transient and are never committed.

Alert scope clarified: build the base UI, validation and secure extension points now. Email/SMS/Discord sending, actual subscriptions and external accounts will be connected later. No recipient information is saved by preview validation.

## Operating accounts

Latest additions: optional approximate live location or manual ZIP/city selection; nearby stores across food, grocery, shoes, beauty and other retail; account-gated alert preferences; username, verified email, favorite stores and optional phone; clickable count of stores with current offers and searchable full directory; high-resolution retailer originals with fallback chains. External account/email/SMS activation remains separate from the functional base.

Future social distribution: connect X, Instagram and other chosen networks when ready, then automate a curated selection of genuinely useful deals with broad appeal. Rank using price confidence, meaningful savings, brand/product demand, freshness, eligibility and availability; deduplicate reposts, include codes/instructions and affiliate disclosures, use clear genuine product images, and maintain per-network formatting and publishing controls. No social accounts are connected and no posts are authorized for immediate sending. Domain recommendation: PriceDealsRadar.com if checkout confirms availability; keep domain and handles consistent. No domain purchased.

Cloudflare account connection verified; price-deals-scanner scheduled Worker configured with minute triggers and bounded within-minute source checks. Production service secrets are stored only as secret bindings. Supabase MCP has authenticated successfully for the supplied project; native tool discovery in this already-running task is still pending reload. Profile migration and Auth configuration have not been applied remotely.

No Amazon/Best Buy API keys, Supabase configuration, SMS/email credentials, or recipient destinations have been supplied. Build functional integrations and expose accurate connection states. Do not claim activated integrations or send external test notifications without authorized destinations.
