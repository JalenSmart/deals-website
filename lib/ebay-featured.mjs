import {load} from "cheerio";

const tidy = value => String(value ?? "").replace(/\s+/g, " ").trim();
const idPattern = /^[1-9]\d{8,19}$/;
const conditionalPrice = /\b(?:with (?:a )?(?:coupon|code)|after (?:coupon|code|rebate)|apply (?:coupon|code)|use (?:coupon|code)|coupon required|starting (?:at|from)|as low as|from \$)\b/i;

export function ebayItemUrl(value, id) {
  if (typeof value !== "string" || value.length > 4096 || /[\\\u0000-\u0020]/.test(value) || !idPattern.test(id)) return null;
  try {
    const url = new URL(value, "https://www.ebay.com");
    if (url.origin !== "https://www.ebay.com" || url.username || url.password || url.port || url.pathname !== `/itm/${id}`) return null;
    return `https://www.ebay.com/itm/${id}`;
  } catch { return null; }
}

function amount(value) {
  const match = typeof value === "string" && value.trim().match(/^\$((?:\d+|\d{1,3}(?:,\d{3})+))\.(\d{2})$/);
  if (!match) return null;
  const cents = Number(match[1].replaceAll(",", "")) * 100 + Number(match[2]);
  return Number.isSafeInteger(cents) && cents > 0 && cents < 100000000 ? cents / 100 : null;
}

export function ambiguousEbayOptions(title) {
  return /\b(?:choose|select|pick)\b.{0,35}\b(?:colou?rs?|sizes?|capacities|capacity|model|options?|configuration)\b/i.test(title)
    || /\b(?:all|multiple|various|assorted) (?:colou?rs?|sizes?|models?|options?)\b/i.test(title)
    || /\bup to \d+\s*(?:GB|TB)\b/i.test(title)
    || /\b\d+\s*(?:GB|TB)\s*(?:[,/|–-]|or)?\s*\d+\s*(?:GB|TB)\b/i.test(title)
    || /\b(?:black|white|blue|red|green|pink|silver|gold)\s*[-/|]\s*(?:black|white|blue|red|green|pink|silver|gold)\b/i.test(title)
    || /\b(?:pro max|pro|air)\s*\/\s*(?:pro max|pro|air)\b/i.test(title)
    || /\b\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?\s*(?:oz|ml|gb|tb)\b/i.test(title);
}

function evidence($, tile) {
  const values = selector => tile.find(selector).toArray().map(node => tidy($(node).text()));
  return {
    id: tile.attr("data-listing-id"),
    titles: values('[itemprop="name"]'),
    urls: tile.find('a[itemprop="url"]').toArray().map(node => $(node).attr("href")),
    prices: values('[itemprop="offers"] [itemprop="price"]'),
    offerTexts: tile.find('[itemprop="offers"]').toArray().map(node => {
      const copy = $(node).clone();
      copy.find('a.dne-itemtile-price__see-all').filter((_, a) => tidy($(a).text()) === "See all trending deals").remove();
      return tidy(copy.text());
    }),
    priceContent: tile.find('[itemprop="offers"] [itemprop="price"]').toArray().map(node => $(node).attr("content") ?? null),
    currencies: tile.find('[itemprop="offers"] [itemprop="priceCurrency"]').toArray().map(node => $(node).attr("content")),
    references: values('.dne-itemtile-original-price .itemtile-price-strikethrough'),
    badges: values('.dne-itemcard-badge-text'),
    delivery: values('.dne-itemtile-delivery'),
    advertisedAvailability: tile.find('[itemprop="availability"]').toArray().map(node => $(node).attr("content")),
    advertisedCondition: tile.find('[itemprop="itemCondition"]').toArray().map(node => $(node).attr("content") ?? tidy($(node).text())),
    seller: values('[itemprop="seller"]'),
    conditional: conditionalPrice.test(tile.find('*').addBack().contents().toArray().filter(node => node.type === 'text').map(node => node.data).join(' ')),
  };
}

function convert(row) {
  if (typeof row.id !== "string" || !idPattern.test(row.id)) return null;
  const title = row.titles.length === 1 ? row.titles[0] : "";
  if (title.length < 3 || title.length > 1000 || ambiguousEbayOptions(title) || row.conditional) return null;
  if (!row.urls.length || row.urls.some(url => !ebayItemUrl(url, row.id))) return null;
  if (row.prices.length !== 1 || row.currencies.length !== 1 || row.currencies[0] !== "USD" || row.references.length > 1) return null;
  if (row.offerTexts.length !== 1 || row.offerTexts[0] !== row.prices[0] || row.priceContent.some(value => value !== null)) return null;
  const price = amount(row.prices[0]);
  const originalPrice = row.references.length ? amount(row.references[0]) : null;
  if (price === null || (row.references.length && (originalPrice === null || originalPrice <= price))) return null;
  // This known template has only InStock advertisements. Any changed availability/condition schema needs review.
  if (row.advertisedAvailability.length !== 1 || row.advertisedAvailability[0] !== "https://schema.org/InStock" || row.advertisedCondition.length || row.seller.some(Boolean)) return null;
  if (row.badges.some(badge => badge !== "eBay Refurbished") || row.delivery.some(text => text && text !== "Free shipping")) return null;
  const condition = row.badges.includes("eBay Refurbished") ? "refurbished" : "unknown";
  const shipping = row.delivery.includes("Free shipping") ? "Free shipping advertised; eligibility and destination unverified." : "Shipping not stated on the featured card.";
  return {
    id: `ebay-${row.id}`, source: "ebay", retailer: "eBay", retailerId: "ebay", title,
    price, originalPrice, currency: "USD", url: `https://www.ebay.com/itm/${row.id}`, image: "",
    condition, availability: "unknown", priceContext: "online-advertised", productIdentity: {itemId: row.id},
    availableAt: null, endsAt: null, coupon: null, reference: "eBay's advertised previous price",
    note: `Featured listing price. Seller, exact options and checkout stock unverified. ${condition === "refurbished" ? "eBay Refurbished badge; refurbishment grade not supplied. " : "Condition not verified. "}${shipping} Tax and checkout total are not included.`,
  };
}

export function parseEbayFeatured(html) {
  if (typeof html !== "string" || html.length > 8 * 1024 * 1024) throw new Error("eBay returned an invalid featured page");
  const $ = load(html);
  const tiles = $('.dne-itemtile[data-listing-id]');
  if (!tiles.length || tiles.length > 500) throw new Error("eBay's featured listing format changed");
  const groups = new Map();
  for (const node of tiles.toArray()) {
    const row = evidence($, $(node));
    if (typeof row.id !== "string" || !idPattern.test(row.id)) continue;
    groups.set(row.id, [...(groups.get(row.id) || []), row]);
  }
  const deals = [];
  let conflicted = 0;
  for (const rows of groups.values()) {
    // Missing fields on one occurrence are not enough to prove that two different offers are interchangeable.
    const fingerprints = new Set(rows.map(row => JSON.stringify({...row, urls: row.urls.map(url => ebayItemUrl(url, row.id))})));
    if (fingerprints.size > 1) { conflicted++; continue; }
    const deal = convert(rows[0]);
    if (deal) deals.push(deal);
  }
  if (!deals.length) throw new Error("eBay returned no unambiguous featured listings");
  return {deals, withdraw: [], snapshot: false, observed: tiles.length, uniqueObserved: groups.size, skipped: groups.size - deals.length, conflicted,
    message: `Featured eBay listings only · ${deals.length} accepted from ${groups.size} observed listings · seller, options and checkout availability unverified`};
}
