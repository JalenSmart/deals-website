"use client";
import {useState,useRef,useEffect} from 'react';
import {ArrowLeft,ArrowRight,ArrowUpRight,Copy,Search,Tag} from 'lucide-react';
import {useCouponFeed} from './use-coupon-feed';
import type {CouponCandidateRow} from '../lib/coupon-catalog';

export default function CouponLibrary({now}:{now:number}){
  const [query,setQuery]=useState(''),[retailer,setRetailer]=useState('all'),[page,setPage]=useState(1);
  const [feedback,setFeedback]=useState<{scope:string;offerId:string;code:string;error:boolean}|null>(null);
  const mounted=useRef(false),request=useRef(0);
  const heading=useRef<HTMLElement>(null);
  const feed=useCouponFeed(new URLSearchParams({q:query,retailer,page:String(page)}));
  const rows=feed.error?[]:(feed.data?.rows||[]).filter(row=>row.validUntil>now);
  const scope=JSON.stringify([query,retailer,page]);
  const latest=useRef({scope,rows});latest.current={scope,rows};
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;request.current++;};},[]);
  useEffect(()=>{request.current++;setFeedback(null);},[scope]);
  const visibleFeedback=feedback?.scope===scope&&rows.some(row=>row.id===feedback.offerId&&row.code===feedback.code&&(!row.expiresAt||Date.parse(row.expiresAt)>now))?feedback:null;
  const message=visibleFeedback?(visibleFeedback.error?'Copy unavailable. Select the visible code to copy it.':`Copied ${visibleFeedback.code}`):'';
  function currentOffer(row:CouponCandidateRow){
    if(!mounted.current||latest.current.scope!==scope)return false;
    const at=Date.now();return latest.current.rows.some(current=>current.id===row.id&&current.code===row.code&&current.validUntil>at&&(!current.expiresAt||Date.parse(current.expiresAt)>at));
  }
  async function copy(row:CouponCandidateRow){
    if(!mounted.current)return;
    const owner=++request.current;setFeedback(null);
    if(!row.code||!currentOffer(row))return;
    try{await navigator.clipboard.writeText(row.code);if(owner===request.current&&currentOffer(row))setFeedback({scope,offerId:row.id,code:row.code,error:false});}
    catch{if(owner===request.current&&currentOffer(row))setFeedback({scope,offerId:row.id,code:row.code,error:true});}
  }

  const move=(next:number)=>{setPage(next);heading.current?.focus({preventScroll:true});heading.current?.scrollIntoView({block:'start',behavior:'auto'});};
  return <section ref={heading} tabIndex={-1} className="wcp-library" aria-labelledby="coupon-library-title">
    <div className="wcp-eyebrow">THE SHARED COUPON SHELF</div><h2 id="coupon-library-title">More offers. More possibilities.</h2>
    <p className="wcp-support">Browse coupon discoveries saved with our deals. Each entry applies to its listed product; confirm the terms before using it. The cart planner currently supports Walmart.</p>
    <div className="wcp-library-filters"><label className="wcp-library-search"><Search size={18}/><input aria-label="Search coupon discoveries" value={query} onChange={event=>{setQuery(event.target.value);setPage(1);}} maxLength={120} placeholder="Search a product, store or coupon code"/></label><select aria-label="Filter coupon stores" value={retailer} onChange={event=>{setRetailer(event.target.value);setPage(1);}}><option value="all">All stores</option>{(feed.data?.retailers||[]).map(store=><option key={store.id} value={store.id}>{store.name} ({store.count})</option>)}{retailer!=='all'&&!feed.data?.retailers.some(store=>store.id===retailer)&&<option value={retailer}>{retailer}</option>}</select></div>
    <div role="status" className="wcp-support">{feed.loading?'Finding coupon discoveries…':feed.error?<>{feed.error} <button className="wcp-text-button" onClick={feed.retry}>Try again</button></>:`${feed.data?.total||0} product-specific discoveries`}</div>
    {!feed.loading&&!feed.error&&!rows.length&&<div className="wcp-empty-offers"><Tag size={25}/><div><h3>No current coupon discoveries match.</h3><p>Try another search or check back as saved offers update.</p></div></div>}
    <div className="wcp-library-grid">{rows.map(row=><article key={row.id} className="wcp-library-card"><div className="wcp-library-store"><Tag size={15}/>{row.retailer}<span>Terms to confirm</span></div><h3>{row.title}</h3><p className="wcp-library-label">{row.label}</p>{row.code&&<button className="wcp-library-code" onClick={()=>copy(row)} aria-label={`Copy coupon ${row.code}`}><code>{row.code}</code><Copy size={15}/><span className="sr-only">Copy code</span></button>}<details><summary>Requirements & timing</summary><ul>{row.requirements.map((requirement,index)=><li key={index}>{requirement}</li>)}</ul><p>Checked {new Date(row.checkedAt).toLocaleString()}. {row.expiresAt?`Ends ${new Date(row.expiresAt).toLocaleString()}.`:'Expiry not supplied.'}</p></details><a href={`/?deal=${encodeURIComponent(row.dealId)}`} target="_blank" rel="noopener noreferrer">Review this deal <span className="sr-only">(opens in a new tab)</span><ArrowUpRight size={16}/></a></article>)}</div>
    {feed.data&&feed.data.totalPages>1&&<nav className="wcp-library-pages" aria-label="Coupon pages"><button className="wcp-secondary-button" disabled={feed.loading||feed.data.page<=1} onClick={()=>move(feed.data!.page-1)}><ArrowLeft size={16}/> Previous</button><span>{feed.data.page} / {feed.data.totalPages}</span><button className="wcp-secondary-button" disabled={feed.loading||!feed.data.nextPage} onClick={()=>move(feed.data!.nextPage!)}>Next <ArrowRight size={16}/></button></nav>}
    <p role="status" aria-live="polite" className="wcp-support">{message}</p>
  </section>;
}
