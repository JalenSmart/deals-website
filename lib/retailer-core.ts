import type {Deal} from "./catalog";
import {readBoundedText} from "./security";
import {outbound} from "./affiliate";
export class SourceError extends Error { constructor(message:string,public retryAfterMs=0){super(message);} }
export const USER_AGENT = "PriceDeals/1.0 (public deal discovery)";
export async function request(url: string, init: RequestInit = {}) {
  const response = await fetch(url, { ...init, headers: { "User-Agent": USER_AGENT, Accept: "application/json,text/html;q=0.9,*/*;q=0.8", ...init.headers }, signal: AbortSignal.timeout(22000) });
  if (!response.ok) { const retry=response.headers.get("retry-after");const seconds=Number(retry);const retryAfterMs=retry ? (Number.isFinite(seconds)?seconds*1000:Math.max(0,Date.parse(retry)-Date.now())):0;void response.body?.cancel();throw new SourceError(`Source returned HTTP ${response.status}`,retryAfterMs||0); }
  const content=await readBoundedText(response.body,8*1024*1024,22000);
  return new Response(content,{status:response.status,headers:response.headers});
}
export function normalize(partial: Partial<Deal> & Pick<Deal, "id" | "source" | "retailer" | "retailerId" | "title" | "price" | "url">): Deal {
  const now = new Date().toISOString();
  const price = Math.round(Number(partial.price) * 100) / 100;
  const original = Number(partial.originalPrice);
  const originalPrice = Number.isFinite(original) && original > price ? Math.round(original * 100) / 100 : null;
  return { category: "gaming", image: "", currency: "USD", condition: "new", availability: "in-stock", firstSeen: now, lastChecked: now, availableAt: null, endsAt: null, coupon: null, note: null, reference: "Store's reference price", ...partial, price, originalPrice, discount: originalPrice ? Math.round((1 - price / originalPrice) * 100) : null };
}
export function validDeal(d: Deal) { try { return d.title.length > 2 && d.title.length<=1000 && Number.isFinite(d.price) && d.price >= 0 && d.price<1000000 && !!outbound(d,undefined) && d.availability !== "out-of-stock" && (!d.endsAt||Date.parse(d.endsAt)>Date.now()) && Number.isFinite(Date.parse(d.lastChecked)); } catch { return false; } }
export function classify(title: string,fallback:Deal["category"]="electronics"): Deal["category"] {
  if (/\b(toilet paper|paper towels|laundry detergent|salad dressing|grocery|cereal|snacks|coffee beans)\b/i.test(title)) return "grocery";
  if (/\b(baby|toddler|infant|girls|boys|kids|children|diaper|crib)\b/i.test(title)) return "kids";
  if (/\b(shoes?|sneakers?|shirts?|hoodies?|jeans|dress|pants?|jackets?|shorts|socks|leggings|bra|coats?|blazer|pumps|sandals?|clutch|crossbody|wallet|handbag|bucket bag|polo|sweater)\b/i.test(title)) return "clothing";
  if (/\b(makeup|skincare|serum|lipstick|perfume|moisturizer|shampoo|beauty|cologne|fragrance|eau de)\b/i.test(title)) return "beauty";
  if (/\b(tent|camping|hiking|bicycle|scooter|fitness|dumbbell|golf|kayak|binoculars|fishing)\b/i.test(title)) return "sports";
  if (/\b(vacuum|cookware|blender|mixer|mattress|sofa|refrigerator|coffee maker|air fry|dishwasher|furniture|washer|dryer|oven|cook system|faucet|toilet|bidet|tub filler|shower|bedding|sheets|duvet|curtain|pillow|bed frame|cabinet|bedside|nightstand|dresser|bookshelf|bookcase|wall shelf|storage box|towel|bathroom|kitchen sink)\b/i.test(title)) return "home";
  if (/\b(drill|saw|mower|blower|trimmer|tool|tools|mulch|grill|ladder|wrench|ratchet|socket|hedge|planter|gazebo|pergola|garden)\b/i.test(title)) return "tools";
  if (/\b(dog|cat|pet|litter|kibble|aquarium)\b/i.test(title)) return "pets";
  if (/\b(tire|tyre|motor oil|car battery|automotive|wiper|phaser|ford oem)\b/i.test(title)) return "automotive";
  if (/\b(grocery|cereal|snacks|laundry|detergent|paper towels|toilet paper|coffee beans|beverages)\b/i.test(title)) return "grocery";
  return fallback;
}
export function retailCategory(deal:Pick<Deal,"source"|"url"|"title"|"category">):Deal["category"]{
  if(!["woot","homedepot","ikea","walmart","samsclub","costco","rei"].includes(deal.source))return deal.category;
  const fallback:Record<string,Deal["category"]>={"home.woot.com":"home","tools.woot.com":"tools","sport.woot.com":"sports","shirt.woot.com":"clothing","grocery.woot.com":"grocery","computers.woot.com":"electronics","electronics.woot.com":"electronics"};
  let host="";try{host=new URL(deal.url).hostname;}catch{}
  return classify(deal.title,fallback[host]||(deal.source==="ikea"?"home":deal.source==="homedepot"?"tools":deal.source==="rei"?"sports":deal.category));
}
