"use client";
import {useMemo,useState} from "react";
import {ArrowRight,ExternalLink,Search,Store,Tag,X} from "lucide-react";
import {Coins} from 'lucide-react';
import Modal from "./modal";
import {retailerDirectory} from "../lib/stores";
import {useRetailerPromotions} from "./use-retailer-promotions";
import {useOfficialDiscoveries} from './use-official-discoveries';
import {currentPromotion} from "../lib/retailer-promotions";
import type {FeedSummary} from "../lib/feed-query";
type PublisherSource=FeedSummary["sources"][number]&{reportCount?:number};
const positiveCount=(value:unknown)=>typeof value==="number"&&Number.isSafeInteger(value)&&value>0?value:0;

export default function StoreDirectory({summary,onClose,onSelect,now=Date.now()}:{summary:FeedSummary;onClose:()=>void;onSelect:(id:string)=>void;now?:number}){
  const [query,setQuery]=useState("");
  const official=useRetailerPromotions('', 'all');
  const discoveries=useOfficialDiscoveries('', 'all',1,true);
  const rows=useMemo(()=>{
    const all=new Map(retailerDirectory.map(s=>[s.id,{...s,count:0,reportCount:0,promotionCount:0,discoveryCount:0}]));
    for(const store of summary.retailers){const row=all.get(store.id);if(row)row.count=store.count;else all.set(store.id,{id:store.id,name:store.name,url:"",kind:"retailer",count:store.count,reportCount:0,promotionCount:0,discoveryCount:0});}
    for(const source of summary.sources){
      if(!source.id.startsWith("dealnews-"))continue;
      const id=source.id.slice("dealnews-".length);if(!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id))continue;
      const row=all.get(id);
      const reportCount=Math.max(positiveCount((source as PublisherSource).reportCount),Math.min(row?.count||0,positiveCount(source.count)));
      if(row)row.reportCount=reportCount;
      else all.set(id,{id,name:source.name.replace(/\s*·\s*DealNews\s*$/i,"").replace(/^DealNews\s*·\s*/i,"").trim()||id,url:"",kind:"retailer",count:0,reportCount,promotionCount:0,discoveryCount:0});
    }
    const seen=new Set<string>();
    for(const promotion of official.error?[]:official.data?.rows||[]){
      if(!currentPromotion(promotion,now)||seen.has(promotion.id))continue;
      seen.add(promotion.id);
      const row=all.get(promotion.retailerId);
      if(row)row.promotionCount++;
      else all.set(promotion.retailerId,{id:promotion.retailerId,name:promotion.retailer,url:promotion.sourceUrl,kind:'retailer',count:0,reportCount:0,promotionCount:1,discoveryCount:0});
    }
    for(const store of discoveries.error?[]:discoveries.data?.stores||[]){
      if(store.validUntil<=now)continue;
      const row=all.get(store.id);if(row)row.discoveryCount=store.count;
      else all.set(store.id,{id:store.id,name:store.name,url:'',kind:'retailer',count:0,reportCount:0,promotionCount:0,discoveryCount:store.count});
    }
    return [...all.values()].sort((a,b)=>Number(b.count>0||b.reportCount>0||b.promotionCount>0||b.discoveryCount>0)-Number(a.count>0||a.reportCount>0||a.promotionCount>0||a.discoveryCount>0)||a.name.localeCompare(b.name));
  },[summary.retailers,summary.sources,official.data,official.error,discoveries.data,discoveries.error,now]);
  return <Modal title="Store directory" className="stores-modal" onClose={onClose}>
    <button className="modal-close icon-button" aria-label="Close store directory" onClick={onClose} autoFocus><X size={22}/></button>
    <div className="eyebrow">YOUR FAVORITE PLACES TO SHOP</div><h2>One feed. More stores.</h2>
    <p>{rows.filter(r=>r.count>0||r.reportCount>0||r.promotionCount>0||r.discoveryCount>0).length} retailers with offers, coupons or publisher reports · {rows.length} listed retailers</p>
    {(discoveries.loading||discoveries.error)&&<p className="status-footnote" role="status">{discoveries.error?<>Original coupon counts could not load. <button className="wcp-text-button" onClick={discoveries.retry}>Try original coupons again</button></>:'Checking saved original coupon counts…'}</p>}
    {(official.loading||official.error)&&<p className="status-footnote" role="status">{official.error?<>Official store offers could not load. <button className="wcp-text-button" onClick={official.retry}>Try coupons again</button></>:'Checking saved store coupons… Counts are still updating.'}</p>}
    <label className="directory-search"><Search size={17}/><input aria-label="Search stores" placeholder="Find a store…" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <div className="directory-list">{rows.filter(r=>r.name.toLowerCase().includes(query.toLowerCase())).map(row=>{
      const status=summary.sources.find(s=>s.id===row.id);
      const couponSource=typeof status?.name==='string'&&status.name.endsWith('· Official coupons');
      const publisher=summary.sources.find(s=>s.id===`dealnews-${row.id}`);
      const publisherCount=Math.min(row.count,positiveCount(publisher?.count));
      const publisherOnly=publisherCount>0&&publisherCount===row.count;
      const reportOnly=row.reportCount>publisherCount;
      const publisherLabel=reportOnly?`${row.count?`${row.count} available offers · `:""}${row.reportCount} publisher reports (${publisherCount} priced) · DealNews`:publisherOnly?`${row.count} publisher-reported offers · DealNews`:`${row.count} available offers · ${publisherCount} reported by DealNews`;
      const directNote=status?.state==='error'?'Direct store collection is temporarily unavailable.':status?.state==='needs-key'?'A direct retailer feed is not connected.':status?.state==='pending'?'The direct retailer feed is awaiting its first successful check.':!status?'These offers come from the publisher’s feed.':'';
      return <div className="directory-row" key={row.id}>
        <span className={`store-monogram store-${row.id}`}>{row.name.slice(0,1)}</span>
        <div><strong>{row.name}</strong>
          <p>{row.reportCount?publisherLabel:row.count?`${row.count} ${status?.state==="error"?"saved offers · latest check unavailable":"current offers"}`:row.promotionCount?`${row.promotionCount} official store offer${row.promotionCount===1?'':'s'}`:row.discoveryCount?`${row.discoveryCount} official coupon discoveries`:row.id==='harborfreight'&&discoveries.loading?'Checking original coupons':row.id==='harborfreight'&&discoveries.error?'Original coupons could not load':couponSource&&official.loading?'Checking store coupons':couponSource&&official.error?'Store coupons could not load':publisher?.state==="live"?"Publisher connected · no current reports":publisher?.state==="pending"?"Publisher feed awaiting its first check":publisher?.state==="error"?"Publisher refresh temporarily unavailable":status?.state==="error"?"Collection temporarily unavailable":status?.state==="live"?"No current offers right now":status?.state==="pending"?"Waiting for the first successful check":status?.state==="needs-key"?"Deal feed connection needed":"Store link only · deal feed not connected"}</p>
          {row.discoveryCount>0&&(row.count>0||row.reportCount>0||row.promotionCount>0)&&<p>{row.discoveryCount} official coupon discoveries</p>}
          {row.discoveryCount>0&&status?.state==='error'&&<small className="directory-explanation">The latest coupon refresh is unavailable; these saved coupons are still within their freshness window.</small>}
          {row.promotionCount>0&&(row.count>0||row.reportCount>0)&&<p>{row.promotionCount} official store offer{row.promotionCount===1?'':'s'}</p>}
          {row.reportCount>0&&<small className="directory-explanation">{directNote}{directNote&&" "}Publisher-reported prices and availability need confirmation at the retailer.{publisher?.state==='error'&&" Publisher refresh is temporarily unavailable; saved reports are shown."}</small>}
          {!row.count&&!row.reportCount&&!row.promotionCount&&!row.discoveryCount&&!couponSource&&<small className="directory-explanation">{publisher?.state==='live'?'The publisher’s latest check returned no current reports. ':''}{status?.state==='error'?'The direct store did not return usable listings. Scheduled checks continue.':status?.state==='needs-key'?'A separate direct retailer feed is not connected.':status?.state==='pending'?'The direct store check has not finished.':!status?(publisher?.state==='live'?'Scheduled publisher checks continue.':'Browse the retailer directly while a deal feed is unavailable.'):''}</small>}
          {status?.lastSuccess&&<small className="directory-checked">{publisher?"Last direct store check: ":"Last successful check: "}<time dateTime={status.lastSuccess}>{new Date(status.lastSuccess).toLocaleString()}</time></small>}
          {publisher?.lastSuccess&&<small className="directory-checked">Last publisher refresh: <time dateTime={publisher.lastSuccess}>{new Date(publisher.lastSuccess).toLocaleString()}</time></small>}
        </div>
        <div className="directory-actions">
          <a href={`/?pennyStore=${encodeURIComponent(row.id)}#penny-deals`} onClick={onClose} aria-label={`View one-cent watch for ${row.name}`} title={`One-cent watch for ${row.name}`}><Coins size={16}/></a>
          {row.count>0&&<button onClick={()=>{onSelect(row.id);onClose();}} aria-label={`Browse ${row.name} deals`}><ArrowRight size={18}/></button>}
          {row.discoveryCount>0&&<a href={`/coupons?store=${encodeURIComponent(row.id)}#official-coupon-discoveries`} onClick={onClose} aria-label={`View original coupons for ${row.name}`} title={`View original coupons for ${row.name}`}><Tag size={16}/></a>}
          {row.reportCount>0&&<a href={`/coupons?store=${encodeURIComponent(row.id)}#store-offers`} onClick={onClose} aria-label={`View publisher reports for ${row.name}`} title={`View publisher reports for ${row.name}`}><Store size={16}/></a>}
          {row.promotionCount>0&&<a href={`/coupons?store=${encodeURIComponent(row.id)}#official-promotions-title`} onClick={onClose} aria-label={`View official offers for ${row.name}`} title={`View official offers for ${row.name}`}><Tag size={16}/></a>}
          {row.url&&<a href={row.url} target="_blank" rel="noopener noreferrer" aria-label={`Visit ${row.name}`} title={`Visit ${row.name}`}><ExternalLink size={16}/></a>}
        </div>
      </div>;
    })}</div>
    {!rows.some(r=>r.name.toLowerCase().includes(query.toLowerCase()))&&<div className="directory-empty"><Store size={25}/><p>No stores match that name.</p></div>}
    <p className="status-footnote">Store coverage changes as feeds connect. Nearby food, fragrance and shoe shops are available through location search.</p>
  </Modal>;
}
