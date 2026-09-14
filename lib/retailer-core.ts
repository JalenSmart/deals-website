import type {Deal} from "./catalog";
import {isAirConditioner,isOutdoorLiving} from "./category-rules";
import {primaryProductCategory} from "./product-category";
import {shoppingProductCategory} from "./shopping-category";
import {uncategorizedProductCategory} from "./uncategorized-category";
import {readBoundedText} from "./security";
import {outbound} from "./affiliate";
export class SourceError extends Error { constructor(message:string,public retryAfterMs=0,public status?:number,public nextCursor?:string){super(message);} }
export const USER_AGENT = "PriceDeals/1.0 (public deal discovery)";
export async function request(url: string, init: RequestInit = {}) {
  const response = await fetch(url, { ...init, headers: { "User-Agent": USER_AGENT, Accept: "application/json,text/html;q=0.9,*/*;q=0.8", ...init.headers }, signal: AbortSignal.timeout(22000) });
  if (!response.ok) { const retry=response.headers.get("retry-after");const seconds=Number(retry);const retryAfterMs=retry ? (Number.isFinite(seconds)?seconds*1000:Math.max(0,Date.parse(retry)-Date.now())):0;void response.body?.cancel();throw new SourceError(`Source returned HTTP ${response.status}`,retryAfterMs||0,response.status); }
  const content=await readBoundedText(response.body,8*1024*1024,22000);
  return new Response(content,{status:response.status,headers:response.headers});
}
export function normalize(partial: Partial<Deal> & Pick<Deal, "id" | "source" | "retailer" | "retailerId" | "title" | "price" | "url">): Deal {
  const now = new Date().toISOString();
  const price = Math.round(Number(partial.price) * 100) / 100;
  const original = Number(partial.originalPrice);
  const originalPrice = Number.isFinite(original) && original > price ? Math.round(original * 100) / 100 : null;
  return { category: "gaming", image: "", currency: "USD", condition: "new", availability: "unknown", firstSeen: now, lastChecked: now, availableAt: null, endsAt: null, coupon: null, note: null, reference: "Store's reference price", ...partial, price, originalPrice, discount: originalPrice ? Math.round((1 - price / originalPrice) * 100) : null };
}
export function validDeal(d: Deal) { try { return d.title.length > 2 && d.title.length<=1000 && Number.isFinite(d.price) && d.price >= 0 && d.price<1000000 && !!outbound(d,undefined) && d.availability !== "out-of-stock" && (!d.endsAt||Date.parse(d.endsAt)>Date.now()) && Number.isFinite(Date.parse(d.lastChecked)); } catch { return false; } }
export function classify(title:string,fallback:Deal["category"]="other"):Deal["category"] {
  const primary=primaryProductCategory(title);if(primary)return primary;
  const shopping=shoppingProductCategory(title);if(shopping)return shopping;
  if (/\b(trading cards?|pokemon tcg|pokémon tcg|elite trainer box|booster (box|bundle|pack)|sports cards?|collectibles?|funko|magic: the gathering|yu-gi-oh)\b/i.test(title)) return "collectibles";
  if (/\b(toys?|lego|dolls?|puzzles?|board games?|playset|plush|action figure|hot wheels)\b/i.test(title)) return "toys";
  if (/\b(baby|toddler|infant|girls|boys|kids|children|diapers?|crib|stroller|car seat)\b/i.test(title)) return "kids";
  if (/\b(dog (food|bed|toy|treat)|cat (food|litter|tree)|pet|litter|kibble|aquarium|puppy|kitten)\b/i.test(title)) return "pets";
  if (/\b(toilet paper|paper towels|laundry detergent|salad dressing|grocery|cereal|snacks?|coffee beans|beverages|protein bars?|sparkling water|olive oil|chocolates?)\b/i.test(title)) return "grocery";
  if (/\b(tires?|tyres?|motor oil|car battery|automotive|wiper|ford oem|car stereo|dash cam|jump starter)\b/i.test(title)) return "automotive";
  if (/\b(shoes?|sneakers?|boots?|sandals?|slippers?|loafers?|pumps|footwear)\b/i.test(title)) return "shoes";
  if (/\b(jewelry|jewellery|necklace|earrings?|bracelet|engagement ring|wristwatch|watches|diamond ring)\b/i.test(title)) return "jewelry";
  if (/\b(luggage|suitcase|carry.on|duffel|travel bag|backpack)\b/i.test(title)) return "luggage";
  if (/\b(shirts?|hoodies?|jeans|dress|pants?|jackets?|shorts|socks|leggings|bra|coats?|blazer|clutch|crossbody|wallet|handbag|bucket bag|polo|sweater|bikini|swimsuit)\b/i.test(title)) return "clothing";
  if (/\b(makeup|skincare|serum|lipstick|perfume|moisturizer|shampoo|beauty|cologne|fragrance|eau de|mascara)\b/i.test(title) || (/\bconditioner\b/i.test(title) && !isAirConditioner(title))) return "beauty";
  if (/\b(vitamins?|supplements?|toothbrush|toothpaste|mouthwash|bandages?|first aid|blood pressure|thermometer|hearing aid|shaver|razor|sunscreen|pain relief)\b/i.test(title)) return "health";
  if (/\b(camera|camcorder|mirrorless|dslr|photography|camera lens|tripod)\b/i.test(title)) return "cameras";
  if (/\b(iphone|smartphone|cell phone|galaxy (s\d|z |a\d)|pixel \d|smartwatch|apple watch|fitness tracker)\b/i.test(title)) return "phones";
  if (/\b(laptop|desktop|notebook|macbook|chromebook|computer|graphics card|geforce|radeon|motherboard|processor|ryzen|ssd|hard drive|monitor|keyboard|mouse|webcam|router|tablet|ipad|fire hd)\b/i.test(title)) return "computers";
  if (/\b(playstation|xbox|nintendo|video game|gaming|game controller|steam deck|vr headset)\b/i.test(title)) return "gaming";
  if (/\b(software|antivirus|microsoft 365|office 365|adobe|vpn subscription|windows 11 license)\b/i.test(title)) return "software";
  if (/\b(guitar|piano|keyboard piano|ukulele|violin|saxophone|drum kit|musical instrument|midi)\b/i.test(title)) return "music";
  if (/\b(printer|scanner|office chair|office desk|stationery|notepads?|notebooks|pencils?|ballpoint|paper shredder|school supplies|binder|laminator|ink cartridge)\b/i.test(title)) return "office";
  if (/\b(sewing|crochet|knitting|embroidery|yarn|art supplies|paint brush|watercolor|canvas panels|cricut|craft kit)\b/i.test(title)) return "arts";
  if (/\b(paperback|hardcover|audiobook|textbook|novel|book set|kindle edition|blu.ray|vinyl record|dvd)\b/i.test(title)) return "books";
  if (isOutdoorLiving(title)) return "garden";
  if (/\b(mower|leaf blower|hedge trimmer|mulch|grill|planter|gazebo|pergola|garden|patio|seed packet|greenhouse|fire pit)\b/i.test(title)) return "garden";
  if (/\b(tent|camping|hiking|bicycle|scooter|fitness|dumbbell|golf|kayak|binoculars|fishing|treadmill|yoga|pickleball|basketball|soccer)\b/i.test(title)) return "sports";
  if (isAirConditioner(title)) return "appliances";
  if (/\b(vacuum|cookware|blender|mixer|refrigerator|coffee maker|air fryer|dishwasher|washer|dryer|oven|cook system|microwave|air purifier|dehumidifier|rice cooker|toaster|slow cooker|pressure cooker)\b/i.test(title)) return "appliances";
  if (/\b(mattress|sofa|furniture|faucet|toilet|bidet|tub filler|shower|bedding|sheets|duvet|curtain|pillow|bed frame|cabinet|bedside|nightstand|dresser|bookshelf|bookcase|wall shelf|storage box|towel|bathroom|kitchen sink|rug|table lamp|dining table)\b/i.test(title)) return "home";
  if (/\b(industrial|commercial equipment|pallet jack|forklift|laboratory|safety harness|respirator|bulk packaging)\b/i.test(title)) return "industrial";
  if (/\b(drill|saw|tool|tools|ladder|wrench|ratchet|socket|screwdriver|workbench|paint sprayer|compressor)\b/i.test(title)) return "tools";
  if (/\b(restaurant|meal deal|pizza coupon|burger meal|food delivery|takeout)\b/i.test(title)) return "food";
  if (/\b(hotel stay|flight deal|cruise|vacation package|theme park ticket|admission ticket)\b/i.test(title)) return "travel";
  if (/\b(tv|television|oled|qled|headphones?|earbuds?|speaker|soundbar|projector|charger|usb|power bank|bluetooth|smart plug|hdmi|streaming stick|fire stick|roku)\b/i.test(title)) return "electronics";
  return uncategorizedProductCategory(title)??fallback;
}
export function retailCategory(deal:Pick<Deal,"source"|"url"|"title"|"category">):Deal["category"]{
  if(["steam","cheapshark","gamerpower","aldi","lidl"].includes(deal.source))return deal.category;
  if(['mcdonalds','chipotle','tacobell','burgerking','wendys','pizzahut','dominos','panera','chickfila','starbucks','dunkin'].some(id=>deal.source===`dealnews-${id}`))return 'food';
  const fallback:Record<string,Deal["category"]>={"home.woot.com":"home","tools.woot.com":"tools","sports.woot.com":"sports","sport.woot.com":"sports","shirt.woot.com":"clothing","grocery.woot.com":"grocery","computers.woot.com":"computers","electronics.woot.com":"electronics"};
  let host="";try{host=new URL(deal.url).hostname;}catch{}
  return classify(deal.title,fallback[host]||(deal.source==="ikea"?"home":deal.source==="homedepot"?"tools":deal.source==="rei"?"sports":deal.source==="nike"||deal.source==="oldnavy"?"clothing":deal.source==="ulta"?"beauty":"other"));
}
