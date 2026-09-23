export type PennyRetailerCoverage = 'reported-clearance' | 'promotion-only' | 'unverified';
export type PennyRetailerSource = {
  title: string;
  url: string;
  kind: 'retailer' | 'reporting' | 'community';
};
export type PennyRetailer = {
  storeId: string;
  name: string;
  title: string;
  coverage: PennyRetailerCoverage;
  explanation: string;
  verificationNote: string;
  sources: readonly PennyRetailerSource[];
};

export const PENNY_RESEARCH_REVIEWED_AT = '2026-09-18';

// Coverage describes the evidence for a retailer, never live inventory or a feed connection.
export const pennyRetailers: readonly PennyRetailer[] = [
  {
    storeId: 'homedepot',
    name: 'The Home Depot',
    title: 'Home Depot 1¢ finds',
    coverage: 'reported-clearance',
    explanation: 'Shoppers report local clearance items scanning at $0.01. Home Depot does not publish an official penny list; its Daily Deals page is not a penny inventory feed.',
    verificationNote: 'Match the exact SKU and store. A missing online price or unavailable status is not a penny price; confirm the package barcode at that store. Sale and remaining stock are not guaranteed.',
    sources: [
      {title: 'Home Depot penny-item reporting', url: 'https://thekrazycouponlady.com/tips/store-hacks/home-depot-penny-items', kind: 'reporting'},
      {title: 'Home Depot: local prices and inventory can vary', url: 'https://www.homedepot.com/c/Customer_Support_Answers', kind: 'retailer'},
      {title: 'PennyCentral community lead board', url: 'https://www.pennycentral.com/penny-list', kind: 'community'},
    ],
  },
  {
    storeId: 'dollargeneral',
    name: 'Dollar General',
    title: 'Dollar General 1¢ finds',
    coverage: 'reported-clearance',
    explanation: 'Weekly deal reporting documents specific products marked to $0.01. Lists identify items to check; they do not establish what remains on a local shelf.',
    verificationNote: 'Match the UPC, size and variant, select the actual store in the DG app, and check its current price. Old penny prices can reset.',
    sources: [
      {title: 'Dollar General penny list and verification guide', url: 'https://thekrazycouponlady.com/tips/store-hacks/dollar-general-penny-list', kind: 'reporting'},
    ],
  },
  {
    storeId: 'dollartree',
    name: 'Dollar Tree',
    title: 'Dollar Tree 1¢ finds',
    coverage: 'reported-clearance',
    explanation: '2026 deal reporting documents products scanning at $0.01 in stores. These are local price leads, not a promise that a reported item is available nearby.',
    verificationNote: 'Use the exact item and an in-store price scan. A Product Not Found app result does not establish a $0.01 price.',
    sources: [
      {title: 'Dollar Tree penny-item reporting and scanner guide', url: 'https://thekrazycouponlady.com/tips/store-hacks/dollar-tree-penny-list', kind: 'reporting'},
    ],
  },
  {
    storeId: 'popshelf',
    name: 'pOpshelf',
    title: 'pOpshelf 1¢ finds',
    coverage: 'reported-clearance',
    explanation: 'Specialist deal lists report pOpshelf penny markdowns. pOpshelf findings need their own product and store evidence; a Dollar General report does not verify them.',
    verificationNote: 'Match the UPC and confirm the current price in the actual store. Catalog closeout prices and online stock indicators do not confirm local shelf availability.',
    sources: [
      {title: 'pOpshelf catalog leads and coverage limitations', url: 'https://pennytree.org/?store=popshelf&view=clearance', kind: 'community'},
      {title: 'Historical pOpshelf penny-list reporting', url: 'https://www.rolloutsavings.com/penny-list/qko0lyecd3ncqbexglr7uz99r1f8pc', kind: 'reporting'},
    ],
  },
  {
    storeId: 'lowes',
    name: "Lowe's",
    title: "Lowe's exact-cent watch",
    coverage: 'unverified',
    explanation: 'No dependable public $0.01 inventory feed was established. Community discussions often describe $0.02 markdowns, which do not qualify as one-cent items.',
    verificationNote: 'Only an explicit $0.01 observation qualifies here. Verify the exact store and price; clearance prices are not covered by the general price-match promise.',
    sources: [
      {title: "Lowe's pricing and clearance exclusions", url: 'https://www.lowes.com/l/about/lowest-price-guarantee', kind: 'retailer'},
      {title: 'Community reports discuss two-cent items', url: 'https://www.reddit.com/r/Lowes/comments/1eai9rj/002_items/', kind: 'community'},
    ],
  },
  {
    storeId: 'walmart',
    name: 'Walmart',
    title: 'Walmart exact-cent watch',
    coverage: 'unverified',
    explanation: 'Walmart clearance is monitored, but a recurring one-cent program has not been established. Only actual $0.01 observations enter this section; ordinary hidden clearance does not.',
    verificationNote: 'Check the seller, selected store and current checkout price. An online listing or another branch does not verify the price at your store.',
    sources: [
      {title: 'Walmart clearance listings', url: 'https://www.walmart.com/shop/deals/clearance', kind: 'retailer'},
      {title: 'Walmart store and online price-match distinctions', url: 'https://www.walmart.com/help/article/walmart-price-match-policy/6295d9e1a501489b9aa40a60c899b288', kind: 'retailer'},
    ],
  },
  {
    storeId: 'jcpenney',
    name: 'JCPenney',
    title: 'JCPenney penny-offer watch',
    coverage: 'promotion-only',
    explanation: 'JCPenney has a buy-one-get-one-for-a-penny salon offer category. The extra purchase condition is part of that offer; it is not standalone $0.01 clearance.',
    verificationNote: 'Read the current offer and qualifying items. A penny promotion headline alone does not put an item in the one-cent price feed.',
    sources: [
      {title: 'JCPenney buy-one-get-one-for-a-penny category', url: 'https://www.jcpenney.com/g/sales-deals/salon?id=cat1007680001&s1_deals_and_promotions=BUY+1+GET+1+FOR+A+PENNY', kind: 'retailer'},
    ],
  },
];

export function getPennyRetailer(storeId: string): PennyRetailer | undefined {
  return pennyRetailers.find(retailer => retailer.storeId === storeId);
}
