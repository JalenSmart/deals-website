import {normalizePriceConditions,priceConditionNotes,type CartPriceConditions} from './cart-price-conditions';
import {cartIdentityMatch,isCatalogListingId} from './cart-identity';
export type Channel = 'shipping' | 'pickup' | 'delivery' | 'in_store';
export type CartItem = {
  key: string; title: string; itemId?: string; quantity: number;
  unitPriceCents: number | null; priceVerified?: boolean; priceConditions?:CartPriceConditions;
  sellerId?: string; variantId?: string; listingOfferId?: string; catalogListingId?: string;
};
export type CartOffer = {
  id: string; title: string;
  origin?: 'manual' | 'source'; catalogListingId?: string; validUntil?: number;
  kind: 'amount' | 'percent' | 'future_cash';
  mechanism: 'seller_code' | 'paper_manufacturer' | 'manufacturer_cash' | 'other';
  scope: { kind: 'cart' } | { kind: 'items'; itemIds: string[] };
  amountCents?: number; percentBps?: number;
  minimumSpendCents?: number; minimumQuantity?: number;
  maximumSavingCents?: number; maximumEligibleQuantity?: number;
  channel: Channel | 'any'; sellerId?: string; variantId?: string; listingOfferId?: string;
  requiresClip?: boolean; requiresAccountEligibility?: boolean;
  expiresAt: string | null;
  verified: boolean; sourceUrl?: string;
  allowedWith?: string[];
  // Required, distinct order values before overlapping immediate offers can combine.
  applyOrder?: number;
};
export type Charges = {
  shippingCents: number | null; taxCents: number | null; feesCents: number | null;
  verified?: boolean;
};
export type Shopper = {
  channel: Channel;
  // Optional opaque location/fulfillment context; never sent in the cart URL.
  contextKey?: string;
  clippedOfferIds?: string[];
  eligibleOfferIds?: string[];
  beforeCharges: Charges;
  // Quote must describe precisely the chosen immediate-offer set.
  afterQuote?: Charges & { immediateOfferIds: string[] };
};
export type CartInput = { items: CartItem[]; offers: CartOffer[]; shopper: Shopper; now: string };
export type OfferAssessment = {
  id: string; status: 'eligible' | 'needs_verification' | 'ineligible';
  requirements: string[]; potentialSavingCents: number | null;
  kind: CartOffer['kind'];
};
export type CartPlan = {
  appliedOfferIds: string[]; immediateOfferIds: string[];
  discountCents: number; futureCashCents: number;
  allocations: { offerId: string; itemKey: string; cents: number }[];
  merchandiseAfterCents: number | null;
  payNowCents: number | null;
  charges: Charges;
  certainty: 'verified_inputs' | 'estimate' | 'incomplete';
};
export type CartResult = {
  subtotalCents: number | null; knownSubtotalCents: number;
  beforePayNowCents: number | null; beforeCertainty: CartPlan['certainty'];
  bestVerifiedPlan: CartPlan;
  offerAssessments: OfferAssessment[];
  combinationsExamined: number;
  notes: string[];
};

const CHANNELS = ['shipping', 'pickup', 'delivery', 'in_store'];
const MAX_MONEY = 100_000_000;
const fail = (message: string): never => { throw new TypeError(message); };
function integer(value: unknown, min: number, max: number, label: string): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max) fail(label);
}
function text(value: unknown, label: string, max = 300): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f]/.test(value)) fail(label);
}
function unique(values: string[]) { return new Set(values).size === values.length; }
function money(value: unknown, label: string, nullable = false) {
  if (nullable && value === null) return;
  integer(value, 0, MAX_MONEY, label);
}
function stringList(value: unknown, max: number, label: string): asserts value is string[] {
  if (!Array.isArray(value) || value.length > max) fail(label);
  for (const id of value as unknown[]) text(id, label);
  if (!unique(value as string[])) fail(label);
}
function validSource(value?: string) {
  if (!value || value.length > 2048) return false;
  try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password && !u.port && !!u.hostname; }
  catch { return false; }
}
function chargeCheck(q: Charges) {
  if (!q || typeof q !== 'object') fail('Charges are required; use null for unknown amounts.');
  for (const key of ['shippingCents', 'taxCents', 'feesCents'] as const) money(q[key], `Invalid ${key}`, true);
  if (q.verified !== undefined && typeof q.verified !== 'boolean') fail('Invalid charge verification');
}
function validate(input: CartInput) {
  if (!input || !Array.isArray(input.items) || input.items.length > 50 || !Array.isArray(input.offers) || input.offers.length > 10) fail('Maximum 50 items and 10 offers.');
  text(input.now, 'Explicit calculation time required');
  const now = Date.parse(input.now);
  if (!Number.isFinite(now) || !/T.*(?:Z|[+-]\d\d:\d\d)$/.test(input.now)) fail('Time must be an ISO timestamp with timezone.');
  if (!input.shopper || !CHANNELS.includes(input.shopper.channel)) fail('Invalid shopper channel');
  if (input.shopper.contextKey !== undefined) text(input.shopper.contextKey, 'Invalid shopper context');
  chargeCheck(input.shopper.beforeCharges);
  if (input.shopper.afterQuote) {
    chargeCheck(input.shopper.afterQuote);
    stringList(input.shopper.afterQuote.immediateOfferIds, 10, 'Invalid quote offer IDs');
  }
  for (const list of [input.shopper.clippedOfferIds, input.shopper.eligibleOfferIds]) if (list !== undefined) stringList(list, 10, 'Invalid shopper offer IDs');
  for (const item of input.items) {
    text(item.key, 'Item key required'); text(item.title, 'Item title required', 500);
    if (item.itemId !== undefined && (typeof item.itemId !== 'string' || !/^[1-9]\d{0,19}$/.test(item.itemId))) fail('Invalid numeric Walmart item ID');
    for (const field of ['sellerId','variantId','listingOfferId'] as const) if (item[field] !== undefined) text(item[field], `Invalid item ${field}`);
    if (item.catalogListingId !== undefined && !isCatalogListingId(item.catalogListingId)) fail('Invalid catalog listing scope');
    integer(item.quantity, 1, 99, 'Quantity must be 1–99');
    money(item.unitPriceCents, 'Price must be integer cents or null', true);
    normalizePriceConditions(item.priceConditions);
    if (item.priceVerified !== undefined && typeof item.priceVerified !== 'boolean') fail('Invalid price verification');
  }
  if (!unique(input.items.map(x => x.key))) fail('Duplicate item keys');
  if (input.items.reduce((sum, item) => sum + item.quantity, 0) > 500) fail('Maximum 500 total units per planning basket.');
  if (!unique(input.offers.map(x => x.id))) fail('Duplicate offer IDs');
  for (const offer of input.offers) {
    text(offer.id, 'Offer ID required'); text(offer.title, 'Offer title required', 500);
    if (!['amount', 'percent', 'future_cash'].includes(offer.kind)) fail('Invalid offer kind');
    if (!['seller_code', 'paper_manufacturer', 'manufacturer_cash', 'other'].includes(offer.mechanism)) fail('Invalid offer mechanism');
    if (offer.mechanism === 'manufacturer_cash' && offer.kind !== 'future_cash') fail('Manufacturer Cash must be future credit');
    if (offer.kind === 'future_cash' && offer.mechanism === 'paper_manufacturer') fail('Paper coupons cannot award future Cash');
    if (offer.kind === 'percent') integer(offer.percentBps, 1, 10_000, 'Percentage must be 1–10000 basis points');
    else integer(offer.amountCents, 1, MAX_MONEY, 'Offer amount must be positive integer cents');
    if (!offer.scope || !['cart', 'items'].includes(offer.scope.kind)) fail('Offer scope required');
    if (offer.scope.kind === 'items') {
      stringList(offer.scope.itemIds, 50, 'Invalid eligible item IDs');
      if (!offer.scope.itemIds.length || offer.scope.itemIds.some(id => !/^[1-9]\d{0,19}$/.test(id))) fail('Exact numeric eligible item IDs required');
    }
    if (offer.mechanism === 'paper_manufacturer' && (offer.scope.kind !== 'items' || offer.kind !== 'amount' || (offer.minimumQuantity ?? 1) !== 1 || (offer.maximumEligibleQuantity ?? 1) !== 1)) fail('Paper engine supports one exact-item, fixed-value coupon redemption per offer only.');
    if (!CHANNELS.includes(offer.channel) && offer.channel !== 'any') fail('Invalid offer channel');
    if (offer.catalogListingId !== undefined && !isCatalogListingId(offer.catalogListingId)) fail('Invalid catalog listing scope');
    if (offer.origin !== undefined && !['manual','source'].includes(offer.origin)) fail('Invalid offer origin');
    if (offer.validUntil !== undefined) integer(offer.validUntil, 1, 8_640_000_000_000_000, 'Invalid offer evidence deadline');
    if (typeof offer.verified !== 'boolean') fail('Offer verification required');
    for (const flag of [offer.requiresClip, offer.requiresAccountEligibility]) if (flag !== undefined && typeof flag !== 'boolean') fail('Invalid eligibility flag');
    if (offer.expiresAt !== null && (typeof offer.expiresAt !== 'string' || !Number.isFinite(Date.parse(offer.expiresAt)) || !/T.*(?:Z|[+-]\d\d:\d\d)$/.test(offer.expiresAt))) fail('Invalid offer expiry');
    if (offer.sourceUrl !== undefined && (typeof offer.sourceUrl !== 'string' || offer.sourceUrl.length > 2048)) fail('Invalid source URL');
    for (const field of ['sellerId','variantId','listingOfferId'] as const) if (offer[field] !== undefined) text(offer[field], `Invalid offer ${field}`);
    for (const key of ['minimumSpendCents', 'maximumSavingCents'] as const) if (offer[key] !== undefined) money(offer[key], `Invalid ${key}`);
    for (const key of ['minimumQuantity', 'maximumEligibleQuantity'] as const) if (offer[key] !== undefined) integer(offer[key], 1, 4950, `Invalid ${key}`);
    if (offer.allowedWith !== undefined) stringList(offer.allowedWith, 9, 'Invalid combination list');
    if (offer.applyOrder !== undefined) integer(offer.applyOrder, 0, 100, 'Invalid apply order');
  }
  return now;
}

type Unit = { itemKey: string; itemId?: string; sellerId?: string; variantId?: string; listingOfferId?: string; catalogListingId?: string; cents: number; index: number };
function eligibleUnits(offer: CartOffer, units: Unit[]) {
  return units.filter(unit => (offer.scope.kind === 'cart' || (!!unit.itemId && offer.scope.itemIds.includes(unit.itemId))) && cartIdentityMatch(unit, offer) === 'match');
}
function cappedUnits(offer: CartOffer, units: Unit[]) {
  const cap = offer.mechanism === 'paper_manufacturer' ? 1 : (offer.maximumEligibleQuantity ?? units.length);
  return [...units].sort((a, b) => a.cents - b.cents || a.index - b.index).slice(0, cap);
}
function reward(offer: CartOffer, baseCents: number) {
  const raw = offer.kind === 'percent' ? Math.floor(baseCents * offer.percentBps! / 10_000) : offer.amountCents!;
  return Math.min(raw, offer.maximumSavingCents ?? MAX_MONEY, offer.kind === 'future_cash' ? MAX_MONEY : baseCents);
}
function assessment(offer: CartOffer, units: Unit[], input: CartInput, now: number): OfferAssessment {
  const reasons: string[] = [], missing: string[] = [];
  const eligible = eligibleUnits(offer, units);
  const matchingLines = input.items.filter(item => offer.scope.kind === 'cart' || (!!item.itemId && offer.scope.itemIds.includes(item.itemId)));
  const identityCandidateLines = matchingLines.filter(item => cartIdentityMatch(item, offer) !== 'mismatch');
  const incomplete = identityCandidateLines.some(item => item.unitPriceCents === null);
  const unknownIdentity = identityCandidateLines.some(item => cartIdentityMatch(item, offer) === 'unknown');
  if (offer.channel !== 'any' && offer.channel !== input.shopper.channel) reasons.push('Offer uses a different fulfillment channel.');
  if (offer.mechanism === 'paper_manufacturer' && input.shopper.channel !== 'in_store') reasons.push('Paper manufacturer coupons are in-store only.');
  if (offer.expiresAt !== null && Date.parse(offer.expiresAt) <= now) reasons.push('Offer has expired.');
  if (offer.validUntil !== undefined && offer.validUntil <= now) reasons.push('The saved offer evidence has expired.');
  if (offer.origin !== 'manual' && identityCandidateLines.some(item => item.catalogListingId === undefined && offer.catalogListingId !== undefined || item.catalogListingId !== undefined && offer.catalogListingId === undefined)) missing.push('Confirm the exact saved catalog listing for this offer.');
  if (!matchingLines.length) reasons.push('No exact eligible items in the basket.');
  for (const [field,label] of [['sellerId','seller'],['variantId','variant'],['listingOfferId','listing offer']] as const) {
    if (offer[field] !== undefined && identityCandidateLines.some(item => item[field] === undefined)) missing.push(`Confirm the exact eligible ${label}.`);
  }
  if (matchingLines.length && !identityCandidateLines.length) {
    const conflict = (['sellerId','variantId','listingOfferId','catalogListingId'] as const).find(field => offer[field] !== undefined && matchingLines.every(item => item[field] !== undefined && item[field] !== offer[field]));
    const label = conflict === 'sellerId' ? 'seller' : conflict === 'variantId' ? 'variant' : conflict === 'listingOfferId' ? 'listing offer' : conflict === 'catalogListingId' ? 'saved catalog listing' : 'seller, variant or listing offer';
    reasons.push(`The basket ${label} does not match this offer.`);
  }
  if (incomplete) missing.push('Enter the eligible item prices.');
  if (!incomplete && !unknownIdentity && eligible.length < (offer.minimumQuantity ?? 1)) reasons.push('Eligible quantity is below the offer minimum.');
  const subtotal = eligible.reduce((total, unit) => total + unit.cents, 0);
  if (!incomplete && !unknownIdentity && subtotal < (offer.minimumSpendCents ?? 0)) reasons.push('Eligible merchandise is below the offer minimum; fees and tax do not count.');
  if (!offer.verified) missing.push('Verify the offer and its exact rules.');
  if (!validSource(offer.sourceUrl)) missing.push('Supply a valid HTTPS offer source.');
  if (offer.expiresAt === null) missing.push('Confirm an offer expiry.');
  if (offer.requiresClip && !input.shopper.clippedOfferIds?.includes(offer.id)) missing.push('Claim this offer before purchase.');
  if (offer.requiresAccountEligibility && !input.shopper.eligibleOfferIds?.includes(offer.id)) missing.push('Confirm account eligibility.');
  if (offer.mechanism === 'manufacturer_cash' && !input.shopper.eligibleOfferIds?.includes(offer.id)) missing.push('Confirm this account can earn the manufacturer offer.');
  if (offer.mechanism === 'manufacturer_cash' && !input.shopper.clippedOfferIds?.includes(offer.id)) missing.push('Claim the manufacturer offer before purchase.');
  return { id: offer.id, kind: offer.kind, status: reasons.length ? 'ineligible' : missing.length ? 'needs_verification' : 'eligible', requirements: [...new Set([...reasons, ...missing])], potentialSavingCents: reasons.length || incomplete || unknownIdentity ? null : reward(offer, cappedUnits(offer, eligible).reduce((total, unit) => total + unit.cents, 0)) };
}
function overlap(a: CartOffer, b: CartOffer, units: Unit[]) {
  const left = new Set(eligibleUnits(a, units).map(unit => unit.index));
  return eligibleUnits(b, units).some(unit => left.has(unit.index));
}
function compatible(a: CartOffer, b: CartOffer, units: Unit[]) {
  if (!a.allowedWith?.includes(b.id) || !b.allowedWith?.includes(a.id)) return false;
  const shared = overlap(a, b, units);
  if (shared && ((a.mechanism === 'paper_manufacturer' && b.kind === 'future_cash') || (b.mechanism === 'paper_manufacturer' && a.kind === 'future_cash'))) return false;
  if (shared && a.mechanism === 'paper_manufacturer' && b.mechanism === 'paper_manufacturer') return false;
  if (shared && a.kind !== 'future_cash' && b.kind !== 'future_cash' && (a.applyOrder === undefined || b.applyOrder === undefined || a.applyOrder === b.applyOrder)) return false;
  return true;
}
function sameIds(a: string[], b: string[]) { return a.length === b.length && a.every(id => b.includes(id)); }
function total(merchandise: number | null, charges: Charges) {
  return merchandise === null || charges.shippingCents === null || charges.taxCents === null || charges.feesCents === null ? null : merchandise + charges.shippingCents + charges.taxCents + charges.feesCents;
}
function certainty(payNow: number | null, pricesVerified: boolean, charges: Charges): CartPlan['certainty'] {
  return payNow === null ? 'incomplete' : pricesVerified && charges.verified === true ? 'verified_inputs' : 'estimate';
}

export function evaluateCart(input: CartInput): CartResult {
  const now = validate(input), units: Unit[] = [];
  for (const item of input.items) if (item.unitPriceCents !== null) for (let i = 0; i < item.quantity; i++) units.push({ itemKey: item.key, itemId: item.itemId, sellerId: item.sellerId, variantId: item.variantId, listingOfferId: item.listingOfferId, catalogListingId: item.catalogListingId, cents: item.unitPriceCents, index: units.length });
  const knownSubtotalCents = units.reduce((sum, unit) => sum + unit.cents, 0);
  const subtotalCents = input.items.some(item => item.unitPriceCents === null) ? null : knownSubtotalCents;
  const assessments = input.offers.map(offer => assessment(offer, units, input, now));
  const candidates = input.offers.filter(offer => assessments.find(item => item.id === offer.id)!.status === 'eligible');
  let best = { ids: [] as string[], immediateIds: [] as string[], discount: 0, cash: 0, allocations: [] as CartPlan['allocations'] };
  const examined = 2 ** candidates.length;
  for (let mask = 1; mask < examined; mask++) {
    const chosen = candidates.filter((_, index) => (mask & (1 << index)) !== 0);
    if (chosen.filter(offer => offer.mechanism === 'seller_code').length > 5) continue;
    if (chosen.some((a, i) => chosen.slice(i + 1).some(b => !compatible(a, b, units)))) continue;
    const remaining = units.map(unit => unit.cents);
    const allocations: CartPlan['allocations'] = [];
    let discount = 0, cash = 0;
    chosen.sort((a, b) => (a.applyOrder ?? 0) - (b.applyOrder ?? 0) || a.id.localeCompare(b.id));
    for (const offer of chosen) {
      const selected = cappedUnits(offer, eligibleUnits(offer, units));
      if (offer.kind === 'future_cash') { cash += reward(offer, selected.reduce((sum, unit) => sum + unit.cents, 0)); continue; }
      const base = selected.reduce((sum, unit) => sum + remaining[unit.index], 0);
      const amount = reward(offer, base);
      discount += amount;
      // Largest-remainder proportional allocation conserves cents without over-discounting a unit.
      const splits = selected.map(unit => { const numerator = BigInt(amount) * BigInt(remaining[unit.index]); return { unit, cents: base ? Number(numerator / BigInt(base)) : 0, remainder: base ? numerator % BigInt(base) : 0n }; });
      let leftover = amount - splits.reduce((sum, part) => sum + part.cents, 0);
      splits.sort((a, b) => a.remainder === b.remainder ? a.unit.index - b.unit.index : a.remainder > b.remainder ? -1 : 1);
      for (const part of splits) {
        if (leftover > 0) { part.cents++; leftover--; }
        remaining[part.unit.index] -= part.cents;
        if (part.cents) allocations.push({ offerId: offer.id, itemKey: part.unit.itemKey, cents: part.cents });
      }
    }
    if (discount > best.discount || (discount === best.discount && cash > best.cash)) best = { ids: chosen.map(offer => offer.id), immediateIds: chosen.filter(offer => offer.kind !== 'future_cash').map(offer => offer.id), discount, cash, allocations };
  }
  const unknownCharges: Charges = { shippingCents: null, taxCents: null, feesCents: null, verified: false };
  const quote = input.shopper.afterQuote;
  const afterCharges = best.immediateIds.length === 0 ? input.shopper.beforeCharges : quote && sameIds(best.immediateIds, quote.immediateOfferIds) ? quote : unknownCharges;
  const merchandiseAfterCents = subtotalCents === null ? null : subtotalCents - best.discount;
  const pricesVerified = input.items.every(item => item.priceVerified === true);
  const payNowCents = total(merchandiseAfterCents, afterCharges);
  const beforePayNowCents = total(subtotalCents, input.shopper.beforeCharges);
  return {
    subtotalCents, knownSubtotalCents, beforePayNowCents,
    beforeCertainty: certainty(beforePayNowCents, pricesVerified, input.shopper.beforeCharges),
    bestVerifiedPlan: { appliedOfferIds: best.ids, immediateOfferIds: best.immediateIds, discountCents: best.discount, futureCashCents: best.cash, allocations: best.allocations, merchandiseAfterCents, payNowCents, charges: { ...afterCharges }, certainty: certainty(payNowCents, pricesVerified, afterCharges) },
    offerAssessments: assessments, combinationsExamined: examined,
    notes: [
      ...new Set(input.items.flatMap(item=>priceConditionNotes(item.priceConditions))),
      'Calculated from supplied facts; this is not a live Walmart checkout or a guaranteed price.',
      'Selection maximizes merchandise discounts, then future Cash, among supported combinations; it does not prove a globally lowest checkout total.',
      'Percent discounts round down once per offer on remaining eligible merchandise. Minimums use original eligible merchandise; verify these rules before marking an offer verified.',
      'Future Cash is separate from pay-now. Existing Cash balances are payment instruments, not new savings.',
      'Use one fulfillment channel per calculation. Paper offers support one fixed-value coupon redemption per entry; BOGO and other complex mechanics need a separate supported rule.',
    ],
  };
}

export function compareAddon(baseline: CartInput, candidate: CartInput) {
  const before = evaluateCart(baseline), after = evaluateCart(candidate);
  type QuotedChoice = {
    kind: 'no_offers' | 'selected_offers'; payNowCents: number;
    certainty: CartPlan['certainty']; appliedOfferIds: string[];
    immediateOfferIds: string[]; futureCashCents: number;
  };
  const chooseQuote = (result: CartResult): QuotedChoice | null => {
    const choices: QuotedChoice[] = [];
    if (result.beforePayNowCents !== null) choices.push({
      kind: 'no_offers', payNowCents: result.beforePayNowCents, certainty: result.beforeCertainty,
      appliedOfferIds: [], immediateOfferIds: [], futureCashCents: 0,
    });
    const plan = result.bestVerifiedPlan;
    if (plan.payNowCents !== null) choices.push({
      kind: 'selected_offers', payNowCents: plan.payNowCents, certainty: plan.certainty,
      appliedOfferIds: [...plan.appliedOfferIds], immediateOfferIds: [...plan.immediateOfferIds], futureCashCents: plan.futureCashCents,
    });
    choices.sort((a, b) => a.payNowCents - b.payNowCents ||
      Number(b.certainty === 'verified_inputs') - Number(a.certainty === 'verified_inputs') ||
      b.futureCashCents - a.futureCashCents);
    return choices[0] ?? null;
  };
  const baselineQuote = chooseQuote(before), candidateQuote = chooseQuote(after);
  // An unquoted baseline alternative could be cheaper; don't sell an add-on against it.
  // A quoted candidate remains feasible even when another candidate option is unquoted.
  const baselineHasUnquotedAlternative = before.beforePayNowCents === null || before.bestVerifiedPlan.payNowCents === null;
  const additions = candidate.items.filter(item => !baseline.items.some(original => original.key === item.key));
  const unchanged = baseline.items.every(original => {
    const match = candidate.items.find(item => item.key === original.key);
    return match && match.itemId === original.itemId && match.sellerId === original.sellerId && match.variantId === original.variantId && match.listingOfferId === original.listingOfferId && match.catalogListingId === original.catalogListingId && match.quantity === original.quantity && match.unitPriceCents === original.unitPriceCents && JSON.stringify(normalizePriceConditions(match.priceConditions)??null)===JSON.stringify(normalizePriceConditions(original.priceConditions)??null);
  });
  const canonical = (value: unknown): string => {
    if (Array.isArray(value)) return `[${value.map(canonical).sort().join(',')}]`;
    if (value && typeof value === 'object') return `{${Object.entries(value).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(',')}}`;
    return JSON.stringify(value);
  };
  const sameContext = baseline.shopper.channel === candidate.shopper.channel && baseline.shopper.contextKey === candidate.shopper.contextKey && baseline.now === candidate.now && canonical(baseline.offers) === canonical(candidate.offers) && canonical(baseline.shopper.clippedOfferIds ?? []) === canonical(candidate.shopper.clippedOfferIds ?? []) && canonical(baseline.shopper.eligibleOfferIds ?? []) === canonical(candidate.shopper.eligibleOfferIds ?? []);
  const quoted = baselineQuote !== null && candidateQuote !== null && !baselineHasUnquotedAlternative;
  const netImmediateBenefitCents = unchanged && sameContext && quoted ? baselineQuote!.payNowCents - candidateQuote!.payNowCents : null;
  const verified = baselineQuote?.certainty === 'verified_inputs' && candidateQuote?.certainty === 'verified_inputs';
  const positive = netImmediateBenefitCents !== null && netImmediateBenefitCents > 0;
  const shouldRecommend = unchanged && sameContext && additions.length > 0 && verified && positive;
  return {
    baseline: before, candidate: after, baselineQuote, candidateQuote, baselineHasUnquotedAlternative,
    addedMerchandiseCents: additions.some(item => item.unitPriceCents === null) ? null : additions.reduce((sum, item) => sum + item.unitPriceCents! * item.quantity, 0),
    netImmediateBenefitCents,
    shouldRecommend,
    status: !unchanged ? 'original_items_changed' : !sameContext ? 'comparison_context_changed' : !additions.length ? 'no_addon' : !quoted ? 'unknown_total' : !verified ? 'needs_verification' : positive ? 'saves_money' : netImmediateBenefitCents === 0 ? 'no_change' : 'costs_more',
    futureCashDifferenceCents: quoted && unchanged && sameContext ? candidateQuote!.futureCashCents - baselineQuote!.futureCashCents : null,
  };
}

export function buildWalmartCartUrl(items: { itemId: string; quantity: number }[]): string {
  if (!Array.isArray(items) || !items.length || items.length > 50) fail('Use 1–50 cart items.');
  const quantities = new Map<string, number>();
  for (const item of items) {
    if (!item || typeof item.itemId !== 'string' || !/^[1-9]\d{0,19}$/.test(item.itemId)) fail('Cart links require positive numeric item IDs.');
    integer(item.quantity, 1, 99, 'Quantity must be 1–99');
    const quantity = (quantities.get(item.itemId) ?? 0) + item.quantity;
    if (quantity > 99) fail('Combined quantity per item cannot exceed 99.');
    quantities.set(item.itemId, quantity);
  }
  const url = new URL('https://www.walmart.com/sc/cart/addToCart');
  url.searchParams.set('items', [...quantities].map(([id, quantity]) => `${id}_${quantity}`).join(','));
  return url.href;
}
