"use client";
import {useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,ArrowUpRight,Tag} from 'lucide-react';
import {currentOfficialDiscovery,type OfficialCouponDiscovery} from '../lib/official-coupon-discoveries';
import type {useOfficialDiscoveries} from './use-official-discoveries';

function DiscoveryCard({row}:{row:OfficialCouponDiscovery}){
  const [failed,setFailed]=useState(false);
  return <article className="wcp-library-card wcp-discovery-card">
    <div className="wcp-library-store"><Tag size={16}/>{row.retailer}<span>Official coupon</span></div>
    <a className="wcp-coupon-artwork" href={row.sourceUrl} target="_blank" rel="noopener noreferrer" aria-label={`Read the original coupon for ${row.reportedProductName}`}>
      {failed?<span>Open the original coupon to view its image.</span>:<img src={row.couponArtwork.url} alt={row.couponArtwork.altText} width={row.couponArtwork.width} height={row.couponArtwork.height} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>}
    </a>
    <h3>{row.reportedProductName}</h3>
    <p className="wcp-discovery-price"><span>Advertised coupon price</span><strong>{new Intl.NumberFormat('en-US',{style:'currency',currency:row.currency}).format(row.reportedCouponPriceCents/100)}</strong></p>
    <div className="wcp-promotion-code"><span>Published code</span><code>{row.publishedCode}</code></div>
    <p className="wcp-support">Read the original coupon for eligible items, where to redeem, purchase limits and exclusions. Checkout and stacking are unconfirmed.</p>
    <details><summary>Item, dates & source details</summary>
      <p>Source item: {row.primaryItemId}. Image caption lists: {row.artworkAltItemIds.join(', ')}. Confirm the item on the coupon.</p>
      <p>Advertised through {row.validThroughDate}. The store did not supply a start date, end time or time zone.</p>
      <p>Membership requirements and quantity limits have not been confirmed for this offer.</p>
      {row.qualityNotes.map(note=><p key={note}>{note}</p>)}
      {row.qualityNotes.length>0&&<p>Original heading: {row.sourceTitle}</p>}
      <p>Checked <time dateTime={row.observedAt}>{new Date(row.observedAt).toLocaleString()}</time>. This advertised price is not included in the Walmart cart estimate.</p>
    </details>
    <a href={row.sourceUrl} target="_blank" rel="noopener noreferrer">Read original coupon <span className="sr-only">(opens in a new tab)</span><ArrowUpRight size={17}/></a>
  </article>;
}
export default function OfficialCouponShelf({feed,now,onPage}:{feed:ReturnType<typeof useOfficialDiscoveries>;now:number;onPage:(page:number)=>void}){
  const heading=useRef<HTMLElement>(null),rows=feed.error?[]:(feed.data?.rows||[]).filter(row=>currentOfficialDiscovery(row,now));
  const expired=!!feed.data&&(rows.length<feed.data.rows.length||feed.data.stores.some(store=>store.validUntil<=now));
  const move=(page:number)=>{onPage(page);heading.current?.focus({preventScroll:true});heading.current?.scrollIntoView({block:'start',behavior:'auto'});};
  return <section id="official-coupon-discoveries" className="wcp-official-promotions wcp-coupon-discoveries" aria-labelledby="official-discoveries-title" tabIndex={-1} ref={heading}>
    <h3 id="official-discoveries-title">The store’s original coupons</h3>
    <p className="wcp-support">Browse the published codes, advertised prices and original coupon artwork. Check the coupon’s conditions before shopping.</p>
    <p className="wcp-support" role="status">{feed.loading?'Checking saved official coupons…':feed.error?<>{feed.error} <button className="wcp-text-button" onClick={feed.retry}>Try official coupons again</button></>:expired?<>Some saved coupons have expired. <button className="wcp-text-button" onClick={feed.retry}>Refresh official coupons</button></>:rows.length?`${feed.data?.total} official coupon discoveries match your filters`:'No current official coupon discoveries match these filters.'}</p>
    <div className="wcp-library-grid">{rows.map(row=><DiscoveryCard key={row.id+':'+row.couponArtwork.url} row={row}/>)}</div>
    {!expired&&!feed.error&&rows.length>0&&feed.data&&feed.data.totalPages>1&&<nav className="wcp-library-pages" aria-label="Official coupon discovery pages"><button className="wcp-secondary-button" disabled={feed.loading||feed.data.page<=1} onClick={()=>move(feed.data!.page-1)}><ArrowLeft size={16}/> Previous</button><span>{feed.data.page} / {feed.data.totalPages}</span><button className="wcp-secondary-button" disabled={feed.loading||!feed.data.nextPage} onClick={()=>move(feed.data!.nextPage!)}>Next <ArrowRight size={16}/></button></nav>}
  </section>;
}
