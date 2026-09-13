export type CartIdentity = {sellerId?: string; variantId?: string; listingOfferId?: string; catalogListingId?: string};
const fields = ['sellerId', 'variantId', 'listingOfferId'] as const;

/** A known contradiction wins over missing identity on the same line. */
export function cartIdentityMatch(item: CartIdentity, offer: CartIdentity & {origin?: 'manual' | 'source'}): 'match' | 'unknown' | 'mismatch' {
  let unknown = false;
  for (const field of fields) {
    if (offer[field] === undefined) continue;
    if (item[field] === undefined) unknown = true;
    else if (item[field] !== offer[field]) return 'mismatch';
  }
  // Explicit manual estimates are not restricted to a saved observation.
  if (offer.origin !== 'manual' && (item.catalogListingId !== undefined || offer.catalogListingId !== undefined)) {
    if (item.catalogListingId === undefined || offer.catalogListingId === undefined) unknown = true;
    else if (item.catalogListingId !== offer.catalogListingId) return 'mismatch';
  }
  return unknown ? 'unknown' : 'match';
}

export function isCatalogListingId(value: unknown): value is string {
  return typeof value === 'string' && /^wm1_[a-f0-9]{64}$/.test(value);
}
