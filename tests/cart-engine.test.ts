import assert from 'node:assert/strict';
import test from 'node:test';
import { buildWalmartCartUrl, compareAddon, evaluateCart, type CartInput, type CartItem, type CartOffer, type Charges } from '../lib/cart-engine';

const NOW = '2026-09-13T12:00:00Z';
const zero = (): Charges => ({ shippingCents: 0, taxCents: 0, feesCents: 0, verified: true });
const item = (key = 'a', price: number | null = 1000, quantity = 1): CartItem => ({ key, title: `Item ${key}`, itemId: key === 'a' ? '123' : key === 'b' ? '456' : '789', quantity, unitPriceCents: price, priceVerified: true });
const offer = (id = 'coupon', changes: Partial<CartOffer> = {}): CartOffer => ({ id, title: id, kind: 'amount', mechanism: 'seller_code', amountCents: 200, scope: { kind: 'cart' }, channel: 'any', expiresAt: '2026-09-14T12:00:00Z', verified: true, sourceUrl: 'https://www.walmart.com/offer/official-example', ...changes });
const input = (items = [item()], offers: CartOffer[] = []): CartInput => ({ items, offers, now: NOW, shopper: { channel: 'shipping', beforeCharges: zero(), afterQuote: { ...zero(), immediateOfferIds: offers.filter(o => o.kind !== 'future_cash').map(o => o.id) } } });

test('No offers preserves exact cents and does not mutate inputs', () => {
  const data = input([item('a', 199, 3)]), saved = structuredClone(data);
  const result = evaluateCart(data);
  assert.equal(result.bestVerifiedPlan.payNowCents, 597);
  assert.equal(result.bestVerifiedPlan.certainty, 'verified_inputs');
  assert.deepEqual(data, saved);
});
test('An unknown item price remains null instead of zero', () => {
  const r = evaluateCart(input([item('a', null), item('b', 500)], [offer()]));
  assert.equal(r.subtotalCents, null); assert.equal(r.knownSubtotalCents, 500);
  assert.equal(r.bestVerifiedPlan.payNowCents, null); assert.equal(r.bestVerifiedPlan.discountCents, 0);
});
test('Unverified offer is only a potential estimate', () => {
  const r = evaluateCart(input(undefined, [offer('x', { verified: false })]));
  assert.equal(r.bestVerifiedPlan.discountCents, 0);
  assert.equal(r.offerAssessments[0].potentialSavingCents, 200);
  assert.equal(r.offerAssessments[0].status, 'needs_verification');
});
test('A verified flag does not substitute for a valid source or known expiry', () => {
  for (const changes of [{ sourceUrl: undefined }, { sourceUrl: 'javascript:alert(1)' }, { sourceUrl: 'https://x:p@walmart.com/a' }, { expiresAt: null }]) {
    const r = evaluateCart(input(undefined, [offer('x', changes)]));
    assert.equal(r.bestVerifiedPlan.discountCents, 0);
    assert.equal(r.offerAssessments[0].status, 'needs_verification');
  }
});
test('Expiry is exclusive at the current instant', () => {
  assert.equal(evaluateCart(input(undefined, [offer('x', { expiresAt: NOW })])).offerAssessments[0].status, 'ineligible');
});
test('Exact ID scope prevents title-based matching', () => {
  const r = evaluateCart(input(undefined, [offer('x', { scope: { kind: 'items', itemIds: ['456'] } })]));
  assert.equal(r.bestVerifiedPlan.discountCents, 0); assert.equal(r.offerAssessments[0].status, 'ineligible');
});
test('Known seller mismatch is excluded; unknown seller asks for verification', () => {
  const o = offer('x', { sellerId: 'seller1' });
  assert.equal(evaluateCart(input(undefined, [o])).offerAssessments[0].status, 'needs_verification');
  assert.equal(evaluateCart(input([{ ...item(), sellerId: 'seller2' }], [o])).offerAssessments[0].status, 'ineligible');
  assert.equal(evaluateCart(input([{ ...item(), sellerId: 'seller1' }], [o])).bestVerifiedPlan.discountCents, 200);
});
test('A matching seller with an unknown price needs price verification, not seller correction', () => {
  const r = evaluateCart(input([{ ...item('a', null), sellerId: 'seller1' }], [offer('x', { sellerId: 'seller1' })]));
  assert.equal(r.offerAssessments[0].status, 'needs_verification');
  assert.deepEqual(r.offerAssessments[0].requirements, ['Enter the eligible item prices.']);
  assert.equal(r.offerAssessments[0].potentialSavingCents, null);
  assert.equal(r.bestVerifiedPlan.discountCents, 0);
});
test('An unpriced foreign-seller line does not block a priced eligible-seller offer', () => {
  const r = evaluateCart(input([{ ...item(), sellerId: 'seller1' }, { ...item('b', null), sellerId: 'seller2' }], [offer('x', { sellerId: 'seller1' })]));
  assert.equal(r.offerAssessments[0].status, 'eligible');
  assert.deepEqual(r.offerAssessments[0].requirements, []);
  assert.equal(r.bestVerifiedPlan.discountCents, 200);
  assert.equal(r.bestVerifiedPlan.payNowCents, null);
});
test('Unknown-price lines from only foreign sellers remain explicitly ineligible', () => {
  const r = evaluateCart(input([{ ...item('a', null), sellerId: 'seller2' }], [offer('x', { sellerId: 'seller1' })]));
  assert.equal(r.offerAssessments[0].status, 'ineligible');
  assert.ok(r.offerAssessments[0].requirements.includes('The basket seller does not match this offer.'));
  assert.ok(!r.offerAssessments[0].requirements.includes('Enter the eligible item prices.'));
});
test('An unresolved seller with unknown price keeps both relevant verification requirements', () => {
  const r = evaluateCart(input([{ ...item(), sellerId: 'seller1' }, item('b', null)], [offer('x', { sellerId: 'seller1' })]));
  assert.equal(r.offerAssessments[0].status, 'needs_verification');
  assert.ok(r.offerAssessments[0].requirements.includes('Confirm the exact eligible seller.'));
  assert.ok(r.offerAssessments[0].requirements.includes('Enter the eligible item prices.'));
  assert.ok(!r.offerAssessments[0].requirements.includes('The basket seller does not match this offer.'));
});
test('Spend and quantity minimums exclude shipping, tax and fees', () => {
  const data = input([item('a', 1000)], [offer('x', { minimumSpendCents: 1100 })]);
  data.shopper.beforeCharges = { shippingCents: 1000, taxCents: 1000, feesCents: 1000 };
  assert.equal(evaluateCart(data).bestVerifiedPlan.discountCents, 0);
  assert.equal(evaluateCart(input([item()], [offer('x', { minimumQuantity: 2 })])).bestVerifiedPlan.discountCents, 0);
});
test('Channel and clip requirements are enforced', () => {
  assert.equal(evaluateCart(input(undefined, [offer('x', { channel: 'pickup' })])).offerAssessments[0].status, 'ineligible');
  const data = input(undefined, [offer('x', { requiresClip: true })]);
  assert.equal(evaluateCart(data).bestVerifiedPlan.discountCents, 0);
  data.shopper.clippedOfferIds = ['x']; assert.equal(evaluateCart(data).bestVerifiedPlan.discountCents, 200);
});
test('Cash needs account confirmation and preclaim even if optional flags are omitted', () => {
  const data = input(undefined, [offer('cash', { kind: 'future_cash', mechanism: 'manufacturer_cash', amountCents: 300 })]);
  assert.equal(evaluateCart(data).bestVerifiedPlan.futureCashCents, 0);
  data.shopper.clippedOfferIds = ['cash']; data.shopper.eligibleOfferIds = ['cash'];
  const r = evaluateCart(data); assert.equal(r.bestVerifiedPlan.futureCashCents, 300); assert.equal(r.bestVerifiedPlan.payNowCents, 1000);
});
test('Missing after-discount charge quote cannot reuse pre-discount tax and shipping', () => {
  const data = input(undefined, [offer()]); delete data.shopper.afterQuote;
  const r = evaluateCart(data); assert.equal(r.bestVerifiedPlan.merchandiseAfterCents, 800); assert.equal(r.bestVerifiedPlan.payNowCents, null);
});
test('An after quote for another offer set cannot be reused', () => {
  const data = input(undefined, [offer()]); data.shopper.afterQuote!.immediateOfferIds = ['different'];
  assert.equal(evaluateCart(data).bestVerifiedPlan.payNowCents, null);
});
test('Unknown fees survive even with known subtotal and tax', () => {
  const data = input(); data.shopper.beforeCharges.feesCents = null;
  assert.equal(evaluateCart(data).beforePayNowCents, null);
});
test('Manual prices or unverified fees produce an estimate', () => {
  assert.equal(evaluateCart(input([{ ...item(), priceVerified: false }])).bestVerifiedPlan.certainty, 'estimate');
  const data = input(); data.shopper.beforeCharges.verified = false;
  assert.equal(evaluateCart(data).bestVerifiedPlan.certainty, 'estimate');
});
test('No implicit stacking and unilateral permission is insufficient', () => {
  const a = offer('a', { amountCents: 200, allowedWith: ['b'] }), b = offer('b', { amountCents: 300 });
  assert.equal(evaluateCart(input(undefined, [a, b])).bestVerifiedPlan.discountCents, 300);
});
test('Overlapping discounts require explicit distinct stacking order', () => {
  const a = offer('a', { allowedWith: ['b'] }), b = offer('b', { allowedWith: ['a'] });
  assert.equal(evaluateCart(input(undefined, [a, b])).bestVerifiedPlan.discountCents, 200);
  a.applyOrder = 1; b.applyOrder = 2;
  assert.equal(evaluateCart(input(undefined, [a, b])).bestVerifiedPlan.discountCents, 400);
});
test('Sequential percent discount uses the remaining eligible amount and floors cents', () => {
  const a = offer('a', { amountCents: 101, allowedWith: ['b'], applyOrder: 1 });
  const b = offer('b', { kind: 'percent', percentBps: 1250, allowedWith: ['a'], applyOrder: 2 });
  const r = evaluateCart(input([item('a', 1000)], [a, b]));
  assert.equal(r.bestVerifiedPlan.discountCents, 213);
  assert.equal(r.bestVerifiedPlan.payNowCents, 787);
});
test('Savings caps, maximum quantity and lowest-priced eligible items are respected', () => {
  const o = offer('x', { kind: 'percent', percentBps: 5000, maximumEligibleQuantity: 1, maximumSavingCents: 120 });
  assert.equal(evaluateCart(input([item('a', 300), item('b', 1000)], [o])).bestVerifiedPlan.discountCents, 120);
});
test('Immediate discounts cannot exceed eligible merchandise or make totals negative', () => {
  assert.equal(evaluateCart(input([item('a', 99)], [offer('x', { amountCents: 10000 })])).bestVerifiedPlan.discountCents, 99);
});
test('Paper coupon is only in-store and capped to one eligible unit', () => {
  const o = offer('paper', { mechanism: 'paper_manufacturer', amountCents: 500, scope: { kind: 'items', itemIds: ['123'] } });
  const data = input([item('a', 200, 2)], [o]);
  assert.equal(evaluateCart(data).bestVerifiedPlan.discountCents, 0);
  data.shopper.channel = 'in_store'; assert.equal(evaluateCart(data).bestVerifiedPlan.discountCents, 200);
});
test('Paper and Cash cannot stack on the same item, even with mutual permission', () => {
  const p = offer('paper', { mechanism: 'paper_manufacturer', scope: { kind: 'items', itemIds: ['123'] }, allowedWith: ['cash'] });
  const c = offer('cash', { kind: 'future_cash', mechanism: 'other', amountCents: 999, allowedWith: ['paper'] });
  const data = input(undefined, [p, c]); data.shopper.channel = 'in_store';
  const r = evaluateCart(data); assert.equal(r.bestVerifiedPlan.discountCents, 200); assert.equal(r.bestVerifiedPlan.futureCashCents, 0);
});
test('Cash on a separate item can combine if explicitly permitted', () => {
  const p = offer('paper', { mechanism: 'paper_manufacturer', scope: { kind: 'items', itemIds: ['123'] }, allowedWith: ['cash'] });
  const c = offer('cash', { kind: 'future_cash', amountCents: 300, scope: { kind: 'items', itemIds: ['456'] }, allowedWith: ['paper'] });
  const data = input([item(), item('b')], [p, c]); data.shopper.channel = 'in_store';
  const r = evaluateCart(data); assert.equal(r.bestVerifiedPlan.discountCents, 200); assert.equal(r.bestVerifiedPlan.futureCashCents, 300);
});
test('Cannot apply more than five seller codes even with all permissions', () => {
  const ids = Array.from({ length: 10 }, (_, i) => `o${i}`);
  const offers = ids.map((id, i) => offer(id, { amountCents: 10, applyOrder: i, allowedWith: ids.filter(other => other !== id) }));
  const r = evaluateCart(input(undefined, offers));
  assert.equal(r.combinationsExamined, 1024); assert.equal(r.bestVerifiedPlan.discountCents, 50); assert.equal(r.bestVerifiedPlan.appliedOfferIds.length, 5);
});
test('Largest-remainder allocation conserves cents at high values', () => {
  const r = evaluateCart(input([item('a', 100_000_000, 99), item('b', 99_999_999, 99)], [offer('x', { amountCents: 99_999_999 })]));
  assert.equal(r.bestVerifiedPlan.allocations.reduce((sum, part) => sum + part.cents, 0), 99_999_999);
  assert.ok(r.bestVerifiedPlan.allocations.every(part => Number.isSafeInteger(part.cents) && part.cents >= 0));
});
test('Net-positive add-on includes added item cost and changed tax', () => {
  const base = input([item('a', 3100)]); base.shopper.beforeCharges.shippingCents = 699;
  const candidate = input([item('a', 3100), item('b', 400)]); candidate.shopper.beforeCharges.taxCents = 30;
  const r = compareAddon(base, candidate);
  assert.equal(r.addedMerchandiseCents, 400); assert.equal(r.netImmediateBenefitCents, 269); assert.equal(r.shouldRecommend, true);
});
test('A losing add-on is never recommended even if it earns future Cash', () => {
  const offers = [offer('cash', { kind: 'future_cash', amountCents: 2000, minimumSpendCents: 3900 })];
  const base = input([item('a', 3100)], offers); base.shopper.beforeCharges.shippingCents = 699;
  const candidate = input([item('a', 3100), item('b', 800)], offers);
  const r = compareAddon(base, candidate); assert.equal(r.netImmediateBenefitCents, -101); assert.equal(r.shouldRecommend, false); assert.equal(r.status, 'costs_more');
});
test('Unknown or unverified addon totals never become a recommendation', () => {
  const base = input([item('a', 3100)]); base.shopper.beforeCharges.shippingCents = 699;
  const candidate = input([item('a', 3100), item('b', 400)]); candidate.shopper.beforeCharges.taxCents = null;
  assert.equal(compareAddon(base, candidate).status, 'unknown_total');
  candidate.shopper.beforeCharges.taxCents = 0; candidate.items[1].priceVerified = false;
  assert.equal(compareAddon(base, candidate).status, 'needs_verification');
});
test('Removing/changing the original items invalidates addon comparison', () => {
  const r = compareAddon(input([item('a', 1000)]), input([item('b', 1)]));
  assert.equal(r.status, 'original_items_changed'); assert.equal(r.netImmediateBenefitCents, null);
});
test('Addon comparison cannot hide a newly introduced coupon or changed shopper context', () => {
  const base = input([item('a', 1000)]), candidate = input([item('a', 1000), item('b', 100)], [offer('x', { amountCents: 1000 })]);
  assert.equal(compareAddon(base, candidate).status, 'comparison_context_changed');
  candidate.offers = []; candidate.shopper.channel = 'pickup';
  assert.equal(compareAddon(base, candidate).netImmediateBenefitCents, null);
  candidate.shopper.channel = 'shipping'; candidate.shopper.contextKey = 'another-store';
  assert.equal(compareAddon(base, candidate).shouldRecommend, false);
});
test('Candidate can qualify for an existing minimum-spend offer through the addon', () => {
  const offers = [offer('x', { minimumSpendCents: 3500, amountCents: 1000 })];
  const base = input([item('a', 3100)], offers), candidate = input([item('a', 3100), item('b', 400)], offers);
  assert.equal(compareAddon(base, candidate).netImmediateBenefitCents, 600);
  assert.equal(compareAddon(base, candidate).shouldRecommend, true);
});
test('Zero and tax-reversed addon savings do not produce a recommendation', () => {
  const base = input([item('a', 3100)]); base.shopper.beforeCharges.shippingCents = 400;
  const candidate = input([item('a', 3100), item('b', 400)]);
  assert.equal(compareAddon(base, candidate).status, 'no_change');
  candidate.shopper.beforeCharges.taxCents = 1;
  assert.equal(compareAddon(base, candidate).status, 'costs_more');
});
test('Cart link is fixed-origin, bounded and carries only numeric IDs and quantities', () => {
  const url = new URL(buildWalmartCartUrl([{ itemId: '123', quantity: 2 }, { itemId: '456', quantity: 1 }, { itemId: '123', quantity: 3 }]));
  assert.equal(url.origin, 'https://www.walmart.com'); assert.equal(url.pathname, '/sc/cart/addToCart');
  assert.equal(url.searchParams.get('items'), '123_5,456_1'); assert.deepEqual([...url.searchParams.keys()], ['items']);
});
test('Malicious/ambiguous link IDs and excess quantities are rejected', () => {
  for (const id of ['0', '0123', '1&redirect=https://evil.test', '1_99', '1|99', '1,2', '1e3', '-1', '1.2', '123456789012345678901']) assert.throws(() => buildWalmartCartUrl([{ itemId: id, quantity: 1 }]));
  assert.throws(() => buildWalmartCartUrl([{ itemId: '1', quantity: 99 }, { itemId: '1', quantity: 1 }]));
  assert.throws(() => buildWalmartCartUrl([{ itemId: '1', quantity: 1.2 }]));
});
test('Bounded and malformed runtime inputs fail explicitly', () => {
  assert.throws(() => evaluateCart(input(Array.from({ length: 51 }, (_, i) => item(String(i))))));
  assert.throws(() => evaluateCart(input(undefined, Array.from({ length: 11 }, (_, i) => offer(String(i))))));
  assert.throws(() => evaluateCart(input([item('a', 0.5)])));
  assert.throws(() => evaluateCart(input([item('a', -1)])));
  assert.throws(() => evaluateCart(input([item('a', Number.NaN)])));
  assert.throws(() => evaluateCart(input([item(), item()])));
  assert.throws(() => evaluateCart(input(undefined, [offer(), offer()])));
  assert.throws(() => evaluateCart({ ...input(), now: '2026-09-13' }));
  assert.throws(() => evaluateCart(input(undefined, [offer('x', { mechanism: 'paper_manufacturer' })])));
  assert.throws(() => evaluateCart(input(Array.from({ length: 6 }, (_, i) => item(String(i), 100, 99)))));
});
