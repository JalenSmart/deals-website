export type Category = "electronics" | "gaming" | "clothing" | "kids" | "home" | "beauty" | "sports" | "tools" | "grocery" | "automotive" | "pets";
export type Condition = "new" | "used" | "open-box" | "refurbished" | "unknown";
export type Deal = {
  id: string; source: string; retailer: string; retailerId: string;
  title: string; category: Category; price: number; originalPrice: number | null;
  currency: string; discount: number | null; image: string; url: string;
  condition: Condition; availability: "in-stock" | "unknown" | "out-of-stock";
  firstSeen: string; lastChecked: string; availableAt: string | null; endsAt: string | null;
  coupon: string | null; note: string | null; reference: string;
  priceChangedAt?: string;
  imageFallbacks?: string[];
  membershipRequired?:boolean;
  priceContext?:"source-location"|"warehouse-advertised"|"online-advertised";
  promotionStartsOn?:string; promotionEndsOn?:string; promotionDatePrecision?:"date"; promotionCalendarPolicy?:string;
  sourceLocation?:{postalCode?:string;city?:string;state?:string;storeId?:string};
  promotions?: import("./coupons").Promotion[];
};
export type SourceStatus = { id: string; name: string; state: "live" | "error" | "needs-key" | "pending"; count: number; checkedAt: string | null; message: string; durationMs?: number; };
export type Catalog = { deals: Deal[]; sources: SourceStatus[]; updatedAt: string; storage: string; scanning: boolean; };
export const categories: { id: Category | "all"; name: string }[] = [
  { id: "all", name: "All deals" }, { id: "electronics", name: "Electronics" },
  { id: "gaming", name: "Gaming" }, { id: "clothing", name: "Clothing & shoes" },
  { id: "kids", name: "Baby & kids" }, { id: "home", name: "Home & kitchen" },
  { id: "beauty", name: "Beauty" }, { id: "sports", name: "Sports & outdoors" },
  { id: "tools", name: "Tools & garden" }, { id: "grocery", name: "Grocery & household" },
  { id: "automotive", name: "Auto & tires" }, { id: "pets", name: "Pet supplies" },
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
