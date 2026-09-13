"use client";
import {useMemo,useState} from "react";
import {ArrowRight,ExternalLink,Search,Store,X} from "lucide-react";
import Modal from "./modal";
import {retailerDirectory} from "../lib/stores";
import type {Catalog} from "../lib/catalog";
export default function StoreDirectory({catalog,onClose,onSelect}:{catalog:Catalog;onClose:()=>void;onSelect:(id:string)=>void}){
  const [query,setQuery]=useState("");
  const rows=useMemo(()=>{
    const all=new Map(retailerDirectory.map(s=>[s.id,{...s,count:0}]));
    for(const deal of catalog.deals){const row=all.get(deal.retailerId);if(row)row.count++;else all.set(deal.retailerId,{id:deal.retailerId,name:deal.retailer,url:deal.url,kind:"retailer",count:1});}
    return [...all.values()].sort((a,b)=>Number(b.count>0)-Number(a.count>0)||a.name.localeCompare(b.name));
  },[catalog.deals]);
  return <Modal title="Store directory" className="stores-modal" onClose={onClose}><button className="modal-close icon-button" aria-label="Close store directory" onClick={onClose} autoFocus><X size={22}/></button><div className="eyebrow">YOUR FAVORITE PLACES TO SHOP</div><h2>One feed. More stores.</h2><p>{rows.filter(r=>r.count>0).length} retailers with current offers · {rows.length} listed retailers</p><label className="directory-search"><Search size={17}/><input aria-label="Search stores" placeholder="Find a store…" value={query} onChange={e=>setQuery(e.target.value)}/></label><div className="directory-list">{rows.filter(r=>r.name.toLowerCase().includes(query.toLowerCase())).map(row=>{
    const status=catalog.sources.find(s=>s.id===row.id);
    return <div className="directory-row" key={row.id}><span className={`store-monogram store-${row.id}`}>{row.name.slice(0,1)}</span><div><strong>{row.name}</strong><p>{row.count?`${row.count} current offers`:status?.state==="live"?"No matching offers right now":status?.state==="pending"?"First collection pending":"Feed connection pending"}</p></div>{row.count?<button onClick={()=>{onSelect(row.id);onClose();}} aria-label={`Browse ${row.name} deals`}><ArrowRight size={18}/></button>:<a href={row.url} target="_blank" rel="noopener noreferrer" aria-label={`Visit ${row.name}`}><ExternalLink size={16}/></a>}</div>;
  })}</div>{!rows.some(r=>r.name.toLowerCase().includes(query.toLowerCase()))&&<div className="directory-empty"><Store size={25}/><p>No stores match that name.</p></div>}<p className="status-footnote">Store coverage changes as feeds connect. Nearby food, fragrance and shoe shops are available through location search.</p></Modal>;
}
