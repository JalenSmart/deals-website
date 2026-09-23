import test from 'node:test';
import assert from 'node:assert/strict';
import {isExactPenny, pennyFromDeal, pennyFromReport, pennyEntries, pennyQuery} from '../lib/penny-deals';
import {deal, report, NOW, iso} from './penny-fixtures';

test('pennies require exact USD item prices without rounding estimates or near-pennies', () => {
  assert.equal(isExactPenny(0.01, 'USD'), true);
  for (const price of [0, 0.009, 0.010001, 0.014, 0.99, 1, NaN, Infinity, -0.01]) {
    assert.equal(isExactPenny(price, 'USD'), false, String(price));
    assert.equal(pennyFromDeal(deal({price}), NOW), null);
  }
  for (const currency of ['CAD', 'EUR', 'usd', '']) assert.equal(pennyFromDeal(deal({currency}), NOW), null);
  assert.equal(pennyFromDeal(deal({price: 10, coupon: 'Save $9.99'}), NOW), null);
});

test('expired, unavailable, malformed and future-dated advertised evidence is excluded', () => {
  for (const patch of [{availability: 'out-of-stock' as const}, {validUntil: NOW}, {validUntil: NaN},
    {endsAt: iso(NOW)}, {endsAt: 'invalid'}, {lastChecked: iso(NOW + 1)}, {lastChecked: 'invalid'},
    {firstSeen: iso(NOW + 1)}, {firstSeen: 'invalid'}, {availableAt: iso(NOW + 1)}, {availableAt: 'invalid'}]) {
    assert.equal(pennyFromDeal(deal(patch), NOW), null, JSON.stringify(patch));
  }
  assert.ok(pennyFromDeal(deal({availableAt: iso(NOW)}), NOW));
  assert.equal(pennyFromDeal(deal({endsAt: iso(NOW + 1000)}), NOW)?.expiresAt, iso(NOW + 1000));
  assert.equal(pennyFromDeal(deal({endsAt: iso(NOW + 120000)}), NOW)?.expiresAt, iso(NOW + 60000));
});

test('weight, volume, area and length rates cannot masquerade as one-cent whole items', () => {
  for (const priceUnit of ['per lb', '/lb', '/ kg', 'per 100g', '/100 ml', 'per ounce', '/liter', 'per gallon',
    'per sq. ft.', '/sq ft', 'per square foot', 'per linear foot', 'per meter', '$0.01/oz']) {
    assert.equal(pennyFromDeal(deal({priceUnit}), NOW), null, priceUnit);
  }
  for (const priceUnit of ['each', 'per item', 'per pack', '12 oz package']) assert.ok(pennyFromDeal(deal({priceUnit}), NOW), priceUnit);
});

test('advertised pennies preserve original terms and source timestamps across passive reads', () => {
  const d = deal({priceChangedAt: iso(NOW - 5000), membershipRequired: true, priceUnit: 'each',
    coupon: 'Clip source coupon', note: 'Purchase limit one', productIdentity: {itemId: 'SKU', sellerId: 'seller'},
    sourceLocation: {postalCode: '01001', storeId: 'branch'}});
  const entry = pennyFromDeal(d, NOW)!;
  assert.equal(entry.discoveredAt, d.priceChangedAt);
  assert.equal(entry.observedAt, d.lastChecked);
  assert.equal(entry.availability, 'unknown');
  assert.deepEqual(entry.priceTerms, ['Membership required', 'each', 'Source coupon terms: Clip source coupon', 'Purchase limit one']);
  assert.equal(entry.url, '/out/homedepot-penny');
  assert.equal(entry.productId, 'SKU');
  assert.deepEqual(pennyFromDeal(d, NOW + 1), entry);
  assert.equal(pennyFromDeal({...d, priceChangedAt: iso(NOW + 1)}, NOW)?.discoveredAt, d.firstSeen);
});

test('reviewed local evidence stays dated and branch-specific and never claims live stock', () => {
  const r = report();
  const entry = pennyFromReport({...r, evidenceNote: 'PRIVATE', reason: 'PRIVATE', reviewer: 'PRIVATE'} as typeof r, NOW)!;
  assert.equal(entry.kind, 'local-report');
  assert.equal(entry.availability, 'unknown');
  assert.equal(entry.branchId, r.branchId);
  assert.equal(entry.address, r.address);
  assert.equal(entry.discoveredAt, r.reviewedAt);
  assert.equal(entry.observedAt, r.observedAt);
  assert.ok(!JSON.stringify(entry).includes('PRIVATE'));
  assert.notEqual(entry.priceTerms, r.priceTerms);
  for (const patch of [{priceCents: 0}, {priceCents: 2}, {priceCents: null}, {outcome: 'not-found' as const},
    {expiresAt: iso(NOW)}, {expiresAt: 'invalid'}, {observedAt: iso(NOW + 1)}, {observedAt: 'invalid'},
    {reviewedAt: iso(NOW + 1)}, {reviewedAt: 'invalid'}]) assert.equal(pennyFromReport(report(patch), NOW), null, JSON.stringify(patch));
});

test('ZIP filters require explicit matching source evidence and never imply nationwide branch availability', () => {
  assert.equal(pennyFromDeal(deal(), NOW, '01001'), null);
  assert.equal(pennyFromDeal(deal({sourceLocation: {postalCode: '10001'}}), NOW, '01001'), null);
  assert.ok(pennyFromDeal(deal({sourceLocation: {postalCode: '01001'}}), NOW, '01001'));
  assert.equal(pennyFromReport(report(), NOW, '10001'), null);
  assert.ok(pennyFromReport(report(), NOW, '01001'));
});

test('penny merge is deterministic, newest-first and deduplicates only identical observation IDs', () => {
  const rows = pennyEntries([deal(), deal(), deal({id: 'second', firstSeen: iso(NOW - 10000)})],
    [report(), report(), report({id: 'other-branch', branchId: 'other-branch', reviewedAt: iso(NOW - 2000)})], NOW);
  assert.deepEqual(rows.map(row => row.id), ['local:local-penny', 'local:other-branch', 'deal:second', 'deal:homedepot-penny']);
});

test('penny query accepts only an optional single literal five-digit ZIP', () => {
  assert.equal(pennyQuery(new URLSearchParams()), null);
  assert.equal(pennyQuery(new URLSearchParams('zip=01001')), '01001');
  for (const input of ['zip=', 'zip=01001&zip=01001', 'zip=10001-1234', 'zip=1000', 'zip= 10001',
    'zip=01001&limit=10', 'retailer=homedepot', 'zip=01001%27OR1%3D1']) assert.throws(() => pennyQuery(new URLSearchParams(input)), input);
});
