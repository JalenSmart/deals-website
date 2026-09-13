// Must remain byte-for-byte aligned with price_history_input_v1 JSON tuple.
export function historySeriesKey(deal) {
  if (!deal || typeof deal !== 'object') return null;
  const text = (value, max, required = false) => {
    if (value == null) return required ? undefined : null;
    if (typeof value !== 'string') return undefined;
    const trimmed = value.trim();
    if (!trimmed) return required ? undefined : null;
    return trimmed.length <= max ? trimmed : undefined;
  };
  const identity = deal.productIdentity ?? {};
  const location = deal.sourceLocation ?? {};
  const source = text(deal.source, 40, true), retailer = text(deal.retailerId, 40, true);
  const id = text(deal.id, 200, true), url = text(deal.url, 2048, true);
  const currency = text(deal.currency, 3, true), condition = text(deal.condition, 40, true);
  if (id !== deal.id || currency !== 'USD' || !['new','used','open-box','refurbished','unknown'].includes(condition)) return null;
  if (deal.membershipRequired != null && typeof deal.membershipRequired !== 'boolean') return null;
  const state = text(location.state, 120), fallback = text(location.stateOrProvinceCode, 120);
  // Both present input types must be valid, matching the SQL view's validation.
  if (state === undefined || fallback === undefined) return null;
  const tuple = [1, source, retailer, id, url, currency, condition,
    deal.membershipRequired ?? null, text(deal.priceContext, 80),
    text(identity.itemId, 200), text(identity.sellerId, 200), text(identity.variantId, 200), text(identity.offerId, 200),
    text(location.storeId, 200), text(location.postalCode, 40), text(location.city, 120), state ?? fallback];
  if (tuple.some(value => value === undefined)) return null;
  const key = JSON.stringify(tuple);
  return key.length <= 8192 ? key : null;
}
