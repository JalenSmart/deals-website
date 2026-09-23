import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createPennyRepository} from '../lib/penny-repository';
import {createLocalReportRepository} from '../lib/local-report-repository';
import {localCommandSchema} from '../lib/local-reports';
import {PENNY_LIMIT} from '../lib/penny-deals';
import {deal, report, iso} from './penny-fixtures';
import type {Deal} from '../lib/catalog';

const {Miniflare} = createRequire(import.meta.url)('miniflare');

test('isolated D1 penny queries preserve exact eligibility, limits, local heads and private evidence', async t => {
  const mf = new Miniflare({modules: true, script: 'export default {fetch(){return new Response("synthetic penny test")}}',
    compatibilityDate: '2026-05-22', d1Databases: ['DB']});
  try {
    const db: D1Database = await mf.getD1Database('DB');
    for (const filename of readdirSync(new URL('../drizzle/', import.meta.url)).filter(name => name.endsWith('.sql')).sort()) {
      const sql = readFileSync(new URL('../drizzle/' + filename, import.meta.url), 'utf8');
      for (const statement of sql.split('--> statement-breakpoint').map(s => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean)) await db.prepare(statement).run();
    }
    const now = Date.now(), repo = createPennyRepository(db);
    const makeDeal = (patch: Partial<Deal> = {}) => deal({firstSeen: iso(now - 60000), lastChecked: iso(now - 1000), validUntil: now + 60000, ...patch});
    const insertDeals = async (deals: Deal[]) => {
      for (let start = 0; start < deals.length; start += 50) await db.batch(deals.slice(start, start + 50).map(d =>
        db.prepare('INSERT INTO price_deals(id,data,first_seen,last_seen,expires_at) VALUES (?,?,?,?,?)')
          .bind(d.id, JSON.stringify(d), d.firstSeen, d.lastChecked, d.validUntil ?? now + 60000)));
    };
    await t.test('expired and upcoming advertised pennies cannot fill the bounded result window', async () => {
      const invalid = [
        {endsAt: iso(now)}, {availableAt: iso(now + 10000)}, {availability: 'out-of-stock' as const},
        {lastChecked: iso(now + 10000)}, {firstSeen: iso(now + 10000)}, {endsAt: 'invalid'},
      ];
      await insertDeals(Array.from({length: PENNY_LIMIT + 10}, (_, i) => makeDeal({id: 'invalid-' + i,
        firstSeen: iso(now - 100), ...invalid[i % invalid.length]})));
      await insertDeals([makeDeal({id: 'valid', sourceLocation: {postalCode: '01001'}}),
        makeDeal({id: 'not-penny', price: 0.010001}), makeDeal({id: 'foreign', currency: 'CAD'}),
        makeDeal({id: 'expired', validUntil: now}), makeDeal({id: 'expiry-edge', endsAt: iso(now + 1)}),
        makeDeal({id: 'available-edge', availableAt: iso(now)})]);
      assert.deepEqual((await repo.deals(now, null)).map(d => d.id).sort(), ['available-edge', 'expiry-edge', 'valid']);
      assert.deepEqual((await repo.deals(now + 1, null)).map(d => d.id).sort(), ['available-edge', 'valid']);
      assert.deepEqual((await repo.deals(now, '01001')).map(d => d.id), ['valid']);
      assert.deepEqual(await repo.deals(now, '10001'), []);
      const stored = (await repo.deals(now, '01001'))[0];
      assert.equal(stored.validUntil, now + 60000);
      assert.equal(stored.lastChecked, iso(now - 1000));
    });
    await t.test('unit-price candidates cannot starve whole-item pennies beyond the first SQL page', async () => {
      await insertDeals(Array.from({length: PENNY_LIMIT + 5}, (_, i) => makeDeal({id: 'unit-' + i,
        firstSeen: iso(now - 100), priceUnit: '/lb'})));
      assert.deepEqual((await repo.deals(now + 1, null)).map(d => d.id).sort(), ['available-edge', 'valid']);
    });
    await t.test('query returns exactly one overflow entry for pagination without loading every penny', async () => {
      await insertDeals(Array.from({length: PENNY_LIMIT + 20}, (_, i) => makeDeal({id: 'bounded-' + i,
        firstSeen: iso(now - 10000), sourceLocation: {postalCode: '10002'}})));
      assert.equal((await repo.deals(now, '10002')).length, PENNY_LIMIT + 1);
    });

    const local = createLocalReportRepository(db);
    const submit = async (patch: Record<string, unknown> = {}) => {
      const base = report({observedAt: iso(Date.now() - 60000), expiresAt: iso(Date.now() + 60000)});
      const {id: _id, retailerName: _retailerName, reviewedAt: _reviewedAt, ...observation} = base;
      assert.ok(_id && _retailerName && _reviewedAt);
      const command = localCommandSchema.parse({action: 'submit', requestId: crypto.randomUUID(),
        observation: {...observation, evidenceNote: 'PRIVATE SYNTHETIC REVIEW EVIDENCE', ...patch}});
      if (command.action !== 'submit') throw Error('Expected submit');
      await local.submit(command);
      return command.requestId;
    };
    const review = async (id: string, decision: 'approve' | 'reject' | 'withdraw' = 'approve') => {
      const row = await local.inspect(id);
      return local.review({action: 'review', requestId: crypto.randomUUID(), reportId: id,
        expectedRevision: row.revision, expectedHeadRevision: row.headRevision, decision, reason: 'PRIVATE SYNTHETIC REVIEW REASON'});
    };
    await t.test('local penny publication requires approval and the exact current branch head', async () => {
      const id = await submit();
      assert.deepEqual(await repo.reports(Date.now(), null), []);
      await review(id);
      const published = await repo.reports(Date.now(), '01001');
      assert.equal(published.length, 1);
      assert.equal(published[0].id, id);
      assert.ok(!JSON.stringify(published).includes('PRIVATE'));
      assert.deepEqual(await repo.reports(Date.now(), '10001'), []);
      const other = await submit({branchId: 'other-branch'});
      await review(other);
      assert.equal((await repo.reports(Date.now(), null)).length, 2);
      const notFound = await submit({observedAt: iso(Date.now() - 1000), outcome: 'not-found', priceCents: null, referencePriceCents: null});
      await review(notFound);
      assert.deepEqual((await repo.reports(Date.now(), null)).map(r => r.id), [other]);
      await review(notFound, 'withdraw');
      assert.deepEqual((await repo.reports(Date.now(), null)).map(r => r.id), [other]);
      await review(other, 'withdraw');
      assert.deepEqual(await repo.reports(Date.now(), null), []);
    });
    await t.test('rejected, nonpenny, future-review, expired and extra-private local rows stay out', async () => {
      const rejected = await submit({branchId: 'rejected'});
      await review(rejected, 'reject');
      const regular = await submit({branchId: 'regular', priceCents: 2});
      await review(regular);
      const penny = await submit({branchId: 'private-projection'});
      await review(penny);
      await db.prepare("UPDATE price_local_reports SET public_json=json_set(public_json,'$.evidenceNote','PRIVATE EXTRA','$.reviewer','PRIVATE EXTRA') WHERE id=?").bind(penny).run();
      const rows = await repo.reports(Date.now(), null);
      assert.deepEqual(rows.map(r => r.id), [penny]);
      assert.ok(!JSON.stringify(rows).includes('PRIVATE'));
      const asOf = Date.now();
      await db.prepare('UPDATE price_local_reports SET reviewed_at=? WHERE id=?').bind(asOf + 1000, penny).run();
      assert.deepEqual(await repo.reports(asOf, null), []);
      await db.prepare('UPDATE price_local_reports SET reviewed_at=? WHERE id=?').bind(asOf, penny).run();
      assert.equal((await repo.reports(asOf, null)).length, 1);
      assert.deepEqual(await repo.reports(asOf + 120000, null), []);
    });
  } finally {
    await mf.dispose();
  }
});
