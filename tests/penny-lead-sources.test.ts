import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {parsePennyCentral, parseKclDollarGeneral, createPennyLeadCollector, type PennyLeadSnapshot} from '../lib/penny-lead-sources';
import {mergePennyLeads, pennyLeadDate, PENNY_LEAD_CACHE_TTL_MS} from '../lib/penny-leads';
import {SourceError} from '../lib/retailer-core';

const NOW = Date.parse('2026-09-19T02:00:00Z');
const row = (patch = {}) => ({sku: '1009074829', name: 'RYOBI Stick Vacuum', price: 0.01,
  firstReportedAt: '2026-09-03T14:00:00Z', lastSeenAt: '2026-09-17T13:02:54.603Z',
  homeDepotUrl: 'https://www.homedepot.com/p/123456789?tracking=ignored', locations: {NC: 8, CA: 1},
  cityLocations: {NC: {Wilmington: 1, Charlotte: 3}}, imageUrl: 'https://image.example/private.jpg', submitterUsername: 'PRIVATE', ...patch});
function central(rows: unknown[], hotItems: unknown[] = []) {
  const payload = `24:${JSON.stringify(['$', '$L28', null, {initialItems: rows, hotItems}])}\n`;
  const middle = Math.floor(payload.length / 2);
  return [payload.slice(0, middle), payload.slice(middle)].map(part => `<script>self.__next_f.push(${JSON.stringify([1, part])})</script>`).join('');
}
function kcl(items = '<li>Clover Valley Cola, 12 ct — 74390001930</li>', date = 'Sept. 15', updated = 'Sep 14, 2026') {
  return `<body><p>Updated ${updated}</p><h2>This Week's Dollar General Penny List</h2><p>Penny Items ${date}</p><ul>${items}</ul><h2>Past Dollar General Penny Lists</h2><ul><li>Wrong old product — 12345678901</li></ul></body>`;
}

test('public flight chunks retain source instants and location reports without claiming branch stock', () => {
  const [lead] = parsePennyCentral(central([row()], [row()]), NOW);
  assert.equal(lead.productId, '1009074829');
  assert.equal(lead.productUrl, 'https://www.homedepot.com/p/123456789');
  assert.deepEqual(lead.reportedAt, {value: '2026-09-17T13:02:54.603Z', precision: 'instant'});
  assert.equal(lead.firstSeenAt, new Date(NOW).toISOString());
  assert.equal(lead.reportCount, 9);
  assert.deepEqual(lead.cities[0], {state: 'NC', city: 'Wilmington', count: 1});
  assert.equal(lead.availability, 'unknown');
  for (const key of ['zip', 'branchId', 'image', 'imageUrl', 'submitterUsername']) assert.ok(!(key in lead));
  assert.ok(!JSON.stringify(lead).includes('PRIVATE'));
  assert.equal(parsePennyCentral(central([row()], [row()]), NOW).length, 1);
});

test('penny extraction rejects other prices, future dates, stale reports and script execution', () => {
  for (const patch of [{price: 0.02}, {price: '0.01'}, {price: 0.01001}, {lastSeenAt: '2026-10-01T00:00:00Z'},
    {lastSeenAt: '2026-08-01'}, {sku: '../x'}, {lastSeenAt: 'garbage'}]) assert.deepEqual(parsePennyCentral(central([row(patch)]), NOW), []);
  assert.throws(() => parsePennyCentral('<script>self.__next_f.push(evil())</script>', NOW), /payload missing/);
  const [lead] = parsePennyCentral(central([row({homeDepotUrl: 'https://www.homedepot.com.attacker.example/p/123456789'})]), NOW);
  assert.equal(lead.productUrl, null);
});

test('current publisher section preserves day precision and UPC digits without harvesting archive', () => {
  const leads = parseKclDollarGeneral(kcl('<li>Test product — UPC: 001234567890</li><li>No identifier product</li>'), NOW);
  assert.equal(leads.length, 1);
  assert.equal(leads[0].productId, '001234567890');
  assert.equal(leads[0].retailerId, 'dollargeneral');
  assert.deepEqual(leads[0].reportedAt, {value: '2026-09-15', precision: 'day'});
  assert.deepEqual(leads[0].states, []);
  assert.deepEqual(parseKclDollarGeneral(kcl(undefined, 'Sept. 22'), NOW), []);
  assert.throws(() => parseKclDollarGeneral(kcl('<li>Markup changed</li>'), NOW), /identifiers/);
});

test('date validation does not turn malformed dates into false evidence', () => {
  assert.equal(pennyLeadDate('2026-02-30', NOW), null);
  assert.equal(pennyLeadDate('2026-02-30T12:00:00Z', NOW), null);
  assert.equal(pennyLeadDate('2026-09-18T24:00:00Z', NOW), null);
  assert.equal(pennyLeadDate('2026-09-20', NOW), null);
  assert.equal(pennyLeadDate('yesterday', NOW), null);
});

test('refreshes preserve discovery while retaining only bounded stale partial-page results', () => {
  const previous = parsePennyCentral(central([row()]), NOW);
  const incoming = parsePennyCentral(central([row()]), NOW + 600000);
  const merged = mergePennyLeads(previous, incoming, NOW + 600000);
  assert.equal(merged[0].firstSeenAt, previous[0].firstSeenAt);
  assert.equal(merged[0].lastSeenAt, incoming[0].lastSeenAt);
  assert.equal(merged[0].reportedAt.value, previous[0].reportedAt.value);
  assert.equal(mergePennyLeads(previous, [], NOW + 600000).length, 1);
  assert.equal(mergePennyLeads(previous, [], NOW + PENNY_LEAD_CACHE_TTL_MS).length, 0);
});

test('collector skips cached sources, obeys retry-after and backs off without fabricating freshness', async () => {
  let now = NOW;
  let calls = 0;
  let fail = false;
  const collect = createPennyLeadCollector(async url => {
    calls++;
    if (fail) throw new SourceError('Source returned HTTP 429', 3600000, 429);
    return new Response(String(url).includes('pennycentral') ? central([row()]) : kcl());
  }, () => now);
  let state: PennyLeadSnapshot = await collect();
  assert.equal(state.leads.length, 2);
  assert.equal(calls, 2);
  state = await collect(state);
  assert.equal(calls, 2);
  const observed = state.leads.map(lead => lead.lastSeenAt);
  now += 900000; fail = true;
  state = await collect(state);
  assert.equal(calls, 4);
  assert.deepEqual(state.leads.map(lead => lead.lastSeenAt), observed);
  assert.ok(state.sources.every(source => source.status === 'error' && Date.parse(source.nextCheckAt) === now + 3600000));
  now += 1000;
  await collect(state);
  assert.equal(calls, 4);
});

test('live captured public documents produce usable dated leads when present', {skip: !existsSync('.sites-runtime/penny-source-audit/pennycentral-penny-list.html') || !existsSync('.sites-runtime/penny-source-audit/kcl-penny.html')}, () => {
  const centralLeads = parsePennyCentral(readFileSync('.sites-runtime/penny-source-audit/pennycentral-penny-list.html', 'utf8'), NOW);
  const publisherLeads = parseKclDollarGeneral(readFileSync('.sites-runtime/penny-source-audit/kcl-penny.html', 'utf8'), NOW);
  assert.ok(centralLeads.length >= 40);
  assert.equal(publisherLeads.length, 3);
});
