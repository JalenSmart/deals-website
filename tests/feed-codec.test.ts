import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { encodeSnapshot, decodeSnapshot, MAX_ENCODED_BYTES, MAX_RAW_BYTES, SnapshotCodecError } from '../lib/feed-codec';

test('aborted codec work stops before serialization and preserves the cancellation reason',async()=>{
  const controller=new AbortController(),reason=new Error('Canceled codec');controller.abort(reason);
  await assert.rejects(encodeSnapshot({toJSON(){assert.fail('serialized after abort');}},'parts',controller.signal),error=>error===reason);
  await assert.rejects(decodeSnapshot({},'parts',controller.signal),error=>error===reason);
});
test('cancellation during actual compression and decompression rejects without a partial snapshot',async()=>{
  const value={data:'A fairly large catalog row '.repeat(50000)};
  const encoded=await encodeSnapshot(value,'parts');
  for(const operation of ['encode','decode']){
    const controller=new AbortController(),reason=new Error('Canceled stream');
    const pending=operation==='encode'?encodeSnapshot(value,'parts',controller.signal):decodeSnapshot(encoded,'parts',controller.signal);controller.abort(reason);
    await assert.rejects(pending,error=>error===reason);
  }
});

function record(bytes: Uint8Array, rawBytes: number) {
  return { encoding: 'gzip-base64', data: Buffer.from(bytes).toString('base64'), rawBytes };
}
function rawRecord(raw: Uint8Array | string) {
  const bytes = typeof raw === 'string' ? Buffer.from(raw) : raw;
  return record(gzipSync(bytes), bytes.byteLength);
}
async function rejectsCode(action: Promise<unknown>, code: string) {
  await assert.rejects(action, (error: unknown) => error instanceof SnapshotCodecError && error.code === code);
}

for (const value of [null, false, 0, -21.5, '', 'caf\u00e9 \ud83d\udecd\ufe0f', [], { products: [{ id: '123', price: 1499 }], source: 'demo' }]) {
  test(`round trip ${JSON.stringify(value).slice(0, 60)}`, async () => {
    const encoded = await encodeSnapshot(value);
    assert.equal(encoded.rawBytes, Buffer.byteLength(JSON.stringify(value)));
    assert.deepEqual(await decodeSnapshot(encoded), value);
  });
}

test('large Unicode content crossing compression chunks', async () => {
  const value = { title: 'a\u00e9\ud83d\udca5'.repeat(20_000) };
  assert.deepEqual(await decodeSnapshot(await encodeSnapshot(value)), value);
});

test('standard JSON serialization behavior remains explicit', async () => {
  assert.deepEqual(await decodeSnapshot(await encodeSnapshot({ x: undefined, y: NaN })), { y: null });
});

for (const value of [undefined, 1n, () => 1, Symbol('x')]) {
  test(`unsupported root ${typeof value}`, () => rejectsCode(encodeSnapshot(value), 'invalid_json'));
}
test('circular values rejected', async () => {
  const value: { child?: unknown } = {}; value.child = value;
  await rejectsCode(encodeSnapshot(value), 'invalid_json');
});

for (const value of [null, [], {}, { encoding: 'gzip-base64', data: '', rawBytes: 1, extra: 'x' }, { encoding: 'gzip-base64', data: 1, rawBytes: 1 }, { encoding: 'gzip-base64', data: '', rawBytes: -1 }, { encoding: 'gzip-base64', data: '', rawBytes: 1.2 }]) {
  test(`invalid envelope ${JSON.stringify(value)}`, () => rejectsCode(decodeSnapshot(value), 'invalid_record'));
}
test('unsupported encoding', () => rejectsCode(decodeSnapshot({ encoding: 'br-base64', data: '', rawBytes: 1 }), 'unsupported_encoding'));
test('encoded size rejected before base64 decoding', async (t) => {
  let calls = 0;
  const original = globalThis.atob;
  t.mock.method(globalThis, 'atob', (...args: Parameters<typeof atob>) => { calls++; return original(...args); });
  await rejectsCode(decodeSnapshot({ encoding: 'gzip-base64', data: 'A'.repeat(MAX_ENCODED_BYTES + 4), rawBytes: 1 }), 'encoded_too_large');
  assert.equal(calls, 0);
});
test('raw size rejected before decoding', () => rejectsCode(decodeSnapshot({ encoding: 'gzip-base64', data: '!!!!', rawBytes: MAX_RAW_BYTES + 1 }), 'raw_too_large'));
for (const data of ['', 'A', '!!!!', 'AAAA\nAAA', 'AA=A', '____', 'A===', 'Zh==']) {
  test(`malformed or noncanonical base64 ${JSON.stringify(data)}`, () => rejectsCode(decodeSnapshot({ encoding: 'gzip-base64', data, rawBytes: 1 }), 'invalid_base64'));
}
test('non-gzip input', () => rejectsCode(decodeSnapshot(record(Buffer.from('this is not gzip long enough'), 1)), 'invalid_gzip'));
test('reserved gzip flags rejected', async () => {
  const bytes = gzipSync('{}'); bytes[3] |= 0x20;
  await rejectsCode(decodeSnapshot(record(bytes, 2)), 'invalid_gzip');
});
test('CRC corruption rejected after valid JSON output', async () => {
  const bytes = gzipSync('{}'); bytes[bytes.length - 8] ^= 0xff;
  await rejectsCode(decodeSnapshot(record(bytes, 2)), 'invalid_gzip');
});
test('truncated header', () => rejectsCode(decodeSnapshot(record(gzipSync('{}').subarray(0, 9), 2)), 'invalid_gzip'));
test('truncated gzip with intact trailer fails at decompressor', async () => {
  const gzip = gzipSync('"'.concat('hello'.repeat(1_000), '"'));
  const bytes = Buffer.concat([gzip.subarray(0, 12), gzip.subarray(-8)]);
  await rejectsCode(decodeSnapshot(record(bytes, 5002)), 'invalid_gzip');
});
test('truncated footer', async () => {
  await assert.rejects(decodeSnapshot(record(gzipSync('{}').subarray(0, -1), 2)), SnapshotCodecError);
});
test('trailing junk with forged matching final length rejected', async () => {
  const gzip = gzipSync('{}');
  const bytes = Buffer.concat([gzip, gzip.subarray(-4)]);
  await rejectsCode(decodeSnapshot(record(bytes, 2)), 'invalid_gzip');
});
test('concatenated gzip members rejected', () => rejectsCode(decodeSnapshot(record(Buffer.concat([gzipSync('{}'), gzipSync('{}')]), 2)), 'invalid_gzip'));
test('footer size mismatch rejected', () => rejectsCode(decodeSnapshot({ ...rawRecord('{}'), rawBytes: 3 }), 'size_mismatch'));
test('understated metadata + forged footer cannot bypass streamed output limit', async () => {
  const bytes = gzipSync('"'.concat('a'.repeat(300_000), '"'));
  bytes.writeUInt32LE(10, bytes.length - 4);
  await rejectsCode(decodeSnapshot(record(bytes, 10)), 'size_mismatch');
});
test('decompression bomb is stopped by streamed raw cap despite forged footer', async () => {
  const bytes = gzipSync('"'.concat('a'.repeat(MAX_RAW_BYTES + 1_000_000), '"'));
  assert.ok(bytes.length < 30_000);
  bytes.writeUInt32LE(MAX_RAW_BYTES, bytes.length - 4);
  await rejectsCode(decodeSnapshot(record(bytes, MAX_RAW_BYTES)), 'raw_too_large');
});
test('invalid JSON', () => rejectsCode(decodeSnapshot(rawRecord('{broken')), 'invalid_json'));
test('invalid UTF8', () => rejectsCode(decodeSnapshot(rawRecord(new Uint8Array([0x22, 0xff, 0x22]))), 'invalid_json'));
test('incomplete UTF8', () => rejectsCode(decodeSnapshot(rawRecord(new Uint8Array([0x22, 0xc3]))), 'invalid_json'));
test('JSON BOM not silently ignored', () => rejectsCode(decodeSnapshot(rawRecord('\ufeff{}')), 'invalid_json'));
test('exact raw size boundary round trip', async () => {
  const value = 'a'.repeat(MAX_RAW_BYTES - 2);
  const encoded = await encodeSnapshot(value);
  assert.equal(encoded.rawBytes, MAX_RAW_BYTES);
  assert.equal(await decodeSnapshot(encoded), value);
});
test('raw size checked by UTF8 bytes, not code units', () => rejectsCode(encodeSnapshot('\u00e9'.repeat(MAX_RAW_BYTES / 2)), 'raw_too_large'));
test('raw size one byte too large', () => rejectsCode(encodeSnapshot('a'.repeat(MAX_RAW_BYTES - 1)), 'raw_too_large'));
test('incompressible payload refuses oversized durable record', () => rejectsCode(encodeSnapshot(randomBytes(1_450_000).toString('base64')), 'encoded_too_large'));
test('safe prototype property remains plain parsed data', async () => {
  const result = await decodeSnapshot(rawRecord('{"__proto__":{"polluted":true}}'));
  assert.deepEqual(result, JSON.parse('{"__proto__":{"polluted":true}}'));
  assert.equal(({} as { polluted?: boolean }).polluted, undefined);
});

test('actual 10000-row prepared catalog round trip + D1 size budget', async () => {
  const input = {rows:Array.from({length:10000},(_,i)=>({id:`deal-${i}`,title:`Product ${i}`,price:i/100,category:i%2?'electronics':'home',validUntil:1789280000000,note:'Catalog snapshot fixture '.repeat(20)}))};
  const start = performance.now();
  const encoded = await encodeSnapshot(input);
  const encodedAt = performance.now();
  const decoded = await decodeSnapshot(encoded);
  const decodedAt = performance.now();
  assert.deepEqual(decoded, input);
  const storedBytes = Buffer.byteLength(JSON.stringify(encoded));
  assert.ok(storedBytes < 2_000_000);
  console.log(JSON.stringify({ fixture: '10000-row prepared catalog', rawBytes: encoded.rawBytes, base64Bytes: encoded.data.length, storedBytes, encodeMs: Math.round(encodedAt - start), decodeMs: Math.round(decodedAt - encodedAt) }));
});
