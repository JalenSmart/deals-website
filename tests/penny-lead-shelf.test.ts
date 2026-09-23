import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePennyLeads} from '../app/use-penny-leads';

function fixture() {
  return {store: 'homedepot', asOf: '2026-09-18T18:00:00Z', nextPollMs: 2000, sources: [], leads: [{
    id: 'synthetic:1', kind: 'community-lead', sourceId: 'pennycentral', sourceName: 'Synthetic source', sourceUrl: 'https://example.com/report',
    retailerId: 'homedepot', retailerName: 'Home Depot', title: 'Synthetic product', priceCents: 1, currency: 'USD', productId: '1234567890', productIdType: 'sku',
    productUrl: 'https://www.homedepot.com/p/123456789', reportedAt: {value: '2026-09-17', precision: 'day'}, firstSeenAt: '2026-09-18T17:00:00Z', lastSeenAt: '2026-09-18T17:00:00Z', states: ['NC'], cities: [], availability: 'unknown', priceTerms: ['Unverified local price'],
  }]};
}
test('lead UI preserves source date precision and unknown local stock', () => {
  const result = parsePennyLeads(fixture(), 'homedepot');
  assert.deepEqual(result.leads[0].reportedAt, {value: '2026-09-17', precision: 'day'});
  assert.equal(result.leads[0].availability, 'unknown');
});
test('lead UI rejects wrong retailer snapshots, duplicate records and unsafe links', () => {
  assert.throws(() => parsePennyLeads(fixture(), 'dollargeneral'));
  for (const patch of [{productUrl: 'javascript:alert(1)'}, {sourceUrl: 'https://secret@example.com'}, {availability: 'in-stock'}, {retailerId: 'dollargeneral'}, {lastSeenAt: '2026-09-19T18:00:00Z'}]) {
    const value = fixture(); Object.assign(value.leads[0], patch);
    assert.throws(() => parsePennyLeads(value, 'homedepot'));
  }
  const value = fixture(); value.leads.push(value.leads[0]);
  assert.throws(() => parsePennyLeads(value, 'homedepot'));
});
