import test from 'node:test';
import assert from 'node:assert/strict';
import type {PennyEntry} from '../lib/penny-deals';
import {localStoreAddress, localStoreDirections, matchesPennyBranch, pennyBranchEvidence, pennyLocalStores} from '../lib/penny-local-stores';

const now = Date.parse('2026-09-18T18:00:00Z');
const hd = pennyLocalStores.find(store => store.id === 'homedepot-3655')!;
function entry(patch: Partial<PennyEntry> = {}): PennyEntry {
  return {id: 'synthetic', kind: 'local-report', retailerId: 'homedepot', retailerName: 'Home Depot', title: 'Synthetic observation',
    priceCents: 1, currency: 'USD', observedAt: new Date(now - 1000).toISOString(), discoveredAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 10000).toISOString(), availability: 'unknown', condition: 'new', branchId: '3655', zip: '28546',
    priceTerms: [], url: null, source: 'Synthetic fixture', ...patch};
}

test('branch evidence requires retailer plus branch identity, never ZIP alone', () => {
  assert.equal(matchesPennyBranch(entry(), hd), true);
  assert.equal(matchesPennyBranch(entry({branchId: undefined}), hd), false);
  assert.equal(matchesPennyBranch(entry({branchId: '3629'}), hd), false);
  assert.equal(matchesPennyBranch(entry({retailerId: 'lowes'}), hd), false);
  assert.equal(matchesPennyBranch(entry({zip: '28540'}), hd), false);
  assert.equal(matchesPennyBranch(entry({branchId: '#03655'}), hd), true);
  assert.equal(matchesPennyBranch(entry({branchId: '3655-extra'}), hd), false);
  assert.equal(matchesPennyBranch(entry({branchId: '3629', address: localStoreAddress(hd)}), hd), false);
});

test('branches without published IDs require an exact street with ZIP or full address', () => {
  const store = pennyLocalStores.find(store => store.id === 'dollartree-western-plaza')!;
  const base = {retailerId: 'dollartree', branchId: undefined};
  assert.equal(matchesPennyBranch(entry({...base, address: '2085 N. Marine Blvd'}), store), true);
  assert.equal(matchesPennyBranch(entry({...base, address: '2085 North Marine Boulevard, Jacksonville, NC 28546', zip: undefined}), store), true);
  assert.equal(matchesPennyBranch(entry({...base, address: '2085 N Marine Blvd', zip: undefined}), store), false);
  assert.equal(matchesPennyBranch(entry({...base, address: '2145 Le Jeune Blvd'}), store), false);
  assert.equal(matchesPennyBranch(entry({...base, address: 'Jacksonville, NC 28546'}), store), false);
});

test('expired, old, future and malformed observations cannot appear as recent local evidence', () => {
  assert.equal(pennyBranchEvidence([entry()], hd, now).length, 1);
  for (const patch of [{observedAt: new Date(now - 86400000).toISOString()}, {observedAt: new Date(now + 1).toISOString()},
    {observedAt: 'bad'}, {discoveredAt: 'bad'}, {discoveredAt: new Date(now + 1).toISOString()},
    {expiresAt: new Date(now).toISOString()}, {expiresAt: 'bad'}, {branchId: undefined}]) {
    assert.equal(pennyBranchEvidence([entry(patch)], hd, now).length, 0, JSON.stringify(patch));
  }
  assert.equal(pennyBranchEvidence([entry({expiresAt: null})], hd, now).length, 1);
  assert.deepEqual(pennyBranchEvidence([], hd, now), []);
});

test('nearby pOpshelf stays in its actual ZIP and directions retain the exact address', () => {
  const store = pennyLocalStores.find(store => store.retailerId === 'popshelf')!;
  assert.equal(store.zip, '28540');
  assert.equal(matchesPennyBranch(entry({retailerId: 'popshelf', branchId: '24562'}), store), false);
  const url = new URL(localStoreDirections(store));
  assert.equal(url.searchParams.get('destination'), 'pOpshelf, 550 Yopp Rd, Jacksonville, NC 28540');
  assert.equal(new Set(pennyLocalStores.map(store => store.id)).size, pennyLocalStores.length);
});
