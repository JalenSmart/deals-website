import type {Deal, SourceStatus} from '../lib/catalog';
import type {LocalReportPublic} from '../lib/local-reports';

export const NOW = Date.parse('2026-09-18T12:00:00.000Z');
export const iso = (at: number) => new Date(at).toISOString();
export function deal(patch: Partial<Deal> = {}): Deal {
  return {id: 'homedepot-penny', source: 'homedepot', retailer: 'The Home Depot', retailerId: 'homedepot',
    title: 'Synthetic penny item', category: 'tools', price: 0.01, originalPrice: 10, currency: 'USD',
    discount: 99, image: '', url: 'https://www.homedepot.com/p/Synthetic/123456789', condition: 'new',
    availability: 'unknown', firstSeen: iso(NOW - 60000), lastChecked: iso(NOW - 1000),
    availableAt: null, endsAt: null, validUntil: NOW + 60000, coupon: null, note: null,
    reference: 'Synthetic reference', ...patch};
}
export function report(patch: Partial<LocalReportPublic> = {}): LocalReportPublic {
  return {id: 'local-penny', retailerId: 'homedepot', retailerName: 'The Home Depot', productId: '123456789',
    title: 'Synthetic reviewed penny', productUrl: 'https://www.homedepot.com/p/Synthetic/123456789',
    condition: 'new', branchId: 'fixture-branch', branchName: 'Synthetic business branch', address: '1 Test Street',
    zip: '01001', outcome: 'found', priceCents: 1, referencePriceCents: 100, currency: 'USD',
    priceTerms: ['Reported register price'], observedAt: iso(NOW - 60000), reviewedAt: iso(NOW - 500),
    expiresAt: iso(NOW + 60000), aisle: 'A1', ...patch};
}
export const source: SourceStatus = {id: 'homedepot', name: 'The Home Depot', state: 'live', count: 1,
  checkedAt: iso(NOW - 1000), lastSuccess: iso(NOW - 1000), message: 'Synthetic source observation'};
