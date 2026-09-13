export type CartIdentity = {sellerId?: string; variantId?: string; listingOfferId?: string};
const fields = ['sellerId', 'variantId', 'listingOfferId'] as const;

/** A known contradiction wins over missing identity on the same line. */
export function cartIdentityMatch(item: CartIdentity, offer: CartIdentity): 'match' | 'unknown' | 'mismatch' {
  let unknown = false;
  for (const field of fields) {
    if (offer[field] === undefined) continue;
    if (item[field] === undefined) unknown = true;
    else if (item[field] !== offer[field]) return 'mismatch';
  }
  return unknown ? 'unknown' : 'match';
}
