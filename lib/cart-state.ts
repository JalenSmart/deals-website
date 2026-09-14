import {normalizePriceConditions,type CartPriceConditions} from './cart-price-conditions';
import {isCatalogListingId} from './cart-identity';
export const CART_SCHEMA = Object.freeze({
  version: 1, retailer: 'walmart', maxLines: 50, maxUnits: 500, maxQuantity: 99,
  maxUnitPriceCents: 100_000_000, maxTitleLength: 500, maxReferences: 8,
  maxSerializedBytes: 192_000, storageKey: 'price-deals:walmart-cart:v1',
  entrySources: Object.freeze(['catalog', 'manual'] as const),
} as const);

export type CartLine = Readonly<{
  key: string; title: string; itemId: string | null; sellerId: string | null;
  variantId: string | null; listingOfferId?: string | null; unitPriceCents: number | null; quantity: number;
  entrySource: 'catalog' | 'manual'; checkedAt: string | null;
  referenceIds: readonly string[]; priceConditions?:CartPriceConditions;
}>;
export type CartState = Readonly<{version: 1; retailer: 'walmart'; items: readonly CartLine[]}>;
export type CartIssue = Readonly<{code: string; path: string; message: string}>;
export type Result<T> = Readonly<{ok: true; value: T; notices: readonly CartIssue[]}> |
  Readonly<{ok: false; errors: readonly CartIssue[]}>;
export type NormalizeOptions = Readonly<{now?: number; knownReferenceIds?: ReadonlySet<string>}>;
export type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type StorageRead = Readonly<{status: 'empty' | 'restored'; state: CartState; persistenceAvailable: true; notices: readonly CartIssue[]}> |
  Readonly<{status: 'invalid' | 'unavailable'; state: null; persistenceAvailable: boolean; errors: readonly CartIssue[]}>;
export type StorageWrite = Readonly<{ok: true; state: CartState; persistenceAvailable: true; unsaved: false; notices: readonly CartIssue[]}> |
  Readonly<{ok: false; persistenceAvailable: boolean; unsaved: true; errors: readonly CartIssue[]}>;

const ok = <T>(value: T, notices: readonly CartIssue[] = []): Result<T> => Object.freeze({ok: true, value, notices: Object.freeze([...notices])});
const issue = (code: string, path: string, message: string): CartIssue => Object.freeze({code, path, message});
class Invalid extends Error { constructor(readonly issue: CartIssue) { super(issue.message); } }
function invalid(code: string, path: string, message: string): never { throw new Invalid(issue(code, path, message)); }
const failed = (error: unknown): Result<never> => Object.freeze({ok: false, errors: Object.freeze([
  error instanceof Invalid ? error.issue : issue('invalid_object', '', 'The cart contains an unreadable object.'),
])});
const controls = /[\u0000-\u001f\u007f]/;
const itemPattern = /^[1-9]\d{0,19}$/;
const opaquePattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;

function plain(value: unknown, fields: readonly string[], required: readonly string[], path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('invalid_object', path, 'Expected an object.');
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) invalid('invalid_prototype', path, 'Custom object prototypes are not accepted.');
  const descriptors = Object.getOwnPropertyDescriptors(value);
  for (const key of Reflect.ownKeys(descriptors)) {
    if (typeof key !== 'string' || !fields.includes(key)) invalid('unexpected_field', path, 'The cart contains an unsupported field.');
    if (!('value' in descriptors[key])) invalid('accessor_field', path + '.' + key, 'Computed fields are not accepted.');
  }
  for (const key of required) if (!Object.hasOwn(descriptors, key)) invalid('missing_field', path + '.' + key, 'A required cart field is missing.');
  const result: Record<string, unknown> = Object.create(null);
  for (const key of Object.keys(descriptors)) result[key] = descriptors[key].value;
  return result;
}
function array(value: unknown, max: number, path: string): unknown[] {
  if (!Array.isArray(value) || value.length > max) invalid('array_limit', path, `At most ${max} entries are allowed.`);
  if (Object.getPrototypeOf(value) !== Array.prototype) invalid('invalid_prototype', path, 'Custom array prototypes are not accepted.');
  for (const key of Reflect.ownKeys(value)) {
    if (key === 'length') continue;
    if (typeof key !== 'string' || !/^(?:0|[1-9]\d*)$/.test(key) || Number(key) >= value.length) invalid('unexpected_field', path, 'Array properties are not accepted.');
    if (!('value' in Object.getOwnPropertyDescriptor(value, key)!)) invalid('accessor_field', path, 'Computed array entries are not accepted.');
  }
  const result: unknown[] = [];
  for (let i = 0; i < value.length; i++) {
    if (!Object.hasOwn(value, i)) invalid('sparse_array', path, 'Missing array entries are not accepted.');
    result.push(Object.getOwnPropertyDescriptor(value, i)!.value);
  }
  return result;
}
function text(value: unknown, max: number, path: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max || controls.test(value)) invalid('invalid_text', path, `Enter 1–${max} characters without control characters.`);
  return value.trim();
}
function opaque(value: unknown, path: string): string {
  if (typeof value !== 'string' || !opaquePattern.test(value)) invalid('invalid_id', path, 'Use a bounded opaque reference ID.');
  return value;
}
function identity(value: unknown, path: string, max = 160): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || value.length > max || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value)) invalid('invalid_id', path, 'Use a bounded opaque reference ID.');
  return value;
}
function integer(value: unknown, min: number, max: number, path: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max) invalid('invalid_integer', path, `Enter a whole number from ${min} to ${max}.`);
  return value as number;
}
function checked(value: unknown, now: number, path: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) invalid('invalid_time', path, 'Use a UTC timestamp or leave the check time unknown.');
  const timestamp = Date.parse(value);
  if (!Number.isSafeInteger(timestamp) || timestamp < 0 || timestamp > now + 300_000) invalid('invalid_time', path, 'The check time is invalid or in the future.');
  const canonical = new Date(timestamp).toISOString();
  if (canonical !== (value.includes('.') ? value : value.replace('Z', '.000Z'))) invalid('invalid_time', path, 'The check time is not a real calendar date.');
  return canonical;
}
const fields = ['key', 'title', 'itemId', 'sellerId', 'variantId', 'listingOfferId', 'unitPriceCents', 'quantity', 'entrySource', 'checkedAt', 'referenceIds', 'priceConditions'] as const;
function line(value: unknown, index: number, options: NormalizeOptions, now: number): CartLine {
  const path = `items[${index}]`;
  const row = plain(value, fields, ['key', 'title', 'unitPriceCents', 'quantity', 'entrySource'], path);
  const itemId = row.itemId === null || row.itemId === undefined ? null : row.itemId;
  if (itemId !== null && (typeof itemId !== 'string' || !itemPattern.test(itemId))) invalid('invalid_item_id', path + '.itemId', 'Enter a positive Walmart item number of up to 20 digits.');
  if (row.entrySource !== 'catalog' && row.entrySource !== 'manual') invalid('invalid_entry_source', path + '.entrySource', 'Choose catalog or manual entry.');
  const refs = array(row.referenceIds ?? [], CART_SCHEMA.maxReferences, path + '.referenceIds').map((id, i) => opaque(id, `${path}.referenceIds[${i}]`));
  if (refs.some(id => id.startsWith('wm1_') && !isCatalogListingId(id)) || refs.filter(isCatalogListingId).length > 1) invalid('invalid_catalog_scope', path + '.referenceIds', 'Keep one valid saved Walmart listing reference per line.');
  if (new Set(refs).size !== refs.length) invalid('duplicate_reference', path + '.referenceIds', 'Reference IDs must be distinct.');
  if (options.knownReferenceIds && refs.some(id => !options.knownReferenceIds!.has(id))) invalid('unknown_reference', path + '.referenceIds', 'A referenced catalog item or offer is no longer available. Review it before importing.');
  let priceConditions:CartPriceConditions|undefined;try{priceConditions=normalizePriceConditions(row.priceConditions);}catch{invalid('invalid_price_conditions',path+'.priceConditions','Review the saved membership, condition and source-area details.');}
  return Object.freeze({key: opaque(row.key, path + '.key'), title: text(row.title, CART_SCHEMA.maxTitleLength, path + '.title'), itemId: itemId as string | null,
    sellerId: identity(row.sellerId, path + '.sellerId'), variantId: identity(row.variantId, path + '.variantId', 200), listingOfferId: identity(row.listingOfferId, path + '.listingOfferId', 200),
    unitPriceCents: row.unitPriceCents === null ? null : integer(row.unitPriceCents, 0, CART_SCHEMA.maxUnitPriceCents, path + '.unitPriceCents'),
    quantity: integer(row.quantity, 1, CART_SCHEMA.maxQuantity, path + '.quantity'), entrySource: row.entrySource,
    checkedAt: checked(row.checkedAt, now, path + '.checkedAt'), referenceIds: Object.freeze(refs),...(priceConditions?{priceConditions}:{}),
  });
}

export function emptyCart(): CartState { return Object.freeze({version: 1, retailer: 'walmart', items: Object.freeze([])}); }

/** Unknown seller/variant/product identity never implies equality with another line. */
export function normalize(value: unknown, options: NormalizeOptions = {}): Result<CartState> {
  try {
    const now = options.now ?? Date.now();
    integer(now, 1, Number.MAX_SAFE_INTEGER - 300_000, 'now');
    const input = plain(value, ['version', 'retailer', 'items'], ['version', 'retailer', 'items'], '');
    if (input.version !== 1) invalid('unsupported_version', 'version', 'This saved cart version is not supported.');
    if (input.retailer !== 'walmart') invalid('wrong_retailer', 'retailer', 'This planner accepts Walmart carts.');
    const raw = array(input.items, CART_SCHEMA.maxLines, 'items');
    const rows = raw.map((entry, index) => line(entry, index, options, now));
    if (new Set(rows.map(row => row.key)).size !== rows.length) invalid('duplicate_key', 'items', 'Each cart line needs a distinct key.');
    if (rows.reduce((sum, row) => sum + row.quantity, 0) > CART_SCHEMA.maxUnits) invalid('unit_limit', 'items', 'The basket can contain at most 500 units.');
    const items: CartLine[] = [], identities = new Map<string, number>(), notices: CartIssue[] = [];
    for (const row of rows) {
      const completeIdentity = row.itemId !== null && row.sellerId !== null && row.variantId !== null && row.listingOfferId != null;
      const identityKey = completeIdentity ? JSON.stringify([row.itemId, row.sellerId, row.variantId, row.listingOfferId, catalogListingIdFromReferences(row.referenceIds) ?? null]) : null;
      const position = identityKey === null ? undefined : identities.get(identityKey);
      if (position === undefined) { if (identityKey !== null) identities.set(identityKey, items.length); items.push(row); continue; }
      const previous = items[position];
      const sharedObservation = previous.entrySource === 'catalog' && row.entrySource === 'catalog' && previous.checkedAt !== null && row.checkedAt !== null;
      if (previous.title !== row.title || previous.unitPriceCents !== row.unitPriceCents || previous.entrySource !== row.entrySource || (previous.checkedAt !== row.checkedAt && !sharedObservation) || JSON.stringify(previous.priceConditions??null)!==JSON.stringify(row.priceConditions??null))
        invalid('conflicting_duplicate', 'items', 'The same product, seller, variant and listing offer has conflicting price, eligibility or entry details. Review those lines before combining.');
      const quantity = previous.quantity + row.quantity;
      if (quantity > CART_SCHEMA.maxQuantity) invalid('merged_quantity_limit', 'items', 'Combined quantity for an exact item exceeds 99.');
      const refs = [...new Set([...previous.referenceIds, ...row.referenceIds])];
      if (refs.length > CART_SCHEMA.maxReferences) invalid('reference_limit', 'items', 'Combined item references exceed the limit.');
      const checkedAt = sharedObservation && Date.parse(row.checkedAt!) > Date.parse(previous.checkedAt!) ? row.checkedAt : previous.checkedAt;
      items[position] = Object.freeze({...previous, quantity, checkedAt, referenceIds: Object.freeze(refs)});
      notices.push(issue('merged_duplicate', 'items', 'Exact product, seller, variant and listing offer lines were combined; the first line key was retained.'));
    }
    return ok(Object.freeze({version: 1, retailer: 'walmart', items: Object.freeze(items)}), notices);
  } catch (error) { return failed(error); }
}

export function restore(serialized: string | null, options: NormalizeOptions = {}): Result<CartState> {
  if (serialized === null) return ok(emptyCart());
  if (typeof serialized !== 'string' || serialized.length > CART_SCHEMA.maxSerializedBytes || new TextEncoder().encode(serialized).byteLength > CART_SCHEMA.maxSerializedBytes)
    return failed(new Invalid(issue('storage_size', '', 'The saved cart exceeds the supported size.')));
  let input: unknown; try { input = JSON.parse(serialized); } catch { return failed(new Invalid(issue('invalid_json', '', 'The saved cart is not valid JSON.'))); }
  return normalize(input, options);
}

/** No network request: only a canonical product number and stripped URL are returned. */
export function parseWalmartProduct(value: unknown): Result<Readonly<{itemId: string; url: string}>> {
  try {
    const raw = text(value, 2048, 'product');
    let itemId: string;
    if (itemPattern.test(raw)) itemId = raw;
    else {
      if (!/^https:\/\/(?:www\.)?walmart\.com(?=\/|[?#]|$)/i.test(raw) || raw.includes('\\')) invalid('invalid_product_url', 'product', 'Paste a Walmart HTTPS product URL or its item number.');
      const url = new URL(raw);
      if (url.protocol !== 'https:' || !['walmart.com', 'www.walmart.com'].includes(url.hostname) || url.username || url.password || url.port) invalid('invalid_product_url', 'product', 'Paste a Walmart HTTPS product URL.');
      const rawPath = raw.replace(/^https:\/\/[^/?#]+/i, '').split(/[?#]/, 1)[0];
      if (rawPath.split('/').some(segment => { try { const decoded = decodeURIComponent(segment); return decoded === '.' || decoded === '..' || decoded.includes('/') || decoded.includes('\\'); } catch { return true; } })) invalid('invalid_product_url', 'product', 'Use the direct Walmart product URL.');
      const match = /^\/ip\/(?:[^/]{1,500}\/)?([1-9]\d{0,19})\/?$/.exec(url.pathname);
      if (!match) invalid('invalid_product_url', 'product', 'Use a Walmart /ip/ product URL with its numeric item ID.');
      itemId = match[1];
    }
    return ok(Object.freeze({itemId, url: `https://www.walmart.com/ip/${itemId}`}));
  } catch (error) { return failed(error); }
}

export function createStorageAdapter(storage: StoragePort | (() => StoragePort), options: NormalizeOptions = {}) {
  const port = () => typeof storage === 'function' ? storage() : storage;
  return Object.freeze({
    read(): StorageRead {
      let raw: string | null;
      try { raw = port().getItem(CART_SCHEMA.storageKey); }
      catch { return Object.freeze({status: 'unavailable', state: null, persistenceAvailable: false, errors: Object.freeze([issue('storage_unavailable', '', 'Browser storage is unavailable. Changes will remain in this tab only.')])}); }
      const parsed = restore(raw, options);
      if (!parsed.ok) return Object.freeze({status: 'invalid', state: null, persistenceAvailable: true, errors: parsed.errors});
      return Object.freeze({status: raw === null ? 'empty' : 'restored', state: parsed.value, persistenceAvailable: true, notices: parsed.notices});
    },
    write(value: unknown): StorageWrite {
      const parsed = normalize(value, options);
      if (!parsed.ok) return Object.freeze({ok: false, persistenceAvailable: true, unsaved: true, errors: parsed.errors});
      const serialized = JSON.stringify(parsed.value);
      if (new TextEncoder().encode(serialized).byteLength > CART_SCHEMA.maxSerializedBytes) return Object.freeze({ok: false, persistenceAvailable: true, unsaved: true, errors: Object.freeze([issue('storage_size', '', 'The cart is too large to save.')])});
      try { port().setItem(CART_SCHEMA.storageKey, serialized); }
      catch { return Object.freeze({ok: false, persistenceAvailable: false, unsaved: true, errors: Object.freeze([issue('storage_write_failed', '', 'This cart could not be saved. Keep this tab open or export it before leaving.')])}); }
      return Object.freeze({ok: true, state: parsed.value, persistenceAvailable: true, unsaved: false, notices: parsed.notices});
    },
    clear(): Readonly<{ok: true; persistenceAvailable: true}> | Readonly<{ok: false; persistenceAvailable: false; errors: readonly CartIssue[]}> {
      try { port().removeItem(CART_SCHEMA.storageKey); return Object.freeze({ok: true, persistenceAvailable: true}); }
      catch { return Object.freeze({ok: false, persistenceAvailable: false, errors: Object.freeze([issue('storage_clear_failed', '', 'The saved cart could not be removed. Browser storage is unavailable.')])}); }
    },
  });
}

/** Price-only edits keep identity references; renaming already clears them. */
export function catalogListingIdFromReferences(referenceIds: readonly string[]): string | undefined {
  const scoped = referenceIds.filter(isCatalogListingId);
  return scoped.length === 1 ? scoped[0] : undefined;
}
