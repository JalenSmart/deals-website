import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createPennyLeadRepository, PENNY_LEAD_LOCK} from '../lib/penny-lead-repository';
import {createPennyLeadService, createPennyLeadApi} from '../lib/penny-lead-service';
import {parseKclDollarGeneral, type PennyLeadSnapshot} from '../lib/penny-lead-sources';
const {Miniflare} = createRequire(import.meta.url)('miniflare');

test('D1 fenced penny source publication, passive API and retained failure cache', async () => {
  const mf = new Miniflare({modules: true, script: 'export default {fetch(){return new Response("test")}}', compatibilityDate: '2026-05-22', d1Databases: ['DB']});
  try {
    const db: D1Database = await mf.getD1Database('DB');
    await db.prepare('CREATE TABLE price_records(key TEXT PRIMARY KEY,kind TEXT NOT NULL,value TEXT NOT NULL,updated_at INTEGER NOT NULL,expires_at INTEGER)').run();
    await db.prepare('CREATE TABLE price_locks(name TEXT PRIMARY KEY,owner TEXT NOT NULL,until INTEGER NOT NULL)').run();
    const now = Date.now(), date = new Date(now), label = date.toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'});
    const html = `<p>Updated ${label}</p><h2>This Week's Dollar General Penny List</h2><p>Penny Items ${label}</p><ul><li>Test soda — 001234567890</li></ul><h2>Past</h2>`;
    const leads = parseKclDollarGeneral(html, now);
    assert.equal(leads.length, 1);
    const snapshot: PennyLeadSnapshot = {leads, sources: [{id: 'kcl-dollar-general', status: 'ok', checkedAt: date.toISOString(), lastSuccessAt: date.toISOString(), nextCheckAt: new Date(now + 900000).toISOString(), failures: 0, count: 1, message: 'One publisher lead'}]};
    const repo = createPennyLeadRepository(db);
    assert.equal(await repo.publish('missing-owner', snapshot, now), false);
    await db.prepare('INSERT INTO price_locks(name,owner,until) VALUES(?,?,?)').bind(PENNY_LEAD_LOCK, 'current', now + 60000).run();
    assert.equal(await repo.publish('old-owner', snapshot, now), false);
    assert.equal(await repo.publish('current', snapshot, now), true);
    await db.prepare('UPDATE price_locks SET until=?').bind(now - 1).run();
    assert.equal(await repo.publish('current', {leads: [], sources: []}, now), false);
    assert.equal((await repo.read(now)).leads.length, 1);
    await db.prepare('DELETE FROM price_locks').run();
    let collected = 0;
    const scan = createPennyLeadService({repository: repo, now: () => now,
      claim: async (name, owner, ttl) => {assert.equal(ttl, 180000); const result = await db.prepare('INSERT INTO price_locks(name,owner,until) VALUES(?,?,?) ON CONFLICT(name) DO NOTHING RETURNING name').bind(name, owner, now + ttl).first(); return !!result;},
      release: async (name, owner) => {await db.prepare('DELETE FROM price_locks WHERE name=? AND owner=?').bind(name, owner).run();},
      collect: async previous => {collected++; return {...previous!, sources: previous!.sources.map(source => ({...source, status: 'error' as const, failures: 1, message: 'Source returned HTTP 429'}))};},
    });
    await scan();
    assert.equal(collected, 1);
    assert.equal((await repo.read(now)).sources[0].status, 'error');
    assert.equal((await repo.read(now)).leads[0].lastSeenAt, leads[0].lastSeenAt);
    assert.equal(await db.prepare('SELECT name FROM price_locks').first(), null);
    const GET = createPennyLeadApi(at => repo.read(at), () => now);
    const response = await GET(new Request('https://site.test/api/penny-leads'));
    assert.equal(response.status, 200);
    const body = await response.json() as {leads: unknown[]; nextPollMs: number};
    assert.equal(body.leads.length, 1); assert.equal(body.nextPollMs, 2000);
    const etag = response.headers.get('etag')!;
    assert.equal((await GET(new Request('https://site.test/api/penny-leads', {headers: {'if-none-match': etag}}))).status, 304);
    assert.equal((await (await GET(new Request('https://site.test/api/penny-leads?store=homedepot'))).json() as {leads: unknown[]}).leads.length, 0);
    for (const query of ['zip=28546', 'store=unknown', 'store=homedepot&store=dollargeneral']) assert.equal((await GET(new Request(`https://site.test/api/penny-leads?${query}`))).status, 400);
    assert.equal(collected, 1, 'GET never collects');
    assert.equal((await repo.read(now + 24 * 3600000)).leads.length, 0);
  } finally { await mf.dispose(); }
});
