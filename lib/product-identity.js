const ownValue = (value, key) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const property = Object.getOwnPropertyDescriptor(value, key);
  return property && Object.hasOwn(property, 'value') ? property.value : undefined;
};

// Preserve supplied opaque IDs. Do not guess an offer/variant from display text,
// a selected color, a list of possible SKUs, the URL or a promotion identifier.
export function identityScalar(value, max = 200) {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? String(value) : undefined;
  return typeof value === 'string' && value.length > 0 && value.length <= max && /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value) ? value : undefined;
}

export function sourceProductIdentity(product, observedItemId) {
  const itemId = identityScalar(observedItemId, 40);
  if (itemId === undefined) return undefined;
  const identity = {itemId};
  for (const [key, max] of [['sellerId', 80], ['variantId', 200], ['offerId', 200]]) {
    const value = identityScalar(ownValue(product, key), max);
    if (value !== undefined) identity[key] = value;
  }
  return identity;
}

// A future writable collector accepting this shape should reject extras and
// malformed present values. Existing Best Buy's strict schema need not change.
export function validProductIdentity(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  if (!keys.includes('itemId') || keys.some(key => !['itemId', 'sellerId', 'variantId', 'offerId'].includes(key))) return false;
  return keys.every(key => {
    const id = ownValue(value, key);
    return typeof id === 'string' && identityScalar(id, key === 'itemId' ? 40 : key === 'sellerId' ? 80 : 200) === id;
  });
}
