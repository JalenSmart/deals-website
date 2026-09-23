# One-cent coverage and refresh research

Reviewed September 18, 2026. This document describes evidence and implementation requirements, not current inventory. The UI metadata lives in `lib/penny-retailers.ts`.

## Retailer assessment

| Retailer / ID | Evidence classification | What the site can truthfully show |
| --- | --- | --- |
| Home Depot / `homedepot` | Reported penny clearance | Exact one-cent published observations, plus independently identified local reports with their branch and time. The existing Daily Deals collector is not a feed of register-only penny inventory. |
| Dollar General / `dollargeneral` | Reported penny clearance | Exact UPC/variant leads and approved local observations. Reports of a weekly pattern do not mean every store changes prices simultaneously. |
| Dollar Tree / `dollartree` | Reported penny clearance | Local one-cent observations. An app lookup failure is not price evidence. |
| pOpshelf / `popshelf` | Reported penny clearance | Its own SKU and branch observations. A Dollar General price is not inherited by pOpshelf. |
| Lowe's / `lowes` | One-cent coverage unverified | Exact one-cent observations if received. Commonly discussed two-cent removal prices stay outside a one-cent section. |
| Walmart / `walmart` | One-cent program unverified | Exact one-cent observations if received. General clearance, price endings, display inventory and marketing that says “penny deals” do not establish a one-cent retail offer. |
| JCPenney / `jcpenney` | Conditional penny promotion | Current qualified promotions with their purchase conditions, separately from standalone one-cent prices. |
| Every other connected retailer | Evidence-driven coverage | A valid, current USD observation with a price of exactly one cent can populate that store's penny section. Absence from this research list must not prevent an actual observation from appearing. |

This is not an exhaustive claim that only the named retailers can ever sell an item for one cent. Coverage should grow from observed prices across the directory, rather than from a hard-coded list of stores asserted to have a penny program. No synthetic items or old article examples should be seeded as live inventory.

## Sources and what they establish

### Home Depot

- [The Krazy Coupon Lady's Home Depot penny guide](https://thekrazycouponlady.com/tips/store-hacks/home-depot-penny-items), updated May 13, 2026, describes shopper finds, location-specific clearance and possible sale refusal. It explicitly distinguishes these finds from an official Home Depot penny list. This supports a reported-clearance category, not a retailer guarantee.
- [Home Depot's customer support page](https://www.homedepot.com/c/Customer_Support_Answers) states that local prices can differ and displayed inventory is not guaranteed. This is direct retailer evidence for retaining location and stock uncertainty.
- [PennyCentral's lead board](https://www.pennycentral.com/penny-list) labels its entries community reports, groups them by recency and report strength, and describes them as leads. Linking to that board does not mean its entries have been imported or independently verified.
- [PennyCentral's guide](https://www.pennycentral.com/guide), updated August 21, 2026, treats app anomalies as supporting clues rather than proof. Missing prices and unavailable messages must never be translated to $0.01 by a parser.

### Dollar General

- [The Krazy Coupon Lady's Dollar General penny list](https://thekrazycouponlady.com/tips/store-hacks/dollar-general-penny-list), updated September 14, 2026 when reviewed, supplies dated lists and exact product identifiers. It recommends checking the selected store in the DG app, notes price resets, and describes Tuesday as a common markdown day. These are publisher reports, not a public retailer API or a guaranteed deadline. Avoid hard-coding a weekly sale time or publishing its old lists as fresh inventory.

### Dollar Tree

- [The Krazy Coupon Lady's Dollar Tree guide](https://thekrazycouponlady.com/tips/store-hacks/dollar-tree-penny-list), updated May 5, 2026, documents reported one-cent products and says an in-store scanner is needed to establish the price when the app cannot find an item. Its discussion of a January policy memo is secondary reporting; the application should not promise that every cashier must honor every reported item.

### pOpshelf

- [Penny Tree's pOpshelf board](https://pennytree.org/?store=popshelf&view=clearance) describes catalog price points and explicitly separates them from guaranteed store prices. Its online/DC availability is not branch inventory. Aggregate counts and “live” claims were not independently audited and are not used as application inventory.
- [Roll Out Savings' pOpshelf report](https://www.rolloutsavings.com/penny-list/qko0lyecd3ncqbexglr7uz99r1f8pc), July 12, 2022, provides historical evidence that pOpshelf penny lists exist. It is not a current offer list.

### Lowe's, Walmart and conditional promotions

- [Lowe's own pricing page](https://www.lowes.com/l/about/lowest-price-guarantee) excludes clearance and cross-store prices from its price-match guarantee. [This community discussion](https://www.reddit.com/r/Lowes/comments/1eai9rj/002_items/) describes two-cent items. The latter is anecdotal, not a corporate policy source or proof of one-cent coverage.
- [Walmart's clearance page](https://www.walmart.com/shop/deals/clearance) and [its price-match help](https://www.walmart.com/help/article/walmart-price-match-policy/6295d9e1a501489b9aa40a60c899b288) establish public clearance and channel differences. They do not establish an official penny program. Searches returned inconsistent social claims, including examples that cost several dollars; those were not accepted as one-cent evidence.
- [JCPenney's official salon category](https://www.jcpenney.com/g/sales-deals/salon?id=cat1007680001&s1_deals_and_promotions=BUY+1+GET+1+FOR+A+PENNY) is a conditional buy-one-get-one promotion category. Its existence does not prove any qualifying product or sale window is currently active. “Power Penney” branding likewise is not a numeric product price.
- Searches for Michaels and Family Dollar returned anecdotal or specialist claims without sufficient reviewed retailer/product evidence to assert a current recurring one-cent program. They remain eligible for exact, dated local observations when connected; do not fabricate a feed or policy.

## Fast detection: the actual latency boundary

There are four distinct timestamps: the retailer changes a price, an accessible source exposes or observes it, the application collects/publishes it, and the browser displays or alerts it. This project can reduce the last two delays. It has no authoritative source for retailers' internal notification times and cannot prove that an alert arrives before employees know.

For register-only prices, reducing HTTP polling from one minute to one second does not reveal a price absent from the source. Home Depot Daily Deals is useful advertised-deal coverage but not a substitute for exact SKU/store observations. A partner feed, genuinely observed store-price source, or timely local report can add evidence the present feed lacks.

Engineering requirements for low delay:

1. Detect exact integer USD cents equal to `1`; exclude zero, two cents, prices merely ending in `.01`, unit-price calculations, net rewards, coupon estimates and conditional second-item offers.
2. Retain retailer, product identity, source channel, seller where relevant, branch/ZIP, observation time and expiry. Source publication is not checkout verification.
3. Prioritize new eligible observations and alert once per meaningful identity/price/branch transition. Repeated polling and refreshed timestamps must not repeat the same alert.
4. Separate collector cadence from browser cadence. Display last successful check, source observation time and stale/failed state honestly. A successful empty response is distinct from a source failure.
5. Use conditional requests, one in-flight request per channel, visibility/online recovery and bounded backoff. Honor server rate limits. Unbounded concurrent polling can delay useful observations through throttling and queue congestion.
6. Poll approved local observations independently of the large general feed. Keep expiry active even when the network stops; stale data must not remain in a current-penny counter.
7. State where alerts work. In-page browser notifications while a tab is running are not background push delivery after the tab closes; genuine background delivery requires a push subscription and server event path.
8. Preserve an empty state when no current evidence exists. It means no qualifying observation is currently available, not that every store has been checked and has no penny items.

These are implementation acceptance criteria. Check the application and tests for which behaviors are implemented; this research document is not evidence that a collector, alert channel or deployment is running.
