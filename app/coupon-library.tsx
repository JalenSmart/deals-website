"use client";
import {useState,useRef,useEffect} from 'react';
import {ArrowLeft,ArrowRight,ArrowUpRight,Copy,Search,Tag} from 'lucide-react';
import {useCouponFeed} from './use-coupon-feed';
import {useRetailerPromotions} from './use-retailer-promotions';
import {useOfficialDiscoveries} from './use-official-discoveries';
import OfficialCouponShelf from './official-coupon-shelf';
import {currentPromotion,formatOffsetPromotionTime} from '../lib/retailer-promotions';
import type {CouponCandidateRow} from '../lib/coupon-catalog';

export default function CouponLibrary({now}:{now:number}){
  const [query,setQuery]=useState(''),[retailer,setRetailer]=useState('all'),[page,setPage]=useState(1);
  const [feedback,setFeedback]=useState<{scope:string;offerId:string;code:string;error:boolean}|null>(null);
  const mounted=useRef(false),request=useRef(0);
  const heading=useRef<HTMLElement>(null),promotionHeading=useRef<HTMLDivElement>(null);
  const feed=useCouponFeed(new URLSearchParams({q:query,retailer,page:String(page)}));
  const official=useRetailerPromotions(query,retailer);
  const discoveryScope=JSON.stringify([query,retailer]);
  const [discoveryPage,setDiscoveryPage]=useState({scope:discoveryScope,page:1});
  useEffect(()=>setDiscoveryPage({scope:discoveryScope,page:1}),[discoveryScope]);
  const discoveries=useOfficialDiscoveries(query,retailer,discoveryPage.scope===discoveryScope?discoveryPage.page:1);
  const currentCampaigns=(official.data?.rows||[]).filter(row=>currentPromotion(row,now));
  const campaigns=official.error?[]:currentCampaigns;
  const [promotionPaging,setPromotionPaging]=useState({scope:discoveryScope,page:1});
  const promotionPageCount=Math.max(1,Math.ceil(currentCampaigns.length/6));
  const promotionPage=Math.min(promotionPaging.scope===discoveryScope?promotionPaging.page:1,promotionPageCount);
  useEffect(()=>setPromotionPaging(current=>current.scope===discoveryScope&&current.page===promotionPage?current:{scope:discoveryScope,page:promotionPage}),[discoveryScope,promotionPage]);
  const promotionStart=(promotionPage-1)*6,promotionRows=campaigns.slice(promotionStart,promotionStart+6);
  const stores=[...new Map([...(feed.data?.retailers||[]),...(official.data?.stores||[]),...(discoveries.data?.stores||[]).filter(store=>store.validUntil>now)].map(store=>[store.id,store])).values()].sort((a,b)=>a.name.localeCompare(b.name));
  const rows=feed.error?[]:(feed.data?.rows||[]).filter(row=>row.validUntil>now);
  const scope=JSON.stringify([query,retailer,page]);
  const latest=useRef({scope,rows});latest.current={scope,rows};
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;request.current++;};},[]);
  useEffect(()=>{
    if(typeof location==='undefined')return;
    const params=new URL(location.href).searchParams,chosen=params.get('store');
    if(params.getAll('store').length===1&&chosen&&/^[a-z0-9-]{1,80}$/.test(chosen)){setRetailer(chosen);setPage(1);}
  },[]);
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
  const movePromotion=(page:number)=>{setPromotionPaging({scope:discoveryScope,page:Math.max(1,Math.min(page,promotionPageCount))});promotionHeading.current?.focus({preventScroll:true});promotionHeading.current?.scrollIntoView({block:'start',behavior:'auto'});};
  return <section tabIndex={-1} className="wcp-library" aria-labelledby="coupon-library-title">
    <div className="wcp-eyebrow">THE SHARED COUPON SHELF</div><h2 id="coupon-library-title">More offers. More possibilities.</h2>
    <p className="wcp-support">Search official store promotions and coupon discoveries saved with our deals. Check eligible products and requirements before using a code. The cart planner currently supports Walmart.</p>
    <div className="wcp-library-filters"><label className="wcp-library-search"><Search size={18}/><input aria-label="Search coupon discoveries" value={query} onChange={event=>{setQuery(event.target.value);setPage(1);}} maxLength={120} placeholder="Search a product, store or coupon code"/></label><select aria-label="Filter coupon stores" value={retailer} onChange={event=>{setRetailer(event.target.value);setPage(1);}}><option value="all">All stores</option>{stores.map(store=><option key={store.id} value={store.id}>{store.name}</option>)}{retailer!=='all'&&!stores.some(store=>store.id===retailer)&&<option value={retailer}>{retailer}</option>}</select></div>
    <nav className="wcp-library-jumps" aria-label="Coupon types"><a href="#official-store-promotions">Store promotions</a><a href="#official-coupon-discoveries">Original coupons</a><a href="#product-coupon-discoveries">Product coupons</a></nav>
    <div ref={promotionHeading} tabIndex={-1} id="official-store-promotions" className="wcp-official-promotions" aria-labelledby="official-promotions-title"><h3 id="official-promotions-title">Direct from the store</h3><p className="wcp-support" role="status">{official.loading?'Checking saved store promotions…':official.error?<>{official.error} <button className="wcp-text-button" onClick={official.retry}>Try store promotions again</button></>:campaigns.length?`${campaigns.length} official store promotion${campaigns.length===1?'':'s'} matching your filters · Showing ${promotionStart+1}–${promotionStart+promotionRows.length}`:'No current official store promotions match these filters.'}</p>
    <div className="wcp-library-grid">{promotionRows.map(row=>{
      const reward=row.benefit==='future-reward',inStore=row.channel==='in-store',clip=!reward&&!inStore&&row.redemption==='retailer-clip';
      return <article className="wcp-library-card wcp-official-card" key={row.id}>
        <div className="wcp-library-store"><Tag size={15}/>{row.retailer}<span>{reward?'Future rewards':inStore?'In store only':'Official store offer'}</span></div>
        <h3>{row.title}</h3><p className="wcp-library-label">{row.subtitle}</p>
        {row.code!==null&&<div className="wcp-promotion-code"><span>{clip?'Published code':'Code to use'}</span><code>{row.code}</code></div>}
        <p className="wcp-support">{reward?'Walgreens Cash is for a future purchase, not money off this order. Check qualifying products and spend requirements; combining offers is unconfirmed.':clip?'Clip the offer at Staples before shopping. Manual code entry has not been verified.':'Check product, order and account restrictions. Eligibility and stacking are confirmed at the store.'}</p>
        <details><summary>{clip?'Offer details & dates':'Full terms & dates'}</summary>
          {row.terms.map((term,index)=><p key={index}>{term}</p>)}
          {row.termsAvailability==='not-supplied'&&<p>The published offer includes the requirements above. Additional exclusions and full terms were not supplied; confirm eligibility at Staples.</p>}
          <p>{row.datePrecision==='date-only'?<>{row.validFromDate?<>Advertised dates: {row.validFromDate} through {row.validThroughDate}.</>:<>Advertised through: {row.validThroughDate}. Start date not supplied.</>} {reward?row.timingNote:'The store did not specify an end time or time zone.'}</>:row.datePrecision==='second'?<>Advertised window: {formatOffsetPromotionTime(row.startsAt)} through {formatOffsetPromotionTime(row.expiresAt)}.</>:<>{row.validFromDate!==null?<>Advertised window: {new Date(row.startsAt).toLocaleString('en-US',{timeZone:row.sourceTimezone,dateStyle:'long',timeStyle:'short'})} through </>:<>Advertised deadline: </>}{new Date(row.expiresAt).toLocaleString('en-US',{timeZone:row.sourceTimezone,dateStyle:'long',timeStyle:'short'})} {row.sourceTimezone === 'America/New_York' ? 'Eastern Time' : 'Central Time'}.{row.validFromDate===null&&' Start date not supplied.'}</>}</p>
          <p>Observed {new Date(row.observedAt).toLocaleString()}. Checkout has not been verified.</p>
          <a href={clip?row.shopUrl:row.detailsUrl} target="_blank" rel="noopener noreferrer">{clip?'Browse the offer’s products':'Read the store’s terms'} <ArrowUpRight size={16}/></a>
        </details>
        <a href={clip||inStore?row.sourceUrl:row.shopUrl} target="_blank" rel="noopener noreferrer">{inStore?row.inStoreRedemption==='original-barcode'?'View original coupon & barcode':'View teacher offer':reward?'View reward at Walgreens':clip?'Clip at Staples':'Open store offer'} <span className="sr-only">(opens in a new tab)</span><ArrowUpRight size={16}/></a>
      </article>;
    })}</div>
    {promotionPageCount>1&&!official.error&&<nav className="wcp-library-pages" aria-label="Official store promotion pages"><button className="wcp-secondary-button" disabled={official.loading||promotionPage<=1} onClick={()=>movePromotion(promotionPage-1)}><ArrowLeft size={16}/> Previous</button><span>{promotionPage} / {promotionPageCount}</span><button className="wcp-secondary-button" disabled={official.loading||promotionPage>=promotionPageCount} onClick={()=>movePromotion(promotionPage+1)}>Next <ArrowRight size={16}/></button></nav>}
    </div>
    <OfficialCouponShelf feed={discoveries} now={now} onPage={page=>setDiscoveryPage({scope:discoveryScope,page})}/>
    <section ref={heading} tabIndex={-1} id="product-coupon-discoveries" className="wcp-product-discoveries" aria-labelledby="product-coupon-discoveries-title">
    <h3 id="product-coupon-discoveries-title" className="wcp-discoveries-title">Offers found with individual products</h3>
    <div role="status" className="wcp-support">{feed.loading?'Finding coupon discoveries…':feed.error?<>{feed.error} <button className="wcp-text-button" onClick={feed.retry}>Try again</button></>:`${feed.data?.total||0} product-specific discoveries`}</div>
    {!feed.loading&&!feed.error&&!rows.length&&<div className="wcp-empty-offers"><Tag size={25}/><div><h3>No current coupon discoveries match.</h3><p>Try another search or check back as saved offers update.</p></div></div>}
    <div className="wcp-library-grid">{rows.map(row=><article key={row.id} className="wcp-library-card"><div className="wcp-library-store"><Tag size={15}/>{row.retailer}<span>Terms to confirm</span></div><h3>{row.title}</h3><p className="wcp-library-label">{row.label}</p>{row.code&&<button className="wcp-library-code" onClick={()=>copy(row)} aria-label={`Copy coupon ${row.code}`}><code>{row.code}</code><Copy size={15}/><span className="sr-only">Copy code</span></button>}<details><summary>Requirements & timing</summary><ul>{row.requirements.map((requirement,index)=><li key={index}>{requirement}</li>)}</ul><p>Checked {new Date(row.checkedAt).toLocaleString()}. {row.expiresAt?`Ends ${new Date(row.expiresAt).toLocaleString()}.`:'Expiry not supplied.'}</p></details><a href={`/?deal=${encodeURIComponent(row.dealId)}`} target="_blank" rel="noopener noreferrer">Review this deal <span className="sr-only">(opens in a new tab)</span><ArrowUpRight size={16}/></a></article>)}</div>
    {feed.data&&feed.data.totalPages>1&&<nav className="wcp-library-pages" aria-label="Coupon pages"><button className="wcp-secondary-button" disabled={feed.loading||feed.data.page<=1} onClick={()=>move(feed.data!.page-1)}><ArrowLeft size={16}/> Previous</button><span>{feed.data.page} / {feed.data.totalPages}</span><button className="wcp-secondary-button" disabled={feed.loading||!feed.data.nextPage} onClick={()=>move(feed.data!.nextPage!)}>Next <ArrowRight size={16}/></button></nav>}
    <p role="status" aria-live="polite" className="wcp-support">{message}</p>
    </section>
  </section>;
}
