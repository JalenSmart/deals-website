import test from 'node:test';
import assert from 'node:assert/strict';
import {compareAddon, type CartInput, type CartOffer, type Charges} from '../lib/cart-engine';

const charges = (shippingCents: number | null, verified = true): Charges => ({shippingCents, taxCents: 0, feesCents: 0, verified});
const coupon = (): CartOffer => ({id: 'coupon', title: 'Known coupon', kind: 'amount', mechanism: 'seller_code', amountCents: 200, scope: {kind: 'cart'}, channel: 'any', verified: true, sourceUrl: 'https://www.walmart.com/offer/fixture', expiresAt: '2026-09-14T12:00:00Z'});
function pair(baseBefore: number | null = 0, baseAfter: number | null = 500, candidateBefore: number | null = 0, candidateAfter: number | null = 200) {
  const baseline: CartInput = {now: '2026-09-13T12:00:00Z', items: [{key: 'original', title: 'Original item', itemId: '123', sellerId: 'seller', quantity: 1, unitPriceCents: 1000, priceVerified: true}], offers: [coupon()], shopper: {channel: 'shipping', contextKey: 'same-store-and-fulfillment', beforeCharges: charges(baseBefore), afterQuote: {...charges(baseAfter), immediateOfferIds: ['coupon']}}};
  const candidate: CartInput = structuredClone(baseline);
  candidate.items.push({key: 'addition', title: 'Added item', itemId: '456', sellerId: 'seller', quantity: 1, unitPriceCents: 100, priceVerified: true});
  candidate.shopper.beforeCharges = charges(candidateBefore);
  candidate.shopper.afterQuote = {...charges(candidateAfter), immediateOfferIds: ['coupon']};
  return {baseline, candidate};
}

test('a known $10 baseline beats the coupon-max $13 baseline', () => {
  const {baseline, candidate} = pair();
  const result = compareAddon(baseline, candidate);
  assert.equal(result.netImmediateBenefitCents, -100);
  assert.equal(result.shouldRecommend, false);
  assert.equal(result.status, 'costs_more');
});
test('candidate also chooses its lower known no-offer total', () => {
  const {baseline, candidate} = pair(600, 500, 0, 500);
  const result = compareAddon(baseline, candidate);
  assert.equal(result.netImmediateBenefitCents, 200); // $13 baseline vs $11 candidate, not $14 coupon-max.
  assert.equal(result.shouldRecommend, true);
});
test('a cheaper baseline estimate never inherits rejected coupon verification', () => {
  const {baseline, candidate} = pair(0, 500, 0, 0);
  baseline.shopper.beforeCharges.verified = false;
  const result = compareAddon(baseline, candidate);
  assert.equal(result.netImmediateBenefitCents, 100);
  assert.equal(result.shouldRecommend, false);
  assert.equal(result.status, 'needs_verification');
});
test('a cheaper candidate estimate never inherits another candidate quote verification', () => {
  const {baseline, candidate} = pair(500, 500, 0, 300);
  candidate.shopper.beforeCharges.verified = false;
  const result = compareAddon(baseline, candidate);
  assert.equal(result.netImmediateBenefitCents, 200);
  assert.equal(result.shouldRecommend, false);
  assert.equal(result.status, 'needs_verification');
});
test('equal baseline totals prefer verified certainty', () => {
  const {baseline, candidate} = pair(300, 500, 0, 200);
  baseline.shopper.afterQuote!.verified = false;
  const result = compareAddon(baseline, candidate);
  assert.equal(result.netImmediateBenefitCents, 200);
  assert.equal(result.shouldRecommend, true);
});
test('a competing unknown baseline quote prevents a positive recommendation', () => {
  for (const [before, after] of [[null, 500], [500, null]] as const) {
    const {baseline, candidate} = pair(before, after, 0, 0);
    const result = compareAddon(baseline, candidate);
    assert.equal(result.shouldRecommend, false);
    assert.equal(result.status, 'unknown_total');
    assert.equal(result.netImmediateBenefitCents, null);
  }
});
test('candidate may use its known no-offer quote when its coupon quote is missing', () => {
  const {baseline, candidate} = pair(500, 500, 0, null);
  const result = compareAddon(baseline, candidate);
  assert.equal(result.netImmediateBenefitCents, 200);
  assert.equal(result.shouldRecommend, true);
});
test('candidate may use its known coupon quote when its no-offer quote is missing', () => {
  const {baseline, candidate} = pair(500, 500, null, 0);
  const result = compareAddon(baseline, candidate);
  assert.equal(result.netImmediateBenefitCents, 400);
  assert.equal(result.shouldRecommend, true);
});
test('zero-cent candidate quote is known rather than missing', () => {
  const {baseline, candidate} = pair(0, 100, 0, 0);
  baseline.items[0].unitPriceCents = candidate.items[0].unitPriceCents = 100;
  const result = compareAddon(baseline, candidate);
  assert.equal(result.netImmediateBenefitCents, 100);
  assert.equal(result.shouldRecommend, true);
});
test('future Cash from rejected coupon plans neither rescues the addon nor follows the selected no-offer path', () => {
  const {baseline, candidate} = pair(0, 500, 0, 500);
  const cashback: CartOffer = {...coupon(), id: 'cash', title: 'Future Cash', kind: 'future_cash', mechanism: 'other', amountCents: 2000, minimumSpendCents: 1100, allowedWith: ['coupon']};
  baseline.offers[0].allowedWith = ['cash'];
  baseline.offers.push(cashback);
  candidate.offers = structuredClone(baseline.offers);
  const result = compareAddon(baseline, candidate);
  assert.equal(result.netImmediateBenefitCents, -100);
  assert.equal(result.shouldRecommend, false);
  assert.equal(result.futureCashDifferenceCents, 0);
});
test('selected future-Cash-only plans retain their separate Cash amount at equal pay-now totals', () => {
  const {baseline, candidate} = pair(0, 0, 0, 0);
  const cash: CartOffer = {...coupon(), id: 'cash', title: 'Future Cash', kind: 'future_cash', mechanism: 'other', amountCents: 2000, minimumSpendCents: 1100};
  baseline.offers = [cash]; candidate.offers = [structuredClone(cash)];
  const result = compareAddon(baseline, candidate);
  assert.equal(result.netImmediateBenefitCents, -100);
  assert.equal(result.futureCashDifferenceCents, 2000);
  assert.equal(result.shouldRecommend, false);
});
test('changed original identity, quantity, or price invalidates comparison', () => {
  for (const changes of [{itemId: '789'}, {sellerId: 'other'}, {quantity: 2}, {unitPriceCents: 999}]) {
    const {baseline, candidate} = pair(500, 500, 0, 0);
    Object.assign(candidate.items[0], changes);
    const result = compareAddon(baseline, candidate);
    assert.equal(result.status, 'original_items_changed');
    assert.equal(result.netImmediateBenefitCents, null);
    assert.equal(result.shouldRecommend, false);
  }
});
test('changed eligibility, offers, clock, channel or fulfillment context invalidates comparison', () => {
  const changes: ((candidate: CartInput) => void)[] = [
    candidate => {candidate.shopper.channel = 'pickup';},
    candidate => {candidate.shopper.contextKey = 'different-store';},
    candidate => {candidate.now = '2026-09-13T12:01:00Z';},
    candidate => {candidate.shopper.clippedOfferIds = ['coupon'];},
    candidate => {candidate.shopper.eligibleOfferIds = ['coupon'];},
    candidate => {candidate.offers[0].amountCents = 300;},
  ];
  for (const change of changes) {
    const {baseline, candidate} = pair(500, 500, 0, 0);
    change(candidate);
    const result = compareAddon(baseline, candidate);
    assert.equal(result.status, 'comparison_context_changed');
    assert.equal(result.netImmediateBenefitCents, null);
    assert.equal(result.shouldRecommend, false);
  }
});
test('a lower quote on the same basket is not an addon recommendation', () => {
  const {baseline, candidate} = pair(500, 500, 0, 0);
  candidate.items.pop();
  assert.equal(compareAddon(baseline, candidate).status, 'no_addon');
  assert.equal(compareAddon(baseline, candidate).shouldRecommend, false);
});
test('an unknown item price is not zero even when shipping and tax are known', () => {
  const {baseline, candidate} = pair(500, 500, 0, 0);
  candidate.items[1].unitPriceCents = null;
  const result = compareAddon(baseline, candidate);
  assert.equal(result.status, 'unknown_total');
  assert.equal(result.shouldRecommend, false);
  assert.equal(result.netImmediateBenefitCents, null);
});
