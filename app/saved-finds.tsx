"use client";

import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowUpRight,Bookmark,Check,RefreshCw,Target,Trash2,X} from 'lucide-react';
import Modal from './modal';
import {useSavedChecks} from './use-saved-checks';
import {assessSavedFind,createSavedFind,SAVED_FINDS,type SavedFind,type SavedTarget} from '../lib/saved-finds';
import type {SavedFindsController} from './use-saved-finds';
import type {Deal} from '../lib/catalog';
import './saved-finds.css';

const usd=(cents:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
const date=(value:number)=>new Date(value).toLocaleString();

export function SaveFindButton({deal,saved}:{deal:Deal;saved:SavedFindsController}){
  const candidate=createSavedFind(deal),exists=candidate.ok&&saved.state.items.some(item=>item.identityKey===candidate.value.identityKey);
  return <div className="save-find-action"><button className="save-find-button" disabled={saved.busy||saved.mode==='loading'||!!exists} onClick={()=>void saved.save(deal)}>{exists?<Check size={17}/>:<Bookmark size={17}/>} {exists?'Saved to your finds':'Save this find'}</button>{saved.error&&<p className="saved-error" role="status">{saved.error}</p>}{saved.mode==='tab'&&<p>Saved changes stay in this tab only.</p>}{!candidate.ok&&<p>{candidate.error.message}</p>}</div>;
}

export default function SavedFinds({saved,onClose,onOpen,now,sourceStates}:{saved:SavedFindsController;onClose:()=>void;onOpen:(id:string)=>void;now:number;sourceStates:ReadonlyMap<string,string>}){
  const [page,setPage]=useState(1),[confirmClear,setConfirmClear]=useState(false),[confirmReset,setConfirmReset]=useState(false);
  useEffect(()=>{setConfirmReset(false);},[saved.mode,saved.resetGeneration]);
  const totalPages=Math.max(1,Math.ceil(saved.state.items.length/10)),currentPage=Math.min(page,totalPages);
  const listStart=useRef<HTMLHeadingElement>(null),pageNavigation=useRef(false);
  useEffect(()=>{if(pageNavigation.current){pageNavigation.current=false;listStart.current?.focus({preventScroll:true});listStart.current?.scrollIntoView({block:'start'});}},[currentPage]);
  function navigatePage(next:number){pageNavigation.current=true;setPage(next);}
  const items=saved.state.items.slice((currentPage-1)*10,currentPage*10),live=useSavedChecks(items);
  const pending=items.some(item=>live.checks[item.id]?.status==='loading');
  return <Modal title="Saved finds" className="saved-finds-modal" onClose={onClose}>
    <button className="modal-close icon-button" aria-label="Close saved finds" onClick={onClose} autoFocus><X size={22}/></button>
    <div className="saved-hero"><span className="saved-hero-icon"><Bookmark size={23}/></span><div className="eyebrow">KEEP THE GOOD ONES</div><h2>Good finds, kept close.</h2><p>Keep products you like and set a price to look for.</p></div>
    <div className="saved-toolbar"><span>{saved.state.items.length} / {SAVED_FINDS.maxItems} saved · {saved.mode==='tab'?'This tab only':'This browser'}</span><button className="saved-button" onClick={live.refresh} disabled={pending||!items.length}><RefreshCw size={15}/>{pending?'Checking…':'Check prices'}</button></div>
    <p className="saved-explainer">Prices come from our latest store checks. Targets compare USD item prices before coupons, tax and shipping. {saved.mode==='tab'?'Kept in this tab.':'Saved on this browser.'} Account sync and alerts are not connected.</p>
    {saved.error&&<div className="saved-error" role="alert"><p>{saved.error}</p><div className="saved-inline-actions"><button onClick={saved.reload} disabled={saved.busy}>Reload saved list</button><button onClick={saved.useTab} disabled={saved.busy}>Use this tab only</button>{saved.mode==='invalid'&&<button onClick={()=>{if(saved.prepareReset())setConfirmReset(true);}}>Reset saved data</button>}</div></div>}
    {confirmReset&&<div className="saved-confirm"><p>Replace the unreadable saved-find data with an empty list?</p><button className="saved-button" disabled={saved.busy} onClick={async()=>{if(await saved.reset())setConfirmReset(false);}}>Yes, reset saved data</button><button className="saved-button" onClick={()=>setConfirmReset(false)}>Keep existing data</button></div>}
    {saved.notice&&<p className="saved-notice" role="status">{saved.notice}</p>}
    {!!items.length&&<h3 className="saved-list-heading" ref={listStart} tabIndex={-1}>Your saved finds{totalPages>1?` · Page ${currentPage} of ${totalPages}`:''}</h3>}
    {!items.length?<div className="saved-empty"><Bookmark size={34}/><h3>Spot it. Save it. Come back to it.</h3><p>Open a deal and choose “Save this find.” Your list stays here even when an offer leaves the feed.</p><button className="saved-button" onClick={onClose}>Explore the deals <ArrowUpRight size={15}/></button></div>:<ul className="saved-list">{items.map(item=>{
      const check=live.checks[item.id],source=check?.deal&&typeof check.deal==='object'?(check.deal as Deal).source:undefined;
      const assessment=assessSavedFind(item,check?{...check,sourceState:source?sourceStates.get(source):undefined}:undefined,now);
      return <li key={item.identityKey}><article className="saved-card">
        <div className="saved-card-top"><div><span className="saved-store">{item.retailer} · {item.condition==='unknown'?'Condition unspecified':item.condition.replace('-',' ')}</span><h3>{item.title}</h3></div><button className="saved-remove" disabled={saved.busy} aria-label={`Remove saved ${item.title}`} onClick={()=>void saved.mutate({type:'remove',identityKey:item.identityKey})}><Trash2 size={17}/></button></div>
        <div className="saved-prices"><div><span>Price when saved</span><strong>{usd(item.priceCents)}{item.priceUnit&&<small className="price-unit"> {item.priceUnit}</small>}</strong></div><div><span>Latest observed price</span><strong>{assessment.currentPriceCents===null?'—':usd(assessment.currentPriceCents)}{assessment.currentPriceCents!==null&&item.priceUnit&&<small className="price-unit"> {item.priceUnit}</small>}</strong></div></div>
        <p className={`saved-check ${assessment.targetMet?'is-met':''}`} role="status">{assessment.targetMet&&<Check size={15}/>} {assessment.message}</p>
        {assessment.observedAt!==null&&<p className="saved-time">Source observed {date(assessment.observedAt)}</p>}
        <TargetForm item={item} busy={saved.busy} onSave={target=>saved.mutate({type:'target',identityKey:item.identityKey,target})}/>
        <div className="saved-card-bottom"><button className="saved-button" onClick={()=>onOpen(item.id)}>Review current listing <ArrowUpRight size={15}/></button><details><summary>What this check covers</summary><ul>{assessment.identityWarnings.map(warning=><li key={warning}>{warning}</li>)}</ul><p>Saved {date(item.savedAt)}. Source observation {date(item.observedAt)}. A changed seller, variant, condition or source area requires a new saved find.</p></details></div>
      </article></li>;
    })}</ul>}
    {totalPages>1&&<nav className="saved-pagination" aria-label="Saved finds pages"><button className="saved-button" disabled={currentPage<=1} onClick={()=>navigatePage(currentPage-1)}>Previous</button><span aria-live="polite">{currentPage} / {totalPages}</span><button className="saved-button" disabled={currentPage>=totalPages} onClick={()=>navigatePage(currentPage+1)}>Next</button></nav>}
    {!!saved.state.items.length&&<div className="saved-clear">{confirmClear?<><p>Remove all {saved.state.items.length} saved finds from {saved.mode==='tab'?'this tab':'this browser'}?</p><button className="saved-button" disabled={saved.busy} onClick={async()=>{if(await saved.mutate({type:'clear'}))setConfirmClear(false);}}>Yes, clear saved finds</button><button className="saved-button" onClick={()=>setConfirmClear(false)}>Keep my finds</button></>:<button className="saved-button" onClick={()=>setConfirmClear(true)}><Trash2 size={15}/> Clear saved finds</button>}</div>}
  </Modal>;
}

function TargetForm({item,busy,onSave}:{item:SavedFind;busy:boolean;onSave:(target:SavedTarget|null)=>Promise<boolean>}){
  const [value,setValue]=useState(item.target?(item.target.priceCents/100).toFixed(2):''),[error,setError]=useState('');
  useEffect(()=>{setValue(item.target?(item.target.priceCents/100).toFixed(2):'');},[item.target?.priceCents]);
  async function submit(event:FormEvent){
    event.preventDefault();setError('');const raw=value.trim();
    if(raw&&!/^(0|[1-9]\d{0,6})(\.\d{1,2})?$/.test(raw)){setError('Enter a USD amount with up to two decimals, or leave it blank.');return;}
    const cents=raw?Math.round(Number(raw)*100):null;if(cents!==null&&cents>SAVED_FINDS.maxPriceCents){setError('The target is above the supported limit.');return;}
    await onSave(cents===null?null:{currency:'USD',priceCents:cents});
  }
  return <form className="saved-target" onSubmit={event=>void submit(event)}><label><span><Target size={14}/> Price target (USD{item.priceUnit?` ${item.priceUnit}`:''})</span><input aria-label={`Price target for ${item.title}`} inputMode="decimal" value={value} onChange={event=>setValue(event.target.value)} placeholder="Optional" maxLength={10}/></label><button className="saved-button" type="submit" disabled={busy}>{item.target?'Update target':'Set target'}</button>{item.target&&<button className="saved-button" type="button" disabled={busy} onClick={()=>void onSave(null)}>Remove target</button>}{error&&<p className="saved-error" role="alert">{error}</p>}</form>;
}
