"use client";

import {useId} from 'react';
import {ArrowUpRight, ChevronDown, MapPin, Navigation, Package, Store} from 'lucide-react';
import type {PennyEntry} from '../lib/penny-deals';
import {homeDepotLocalResearch, localStoreAddress, localStoreDirections, pennyBranchEvidence, pennyLocalStores, PENNY_LOCAL_DIRECTORY_RESEARCHED} from '../lib/penny-local-stores';
import './penny-local-stores.css';

export type PennyLocalStoresProps = {entries: readonly PennyEntry[]; zip?: string | null; retailerId?: string; now: number};

export default function PennyLocalStores({entries, zip, retailerId, now}: PennyLocalStoresProps) {
  const titleId = useId();
  if (zip !== '28546') return null;
  const stores = pennyLocalStores.filter(store => !retailerId || retailerId === 'all' || store.retailerId === retailerId);
  if (!stores.length) return null;
  return <section className="penny-local" aria-labelledby={titleId}>
    <header className="penny-local-heading"><div><span><MapPin size={13} aria-hidden="true"/> JACKSONVILLE, NC</span><h3 id={titleId}>Your stores around 28546</h3></div><span className="penny-local-directory-label">{stores.length} {stores.length === 1 ? 'branch' : 'branches'}</span></header>
    <p className="penny-local-intro">Official store locations, with penny observations matched to the actual branch. Missing evidence means stock is unknown.</p>
    <div className="penny-local-grid">{stores.map(store => {
      const evidence = pennyBranchEvidence(entries, store, now);
      return <article key={store.id} className="penny-local-card">
        <div className="penny-local-card-heading"><span className="penny-local-store-icon"><Store size={17} aria-hidden="true"/></span><div><h4>{store.retailerName}</h4><p>{store.name}</p></div></div>
        <p className="penny-local-address">{localStoreAddress(store)}</p>
        {store.zip !== zip && <p className="penny-local-nearby">Nearby ZIP {store.zip}</p>}
        <div className={`penny-local-evidence ${evidence.length ? 'has-evidence' : ''}`}><Package size={14} aria-hidden="true"/><div><strong>{evidence.length ? `${evidence.length} recent branch ${evidence.length === 1 ? 'observation' : 'observations'}` : 'Penny stock unknown'}</strong><p>{evidence.length ? 'Dated price evidence; remaining shelf stock may change.' : 'No current branch-matched penny evidence in this feed.'}</p></div></div>
        {evidence.length > 0 && <ul className="penny-local-observations">{evidence.slice(0, 3).map(entry => <li key={entry.id}><strong>{entry.title}</strong><span>{entry.kind === 'local-report' ? 'Reviewed local report' : 'Advertised price'} · $0.01</span>{entry.productId && <span>Product reference: {entry.productId}</span>}<time dateTime={entry.observedAt}>{new Date(entry.observedAt).toLocaleString(undefined, {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'})}</time></li>)}</ul>}
        <details className="penny-local-check"><summary><ChevronDown size={13} aria-hidden="true"/>How to check this branch</summary><p>{store.checkInstructions}</p><p>Store phone: <a href={`tel:+1${store.phone.replace(/-/g, '')}`}>{store.phone}</a></p></details>
        <div className="penny-local-links"><a href={store.url} target="_blank" rel="noopener noreferrer">Official store<ArrowUpRight size={13} aria-hidden="true"/></a><a href={localStoreDirections(store)} target="_blank" rel="noopener noreferrer">Directions<Navigation size={12} aria-hidden="true"/></a></div>
      </article>;
    })}</div>
    {stores.some(store => store.retailerId === 'homedepot') && <details className="penny-local-research"><summary><ChevronDown size={14} aria-hidden="true"/><span>Home Depot product checks <small>Research from Sep 18, 2026</small></span></summary><div><p>{homeDepotLocalResearch.result} These <a href={homeDepotLocalResearch.sourceUrl} target="_blank" rel="noopener noreferrer">community penny leads</a> are not local penny findings.</p><ul>{homeDepotLocalResearch.products.map(product => <li key={product.sku}><div><strong>{product.title}</strong><span>Store SKU {product.sku} · Internet #{product.internetId}</span><span>Public online price at research: {product.publicPrice} · Local stock unknown</span></div><a href={product.url} target="_blank" rel="noopener noreferrer">Open product<ArrowUpRight size={13} aria-hidden="true"/></a></li>)}</ul><p>On Home Depot, select Jacksonville #3655 at 479 Western Blvd before checking pickup stock. Opening a product link does not select the store automatically.</p></div></details>}
    <p className="penny-local-footnote">Store directory researched <time dateTime={PENNY_LOCAL_DIRECTORY_RESEARCHED}>Sep 18, 2026</time>. Branch evidence is limited to the last 24 hours and its recorded expiry. Directory checks are not inventory checks.</p>
  </section>;
}
