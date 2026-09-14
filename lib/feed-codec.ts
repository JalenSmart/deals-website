export const MAX_ENCODED_BYTES = 1_800_000;
export const MAX_RAW_BYTES = 24_000_000;
export const MAX_COMPRESSED_BYTES = (MAX_ENCODED_BYTES / 4) * 3;
export const MAX_MULTIPART_ENCODED_BYTES = 32_100_000;
function encodedLimit(storage:'record'|'parts'){return storage==='parts'?MAX_MULTIPART_ENCODED_BYTES:MAX_ENCODED_BYTES;}

export interface EncodedSnapshot {
  encoding: 'gzip-base64';
  data: string;
  rawBytes: number;
}

export type SnapshotCodecErrorCode =
  | 'invalid_record' | 'unsupported_encoding' | 'invalid_json'
  | 'raw_too_large' | 'encoded_too_large' | 'invalid_base64'
  | 'invalid_gzip' | 'size_mismatch';

export class SnapshotCodecError extends Error {
  readonly code: SnapshotCodecErrorCode;
  constructor(code: SnapshotCodecErrorCode) {
    super(`Snapshot codec: ${code}`);
    this.code = code;
    this.name = 'SnapshotCodecError';
  }
}

function fail(code: SnapshotCodecErrorCode): never {
  throw new SnapshotCodecError(code);
}

function byteStream(bytes: Uint8Array<ArrayBuffer>, chunkBytes = 16_384): ReadableStream<BufferSource> {
  let offset = 0;
  return new ReadableStream<BufferSource>({
    pull(controller) {
      if (offset >= bytes.length) { controller.close(); return; }
      const end = Math.min(offset + chunkBytes, bytes.length);
      controller.enqueue(bytes.subarray(offset, end));
      offset = end;
    },
  });
}

async function collectCompressed(stream: ReadableStream<Uint8Array>,maxEncodedBytes=MAX_ENCODED_BYTES,signal?:AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  const reader = stream.getReader();
  let cancellation:Promise<void>|undefined;
  const cancel=()=>{cancellation??=reader.cancel().catch(()=>{});};
  signal?.addEventListener('abort',cancel,{once:true});
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      signal?.throwIfAborted();
      const { value, done } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > maxEncodedBytes / 4 * 3) fail('encoded_too_large');
      chunks.push(value);
    }
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal?.removeEventListener('abort',cancel);
    if(cancellation)await cancellation;
    reader.releaseLock();
  }
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.byteLength; }
  return output;
}

function encodeBase64(bytes: Uint8Array,maxEncodedBytes=MAX_ENCODED_BYTES): string {
  const parts: string[] = [];
  // Each chunk is divisible by three, so only the final chunk gets padding.
  for (let start = 0; start < bytes.length; start += 24_576) {
    const end = Math.min(start + 24_576, bytes.length);
    let binary = '';
    for (let index = start; index < end; index++) binary += String.fromCharCode(bytes[index]);
    parts.push(btoa(binary));
  }
  const data = parts.join('');
  if (data.length > maxEncodedBytes) fail('encoded_too_large');
  return data;
}

function decodeBase64(data: string): Uint8Array<ArrayBuffer> {
  if (!data.length || data.length % 4 !== 0) fail('invalid_base64');
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  if (/[^A-Za-z0-9+/]/.test(data.slice(0, data.length - padding))) fail('invalid_base64');
  let binary: string;
  try { binary = atob(data); } catch { fail('invalid_base64'); }
  // Reject noncanonical pad bits as well as alternate alphabets/whitespace.
  if (btoa(binary) !== data) fail('invalid_base64');
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export async function encodeSnapshot(value: unknown,storage:'record'|'parts'='record',signal?:AbortSignal): Promise<EncodedSnapshot> {
  signal?.throwIfAborted();
  let json: string | undefined;
  try { json = JSON.stringify(value); } catch { fail('invalid_json'); }
  if (json === undefined) fail('invalid_json');
  if (json.length > MAX_RAW_BYTES) fail('raw_too_large');
  const raw = new TextEncoder().encode(json) as Uint8Array<ArrayBuffer>;
  if (raw.byteLength > MAX_RAW_BYTES) fail('raw_too_large');
  const limit=encodedLimit(storage);
  signal?.throwIfAborted();
  const compressed = await collectCompressed(byteStream(raw).pipeThrough(new CompressionStream('gzip')),limit,signal);
  signal?.throwIfAborted();
  const data=encodeBase64(compressed,limit);
  signal?.throwIfAborted();
  return { encoding: 'gzip-base64', data, rawBytes: raw.byteLength };
}

export async function decodeSnapshot(record: unknown,storage:'record'|'parts'='record',signal?:AbortSignal): Promise<unknown> {
  signal?.throwIfAborted();
  if (record === null || typeof record !== 'object' || Array.isArray(record)) fail('invalid_record');
  const keys = Object.keys(record);
  if (keys.length !== 3 || !keys.includes('encoding') || !keys.includes('data') || !keys.includes('rawBytes')) fail('invalid_record');
  const input = record as Record<string, unknown>;
  if (input.encoding !== 'gzip-base64') fail('unsupported_encoding');
  if (typeof input.data !== 'string' || !Number.isSafeInteger(input.rawBytes) || (input.rawBytes as number) < 1) fail('invalid_record');
  const rawBytes = input.rawBytes as number;
  if (input.data.length > encodedLimit(storage)) fail('encoded_too_large');
  if (rawBytes > MAX_RAW_BYTES) fail('raw_too_large');
  const bytes = decodeBase64(input.data);
  signal?.throwIfAborted();
  if (bytes.length < 18 || bytes[0] !== 0x1f || bytes[1] !== 0x8b || bytes[2] !== 8 || (bytes[3] & 0xe0) !== 0) fail('invalid_gzip');
  // ISIZE is modulo 2^32; our raw limit is smaller, so it must match exactly.
  const footerSize = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(bytes.length - 4, true);
  if (footerSize !== rawBytes) fail('size_mismatch');

  // Bound input chunks too: some runtimes expand one entire input write before
  // exposing output to the reader, even when a decompressed size cap exists.
  const reader = byteStream(bytes, 1_024).pipeThrough(new DecompressionStream('gzip')).getReader();
  let cancellation:Promise<void>|undefined;
  const cancel=()=>{cancellation??=reader.cancel().catch(()=>{});};
  signal?.addEventListener('abort',cancel,{once:true});
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const parts: string[] = [];
  let seen = 0;
  try {
    for (;;) {
      signal?.throwIfAborted();
      const { value, done } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      seen += value.byteLength;
      if (seen > MAX_RAW_BYTES) fail('raw_too_large');
      if (seen > rawBytes) fail('size_mismatch');
      try { parts.push(decoder.decode(value, { stream: true })); } catch { fail('invalid_json'); }
    }
    if (seen !== rawBytes) fail('size_mismatch');
    try { parts.push(decoder.decode()); } catch { fail('invalid_json'); }
  } catch (error) {
    cancel();
    signal?.throwIfAborted();
    if (error instanceof SnapshotCodecError) throw error;
    fail('invalid_gzip');
  } finally {
    signal?.removeEventListener('abort',cancel);
    if(cancellation)await cancellation;
    reader.releaseLock();
  }
  // Finish the stream first: gzip checksum/truncation failures can arrive late.
  signal?.throwIfAborted();
  let value:unknown;
  try { value=JSON.parse(parts.join('')); } catch { fail('invalid_json'); }
  signal?.throwIfAborted();return value;
}
