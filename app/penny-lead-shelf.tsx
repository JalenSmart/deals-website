"use client";

import {useId, useState} from 'react';
import {ArrowUpRight, Check, Copy, MapPin, Package, RefreshCw} from 'lucide-react';
import type {PennyLead} from '../lib/penny-leads';
import {usePennyLeads} from './use-penny-leads';
import './penny-lead-shelf.css';

export type PennyLeadShelfProps = {retailerId: string; zip?: string};
function reportDate(lead: PennyLead) {
  return lead.reportedAt.precision === 'day'
    ? new Date(`${lead.reportedAt.value}T12:00:00Z`).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'})
    : new Date(lead.reportedAt.value).toLocaleString(undefined, {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
}
export default function PennyLeadShelf(props: PennyLeadShelfProps) {
  return <PennyLeadShelfContent key={props.retailerId} {...props}/>;
}
function PennyLeadShelfContent({retailerId, zip}: PennyLeadShelfProps) {
  const feed = usePennyLeads(retailerId), titleId = useId();
  const [limit, setLimit] = useState(12), [ncOnly, setNcOnly] = useState(false);
  if (!['homedepot', 'dollargeneral', 'all'].includes(retailerId)) return null;
  const leads = (feed.data?.leads || []).filter(lead => feed.now - Date.parse(lead.lastSeenAt) < 86400000 && feed.now - Date.parse(lead.reportedAt.value) < 30 * 86400000 && (!ncOnly || lead.states.includes('NC')));
  const hasNC = feed.data?.leads.some(lead => lead.states.includes('NC'));
  return <section className="penny-leads" aria-labelledby={titleId}>
    <header><div><span className="penny-leads-kicker">PRODUCT LEADS</span><h3 id={titleId}>Reported penny items to check</h3></div><span className="penny-leads-count">{leads.length} leads</span></header>
    <p className="penny-leads-intro">Exact products reported by community and publisher sources. These reports do not verify {zip ? `stock or a penny price in ${zip}` : 'your store’s stock or price'}. Match the SKU or UPC before checking a branch.</p>
    {(hasNC || ncOnly) && <button type="button" className={`penny-leads-nc ${ncOnly ? 'selected' : ''}`} aria-pressed={ncOnly} onClick={() => {setNcOnly(!ncOnly); setLimit(12);}}><MapPin size={12} aria-hidden="true"/>NC reports only{ncOnly && <Check size={12} aria-hidden="true"/>}</button>}
    {feed.error && <p className="penny-leads-notice" role="status">{feed.error}{feed.data && ' Showing previously collected leads within their freshness window.'}</p>}
    {feed.loading ? <p className="penny-leads-notice" role="status"><RefreshCw size={14} aria-hidden="true"/>Loading reported product leads…</p> : leads.length ? <div className="penny-leads-grid">{leads.slice(0, limit).map(lead => <LeadCard key={lead.id} lead={lead} zip={zip}/>)}</div> : <p className="penny-leads-empty">{ncOnly ? 'No North Carolina reports in this collected list. A statewide report would still need branch verification.' : 'No current product leads available from these sources yet. Checks continue automatically.'}</p>}
    {leads.length > limit && <button type="button" className="penny-leads-more" onClick={() => setLimit(limit + 12)}>Show {Math.min(12, leads.length - limit)} more leads <span>{limit} of {leads.length}</span></button>}
    <footer><p>Feed checks every 5 seconds. Source collection follows its own schedule; report dates remain the source’s dates.</p>{feed.data?.sources.map(source => <p key={source.id}><strong>{source.id === 'pennycentral' ? 'PennyCentral' : 'The Krazy Coupon Lady'}:</strong> {source.status === 'error' ? source.message : 'Source collected'}{source.lastSuccessAt && <> · Last successful collection <time dateTime={source.lastSuccessAt}>{new Date(source.lastSuccessAt).toLocaleString(undefined, {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'})}</time></>}</p>)}</footer>
  </section>;
}
function LeadCard({lead, zip}: {lead: PennyLead; zip?: string}) {
  const [copied, setCopied] = useState(false), [copyError, setCopyError] = useState('');
  async function copy() {
    try {await navigator.clipboard.writeText(lead.productId); setCopied(true); setCopyError('');}
    catch {setCopied(false); setCopyError('Copy unavailable. Select the product number below.');}
  }
  return <article className="penny-lead-card">
    <div className="penny-lead-card-top"><span>{lead.kind === 'community-lead' ? 'Community lead' : 'Publisher lead'}</span><strong>$0.01 <small>reported</small></strong></div>
    <p className="penny-lead-retailer">{lead.retailerName}</p><h4>{lead.title}</h4>
    <div className="penny-lead-id"><Package size={13} aria-hidden="true"/><span>{lead.productIdType.toUpperCase()} <code>{lead.productId}</code></span><button type="button" onClick={() => void copy()} aria-label={`Copy ${lead.productIdType.toUpperCase()} ${lead.productId}`}>{copied ? <Check size={13} aria-hidden="true"/> : <Copy size={13} aria-hidden="true"/>}{copied ? 'Copied' : 'Copy'}</button></div>
    {copyError && <p className="penny-lead-copy-error" role="status">{copyError}</p>}
    <p className="penny-lead-date">{lead.kind === 'publisher-lead' ? 'List date' : 'Latest source report'} <time dateTime={lead.reportedAt.value}>{reportDate(lead)}</time>{lead.reportedAt.precision === 'day' && <span> · Date only</span>}</p>
    {lead.states.length > 0 && <p className="penny-lead-states">Reported in {lead.states.slice(0, 8).join(', ')}{lead.states.length > 8 ? ` +${lead.states.length - 8} states` : ''}{lead.reportCount ? ` · ${lead.reportCount} reports` : ''}</p>}
    <p className="penny-lead-stock"><MapPin size={12} aria-hidden="true"/>{zip ? `${zip} stock unknown` : 'Local stock unknown'}</p>
    {lead.priceTerms.length > 0 && <details className="penny-lead-terms"><summary>Report details</summary><ul>{lead.priceTerms.map((term, i) => <li key={i}>{term}</li>)}</ul></details>}
    <div className="penny-lead-links">{lead.productUrl && <a href={lead.productUrl} target="_blank" rel="noopener noreferrer">Official product<ArrowUpRight size={12} aria-hidden="true"/></a>}<a href={lead.sourceUrl} target="_blank" rel="noopener noreferrer">{lead.sourceName}<ArrowUpRight size={12} aria-hidden="true"/></a></div>
  </article>;
}
