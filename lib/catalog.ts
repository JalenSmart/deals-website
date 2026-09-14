export const categoryIds = ["electronics","computers","phones","cameras","gaming","clothing","shoes","jewelry","kids","toys","collectibles","home","appliances","beauty","health","sports","tools","garden","grocery","automotive","pets","office","arts","books","music","luggage","food","software","travel","industrial","other"] as const;
export const filterCategoryIds = ["all",...categoryIds] as const;
export type Category = typeof categoryIds[number];
export type Condition = "new" | "used" | "open-box" | "refurbished" | "unknown";
export type Deal = {
  id: string; source: string; retailer: string; retailerId: string;
  title: string; category: Category; price: number; originalPrice: number | null;
  currency: string; discount: number | null; image: string; url: string;
  condition: Condition; availability: "in-stock" | "unknown" | "out-of-stock";
  firstSeen: string; lastChecked: string; availableAt: string | null; endsAt: string | null;
  coupon: string | null; note: string | null; reference: string;
  priceChangedAt?: string;
  validUntil?: number;
  giveawayType?:'game'|'loot'|'playtest';
  giveawayEndsText?:string;
  imageFallbacks?: string[];
  membershipRequired?:boolean;
  priceUnit?:string;
  priceContext?:"source-location"|"warehouse-advertised"|"online-advertised";
  publisherOffer?:import('./publisher-markup').PublisherOffer;
  promotionStartsOn?:string; promotionEndsOn?:string; promotionDatePrecision?:"date"; promotionCalendarPolicy?:string;
  sourceLocation?:{postalCode?:string;city?:string;state?:string;storeId?:string};
  promotions?: import("./coupons").Promotion[];
  productIdentity?:{itemId:string;sellerId?:string;variantId?:string;offerId?:string};
  couponCandidates?:{id:string;title:string;code:string|null;requirements:string[];expiresAt?:string;additionalSavingCents?:number;sourceLabel?:string}[];
};
export type SourceStatus = {reportCount?:number; id: string; name: string; state: "live" | "error" | "needs-key" | "pending"; count: number; checkedAt: string | null; lastSuccess?:string; message: string; durationMs?: number; };
export type Catalog = { deals: Deal[]; sources: SourceStatus[]; updatedAt: string; storage: string; scanning: boolean; };
export const categories: { id: Category | "all"; name: string }[] = [
  { id:"all",name:"All deals" },
  {id:"electronics",name:"Electronics"},
  {id:"computers",name:"Computers & accessories"},
  {id:"phones",name:"Phones & wearables"},
  {id:"cameras",name:"Cameras & photography"},
  {id:"gaming",name:"Gaming"},
  {id:"clothing",name:"Clothing"},
  {id:"shoes",name:"Shoes"},
  {id:"jewelry",name:"Jewelry & watches"},
  {id:"kids",name:"Baby & kids"},
  {id:"toys",name:"Toys & games"},
  {id:"collectibles",name:"Trading cards & collectibles"},
  {id:"home",name:"Home & furniture"},
  {id:"appliances",name:"Kitchen & appliances"},
  {id:"beauty",name:"Beauty & fragrance"},
  {id:"health",name:"Health & personal care"},
  {id:"sports",name:"Sports & outdoors"},
  {id:"tools",name:"Tools & home improvement"},
  {id:"garden",name:"Garden & patio"},
  {id:"grocery",name:"Grocery & household"},
  {id:"automotive",name:"Auto & tires"},
  {id:"pets",name:"Pet supplies"},
  {id:"office",name:"Office & school"},
  {id:"arts",name:"Arts, crafts & sewing"},
  {id:"books",name:"Books & media"},
  {id:"music",name:"Musical instruments"},
  {id:"luggage",name:"Luggage & travel gear"},
  {id:"food",name:"Restaurants & food"},
  {id:"software",name:"Software & subscriptions"},
  {id:"travel",name:"Travel & experiences"},
  {id:"industrial",name:"Industrial & business"},
  {id:"other",name:"Other finds"},
];
export function money(value: number, currency = "USD") { return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(value); }
export function relative(value: string, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(value)) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
}
export function saving(d: Deal) { return d.originalPrice === null ? 0 : Math.max(0, d.originalPrice - d.price); }
export function rank(d: Deal) { return (d.discount ?? 0) * 0.65 + Math.min(25, saving(d) / 10) + Math.max(0, 10 - (Date.now() - Date.parse(d.priceChangedAt || d.firstSeen)) / 3600000); }
