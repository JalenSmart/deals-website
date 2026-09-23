import type {PennyEntry} from './penny-deals';

export type PennyLocalStore = {
  id: string; retailerId: string; retailerName: string; name: string;
  branchId?: string; street: string; zip: string; phone: string; url: string;
  checkInstructions: string;
};

// Directory research dates describe addresses, never inventory freshness.
export const PENNY_LOCAL_DIRECTORY_RESEARCHED = '2026-09-18';
export const pennyLocalStores: readonly PennyLocalStore[] = [
  {id: 'homedepot-3655', retailerId: 'homedepot', retailerName: 'Home Depot', name: 'Jacksonville #3655', branchId: '3655', street: '479 Western Blvd', zip: '28546', phone: '910-346-3074', url: 'https://www.homedepot.com/l/Jacksonville/NC/Jacksonville/28546/3655', checkInstructions: 'Choose Jacksonville #3655 on the product page, then check pickup availability for the exact Internet number or store SKU. The online price may differ from the register.'},
  {id: 'dollargeneral-piney-green', retailerId: 'dollargeneral', retailerName: 'Dollar General', name: 'Piney Green Road', street: '1512 Piney Green Rd', zip: '28546', phone: '910-378-2360', url: 'https://www.dollargeneral.com/store-directory/nc/jacksonville', checkInstructions: 'Select 1512 Piney Green Rd in the DG app and scan the exact UPC. Match size and variant; a report from another store does not establish this store’s price.'},
  {id: 'dollartree-le-jeune', retailerId: 'dollartree', retailerName: 'Dollar Tree', name: 'Le Jeune Boulevard', street: '2145 Le Jeune Blvd', zip: '28546', phone: '910-939-8990', url: 'https://locations.dollartree.com/nc/jacksonville/2145-le-jeune-blvd', checkInstructions: 'Match the exact item and check its in-store price. This official branch page supplies location details, not item-level shelf inventory.'},
  {id: 'dollartree-western-plaza', retailerId: 'dollartree', retailerName: 'Dollar Tree', name: 'Western Plaza', street: '2085 N Marine Blvd', zip: '28546', phone: '910-915-4929', url: 'https://locations.dollartree.com/nc/jacksonville/2085-n-marine-blvd', checkInstructions: 'Match the exact item and check its in-store price. This official branch page supplies location details, not item-level shelf inventory.'},
  {id: 'lowes-0556', retailerId: 'lowes', retailerName: 'Lowe’s', name: 'Jacksonville #0556', branchId: '0556', street: '1255 Western Blvd', zip: '28546', phone: '910-938-9100', url: 'https://www.lowes.com/store/NC-Jacksonville/0556', checkInstructions: 'Set Jacksonville #0556 as your store, then match the item number and pickup availability. A two-cent markdown does not qualify as a penny item.'},
  {id: 'walmart-1298', retailerId: 'walmart', retailerName: 'Walmart', name: 'N Marine Blvd Supercenter #1298', branchId: '1298', street: '2025 N Marine Blvd', zip: '28546', phone: '910-455-2358', url: 'https://www.walmart.com/store/1298-jacksonville-nc', checkInstructions: 'Select the N Marine Blvd store and check the exact variant with pickup selected. Shipping stock and marketplace sellers do not establish this branch’s stock.'},
  {id: 'walmart-7137', retailerId: 'walmart', retailerName: 'Walmart', name: 'Western Blvd Neighborhood Market #7137', branchId: '7137', street: '4250 Western Blvd', zip: '28546', phone: '910-467-0977', url: 'https://www.walmart.com/store/7137-jacksonville-nc', checkInstructions: 'Select the Western Blvd Neighborhood Market and check the exact variant with pickup selected. Shipping availability does not establish store inventory.'},
  {id: 'jcpenney-2231', retailerId: 'jcpenney', retailerName: 'JCPenney', name: 'Jacksonville Mall #2231', branchId: '2231', street: '311 Jacksonville Mall', zip: '28546', phone: '910-577-1074', url: 'https://www.jcpenney.com/locations/nc/jacksonville/clothing-stores-jacksonville-nc-2231.html', checkInstructions: 'Choose Jacksonville Mall and the exact size and color on the product page. Promotion terms and branch availability must both match.'},
  {id: 'popshelf-24562', retailerId: 'popshelf', retailerName: 'pOpshelf', name: 'Yopp Road #24562', branchId: '24562', street: '550 Yopp Rd', zip: '28540', phone: '910-526-0791', url: 'https://www.popshelf.com/store/24562', checkInstructions: 'Select the Yopp Road store and match the exact UPC. This branch is in nearby ZIP 28540; a 28546-only feed does not include its reports.'},
];

export function localStoreAddress(store: PennyLocalStore) {
  return `${store.street}, Jacksonville, NC ${store.zip}`;
}
export function localStoreDirections(store: PennyLocalStore) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${store.retailerName}, ${localStoreAddress(store)}`)}`;
}
function normalizeBranch(value: string) {
  const id = value.trim().replace(/^#/, '');
  return /^\d+$/.test(id) ? id.replace(/^0+(?=\d)/, '') : id.toLowerCase();
}
function normalizeAddress(value: string) {
  return value.toLowerCase().replace(/\b(north|boulevard|road)\b/g, word => ({north: 'n', boulevard: 'blvd', road: 'rd'}[word]!))
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

export function matchesPennyBranch(entry: PennyEntry, store: PennyLocalStore) {
  if (entry.retailerId !== store.retailerId || entry.zip && entry.zip !== store.zip) return false;
  if (entry.branchId && store.branchId) return normalizeBranch(entry.branchId) === normalizeBranch(store.branchId);
  // An address fallback requires the full city/state/ZIP or the exact street plus a separate ZIP.
  // Never infer a branch from ZIP, retailer name or an unverified internal directory key.
  if (!entry.address) return false;
  const address = normalizeAddress(entry.address);
  return address === normalizeAddress(localStoreAddress(store)) ||
    (entry.zip === store.zip && address === normalizeAddress(store.street));
}

export function pennyBranchEvidence(entries: readonly PennyEntry[], store: PennyLocalStore, now: number) {
  return entries.filter(entry => {
    const observed = Date.parse(entry.observedAt), discovered = Date.parse(entry.discoveredAt);
    return entry.currency === 'USD' && entry.priceCents === 1 && matchesPennyBranch(entry, store) &&
      Number.isFinite(observed) && observed <= now && now - observed < 24 * 60 * 60 * 1000 &&
      Number.isFinite(discovered) && discovered <= now &&
      (entry.expiresAt === null || Date.parse(entry.expiresAt) > now);
  }).sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt));
}

export const homeDepotLocalResearch = {
  checkedOn: '2026-09-18',
  sourceUrl: 'https://www.pennycentral.com/penny-list',
  result: 'Official product pages showed online prices without a selected store. Jacksonville #3655 stock and register prices could not be verified.',
  products: [
    {title: 'RYOBI ONE+ 18V 6 gal. wet/dry vacuum', sku: '1008625777', internetId: '322603585', publicPrice: '$159.00', url: 'https://www.homedepot.com/p/RYOBI-ONE-18V-Cordless-6-Gal-Wet-Dry-Vacuum-Tool-Only-PCL735B/322603585'},
    {title: 'RYOBI FRAMEWORK workbench kit', sku: '1014920208', internetId: '339190761', publicPrice: '$99.98', url: 'https://www.homedepot.com/p/RYOBI-FRAMEWORK-Customizable-Workbench-Kit-Garage-Wood-Work-Table-STM420K/339190761'},
  ],
} as const;
