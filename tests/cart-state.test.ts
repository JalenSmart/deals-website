import test from 'node:test';
import assert from 'node:assert/strict';
import {CART_SCHEMA, createStorageAdapter, emptyCart, normalize, parseWalmartProduct, restore, type CartLine} from '../lib/cart-state';
const now = Date.parse('2026-09-13T18:00:00.000Z');
const options = {now};
const line = (key = 'line-1', changes: Partial<CartLine> = {}) => ({key, title: 'Example product', itemId: '123456', sellerId: null, variantId: null, unitPriceCents: 1099, quantity: 1, entrySource: 'manual' as const, checkedAt: null, referenceIds: [] as string[], ...changes});
const cart = (...items: unknown[]) => ({version: 1, retailer: 'walmart', items});
const failure = (value: unknown, code: string) => {const result = normalize(value, options); assert.equal(result.ok, false); if (!result.ok) assert.equal(result.errors[0].code, code);};

test('Canonical readonly cart roundtrips without mutation', () => {
 const original = cart(line('a', {entrySource: 'catalog', checkedAt: '2026-09-13T17:00:00Z', referenceIds: ['walmart-123456']}));
 const saved = structuredClone(original), result = normalize(original, options); assert.ok(result.ok);
 assert.deepEqual(original, saved); assert.equal(result.value.items[0].checkedAt, '2026-09-13T17:00:00.000Z');
 assert.deepEqual(restore(JSON.stringify(result.value), options), result);
 assert.ok(Object.isFrozen(result.value)); assert.ok(Object.isFrozen(result.value.items)); assert.ok(Object.isFrozen(result.value.items[0])); assert.ok(Object.isFrozen(result.value.items[0].referenceIds));
});
test('Missing save restores explicit empty cart; malformed saves never silently reset', () => {
 assert.deepEqual(restore(null, options), {ok: true, value: emptyCart(), notices: []});
 for (const raw of ['', '{', 'null', '[]', JSON.stringify({version: 2, retailer: 'walmart', items: []})]) assert.equal(restore(raw, options).ok, false);
});
test('Unsupported versions, retailer, extra contact/location/session/offer fields fail closed', () => {
 failure({...cart(), version: 2}, 'unsupported_version'); failure({...cart(), retailer: 'target'}, 'wrong_retailer');
 for (const key of ['email', 'phone', 'postalCode', 'session', 'offers', 'selectedOfferIds']) failure({...cart(), [key]: 'private'}, 'unexpected_field');
 for (const key of ['priceVerified', 'url', 'location', 'contact', 'token']) failure(cart({...line(), [key]: true}), 'unexpected_field');
});
test('Unknown identity fields stay null and cannot become an assumed seller or variant', () => {
 const result = normalize(cart({key: 'a', title: 'Manual item', unitPriceCents: null, quantity: 1, entrySource: 'manual'}), options); assert.ok(result.ok);
 assert.equal(result.value.items[0].itemId, null); assert.equal(result.value.items[0].sellerId, null); assert.equal(result.value.items[0].variantId, null); assert.equal(result.value.items[0].unitPriceCents, null);
});
test('Exact complete identities merge cents-preserving quantities and references', () => {
 const result = normalize(cart(line('a', {sellerId: 'seller1', variantId: 'red', listingOfferId: 'listing-red', quantity: 2, referenceIds: ['ref-1']}), line('b', {sellerId: 'seller1', variantId: 'red', listingOfferId: 'listing-red', quantity: 3, referenceIds: ['ref-2']})), options);
 assert.ok(result.ok); assert.equal(result.value.items.length, 1); assert.equal(result.value.items[0].key, 'a'); assert.equal(result.value.items[0].quantity, 5); assert.equal(result.value.items[0].unitPriceCents, 1099); assert.deepEqual(result.value.items[0].referenceIds, ['ref-1', 'ref-2']); assert.equal(result.notices[0].code, 'merged_duplicate');
});
test('Unknown product/seller/variant identities never merge just because nulls match', () => {
 for (const changes of [{sellerId: null, variantId: null}, {sellerId: 's', variantId: null}, {sellerId: null, variantId: 'v'}, {itemId: null, sellerId: 's', variantId: 'v'}]) {
  const result = normalize(cart(line('a', changes), line('b', changes)), options); assert.ok(result.ok); assert.equal(result.value.items.length, 2);
 }
});
test('Different known sellers and variants remain separate', () => {
 const result = normalize(cart(line('a', {sellerId: 's1', variantId: 'v1'}), line('b', {sellerId: 's2', variantId: 'v1'}), line('c', {sellerId: 's1', variantId: 'v2'})), options); assert.ok(result.ok); assert.equal(result.value.items.length, 3);
});
test('Exact duplicate conflicting data or merged bounds reject without choosing a price', () => {
 const first = line('a', {sellerId: 's', variantId: 'v', listingOfferId: 'offer-v'});
 for (const changes of [{unitPriceCents: 1199}, {unitPriceCents: null}, {title: 'Other'}, {entrySource: 'catalog' as const}, {checkedAt: '2026-09-13T17:00:00Z'}]) failure(cart(first, {...first, key: 'b', ...changes}), 'conflicting_duplicate');
 failure(cart({...first, quantity: 99}, {...first, key: 'b'}), 'merged_quantity_limit');
});
test('Line, unit, quantity, numeric cents and IDs are tightly bounded', () => {
 assert.ok(normalize(cart(...Array.from({length: 50}, (_,i) => line('k'+i, {quantity: 10}))), options).ok);
 failure(cart(...Array.from({length: 51}, (_,i) => line('k'+i))), 'array_limit');
 failure(cart(...Array.from({length: 6}, (_,i) => line('k'+i, {quantity: 99}))), 'unit_limit');
 for (const quantity of [0, 100, 1.1, NaN, Infinity, '1']) failure(cart({...line(), quantity}), 'invalid_integer');
 for (const unitPriceCents of [-1, 100_000_001, .01, NaN, Infinity, '100']) failure(cart({...line(), unitPriceCents}), 'invalid_integer');
 for (const unitPriceCents of [0, 100_000_000, null]) assert.ok(normalize(cart(line('a', {unitPriceCents})), options).ok);
 for (const itemId of ['0', '001', '123.5', '1e6', '1'.repeat(21), 123]) failure(cart({...line(), itemId}), 'invalid_item_id');
 assert.ok(normalize(cart(line('a', {itemId: '9'.repeat(20)})), options).ok);
 failure(cart(line('a'), line('a')), 'duplicate_key');
});
test('Title and timestamps reject hidden controls and impossible/future dates', () => {
 assert.ok(normalize(cart(line('a', {title: 'x'.repeat(500)})), options).ok);
 for (const title of ['', ' ', 'x'.repeat(501), 'hello\u007f', 'hello\n']) failure(cart(line('a', {title})), 'invalid_text');
 for (const checkedAt of ['2026-02-30T01:00:00Z', '2026-09-13T18:10:00Z', '2026-09-13', 'garbage', '2026-09-13T19:00:00+01:00']) failure(cart(line('a', {checkedAt})), 'invalid_time');
});
test('Reference IDs have optional caller-known validation and reject duplicates/limits', () => {
 const input = cart(line('a', {referenceIds: ['walmart-123']}));
 assert.ok(normalize(input, {...options, knownReferenceIds: new Set(['walmart-123'])}).ok);
 const bad = normalize(input, {...options, knownReferenceIds: new Set()}); assert.ok(!bad.ok); assert.equal(bad.errors[0].code, 'unknown_reference');
 failure(cart(line('a', {referenceIds: ['a', 'a']})), 'duplicate_reference'); failure(cart(line('a', {referenceIds: Array.from({length: 9}, (_, i) => 'r'+i)})), 'array_limit');
});
test('Prototype, constructor, symbols, getters and sparse arrays are rejected without invoking getters', () => {
 for (const key of ['__proto__', 'constructor', 'prototype']) {
  const raw = `{"version":1,"retailer":"walmart","items":[],"${key}":{}}`; assert.equal(restore(raw, options).ok, false);
 }
 failure(Object.assign(Object.create({session: true}), cart()), 'invalid_prototype');
 const sym = cart(); Object.defineProperty(sym, Symbol('secret'), {value: true}); failure(sym, 'unexpected_field');
 let called = 0; const getter = cart(); Object.defineProperty(getter, 'items', {get() {called++; return [];}}); failure(getter, 'accessor_field'); assert.equal(called, 0);
 const items = new Array(1); failure({...cart(), items}, 'sparse_array');
 const custom: unknown[] = []; Object.setPrototypeOf(custom, {...Array.prototype}); failure({...cart(), items: custom}, 'invalid_prototype');
 const row = line(); Object.defineProperty(row, 'title', {get() {called++; return 'bad';}}); failure(cart(row), 'accessor_field'); assert.equal(called, 0);
});
test('Inherited optional fields are never persisted', () => {
 Object.defineProperty(Object.prototype, 'sellerId', {value: 'inherited', configurable: true});
 try { const result = normalize(cart({key: 'a', title: 'Manual', unitPriceCents: 1, quantity: 1, entrySource: 'manual'}), options); assert.ok(result.ok); assert.equal(result.value.items[0].sellerId, null); }
 finally { delete (Object.prototype as {sellerId?: string}).sellerId; }
});
test('Oversize JSON is rejected before parsing', () => {
 const result = restore(' '.repeat(CART_SCHEMA.maxSerializedBytes + 1), options); assert.ok(!result.ok); assert.equal(result.errors[0].code, 'storage_size');
});
test('Walmart parser accepts item numbers and strips slug/query/fragment', () => {
 for (const value of ['123', ' https://walmart.com/ip/123?athbdg=123#frag ', 'https://www.walmart.com/ip/Example-product/123?variant=secret', 'HTTPS://WWW.WALMART.COM/ip/123/', 'https://walmart.com/ip/Example%20product/123']) {
  const result = parseWalmartProduct(value); assert.ok(result.ok); assert.deepEqual(result.value, {itemId: '123', url: 'https://www.walmart.com/ip/123'});
 }
});
test('Walmart parser rejects lookalike hosts, redirects, credentials, ports and path normalization tricks', () => {
 for (const value of ['http://walmart.com/ip/123', 'https://walmart.com.evil.test/ip/123', 'https://evil.test/?x=https://walmart.com/ip/123', 'https://user@walmart.com/ip/123', 'https://walmart.com:443/ip/123', 'https://walmart.com:444/ip/123', 'https://walmart.com./ip/123', 'https://m.walmart.com/ip/123', 'https://walmart.com/shop/123', 'https://walmart.com/ip/a/b/123', 'https://walmart.com/ip/../ip/123', 'https://walmart.com/ip/%2e%2e/ip/123', 'https://walmart.com/ip/a%2fb/123', 'https://walmart.com\\@evil.test/ip/123', 'https://walmart.com/ip/0', 'https://walmart.com/ip/%31%32%33', 'https://walmart.com/ip/123?x=\nsecret', '123e2']) assert.equal(parseWalmartProduct(value).ok, false, value);
});
test('Storage adapter reads/writes exactly one key and reports quota failures without changing saved selection', () => {
 const data = new Map<string,string>(), calls: string[] = []; let fail = false;
 const port = {getItem(key: string) {calls.push(key); return data.get(key) ?? null;}, setItem(key: string, value: string) {calls.push(key); if (fail) throw new Error('quota'); data.set(key,value);}, removeItem(key: string) {calls.push(key); if (fail) throw new Error('blocked'); data.delete(key);}};
 const adapter = createStorageAdapter(port, options); assert.equal(adapter.read().status, 'empty'); assert.equal(adapter.write(cart(line())).ok, true); const saved = data.get(CART_SCHEMA.storageKey);
 fail = true; const result = adapter.write(cart(line('other'))); assert.equal(result.ok, false); assert.equal(result.unsaved, true); assert.equal(result.persistenceAvailable, false); assert.equal(data.get(CART_SCHEMA.storageKey), saved); assert.equal(adapter.clear().ok, false);
 fail = false; const read = adapter.read(); assert.equal(read.status, 'restored'); assert.equal(read.state?.items[0].key, 'line-1'); assert.equal(adapter.clear().ok, true); assert.equal(data.size, 0); assert.deepEqual(new Set(calls), new Set([CART_SCHEMA.storageKey]));
});
test('Storage getter denial and corrupt stored JSON are distinct UI states', () => {
 const denied = createStorageAdapter(() => {throw new Error('SecurityError');}, options); assert.equal(denied.read().status, 'unavailable'); assert.equal(denied.write(cart()).persistenceAvailable, false);
 const corrupt = createStorageAdapter({getItem: () => 'bad-json', setItem: () => {throw new Error('must not overwrite');}, removeItem: () => {throw new Error('must not remove');}}, options); const result = corrupt.read(); assert.equal(result.status, 'invalid'); assert.equal(result.state, null); assert.equal(result.persistenceAvailable, true);
});
test('Invalid writes preserve existing browser storage', () => {
 let writes = 0; const adapter = createStorageAdapter({getItem: () => null, setItem: () => {writes++;}, removeItem: () => {}}, options);
 const result = adapter.write(cart({...line(), quantity: 0})); assert.equal(result.ok, false); assert.equal(writes, 0);
});
