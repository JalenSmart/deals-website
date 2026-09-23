"use client";

import {useEffect,useId,useMemo,useState,type FormEvent} from 'react';
import {ArrowUpRight,Bell,BellOff,Check,ChevronDown,Clock3,MapPin,Package,Radio,RefreshCw,Search,Store,Zap} from 'lucide-react';
import {pennyRetailers,getPennyRetailer} from '../lib/penny-retailers';
import {retailerDirectory} from '../lib/stores';
import type {PennyEntry} from '../lib/penny-deals';
import {pennyObservationKey,usePennyFeed} from './use-penny-feed';
import {usePennyAlerts,type PennyAlertCandidate} from './use-penny-alerts';
import PennyLocalStores from './penny-local-stores';
import PennyLeadShelf from './penny-lead-shelf';

export type PennySectionProps={onOpenDeal?:(id:string)=>void;onBrowseRetailer?:(id:string)=>void;sourceZip?:string|null;onChooseArea?:()=>void};
const coverageLabels={'reported-clearance':'Reported penny clearance','promotion-only':'Penny promotions',unverified:'Exact-price watch'};
function age(value:string,now:number){const seconds=Math.max(0,Math.floor((now-Date.parse(value))/1000));return seconds<60?`${seconds}s ago`:seconds<3600?`${Math.floor(seconds/60)}m ago`:seconds<86400?`${Math.floor(seconds/3600)}h ago`:`${Math.floor(seconds/86400)}d ago`;}
function localTime(value:string){return new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});}

export default function PennySection(props:PennySectionProps){return <PennySectionContent key={props.sourceZip||'all'} {...props}/>;}

function PennySectionContent({onOpenDeal,onBrowseRetailer,sourceZip,onChooseArea}:PennySectionProps){
  const [selected,setSelected]=useState('homedepot'),[zip,setZip]=useState(sourceZip||''),[zipDraft,setZipDraft]=useState(sourceZip||''),[zipError,setZipError]=useState(''),[now,setNow]=useState(Date.now),[evidence,setEvidence]=useState('all');
  const fieldId=useId();
  useEffect(()=>{
    const navigate=()=>{const store=new URLSearchParams(location.search).get('pennyStore');if(store==='all'||store&&(getPennyRetailer(store)||retailerDirectory.some(retailer=>retailer.id===store)))setSelected(store);};
    navigate();window.addEventListener('popstate',navigate);return()=>window.removeEventListener('popstate',navigate);
  },[]);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
  const feed=usePennyFeed(zip),data=feed.data;
  const entries=useMemo(()=>(data?.entries||[]).filter(entry=>entry.expiresAt===null||Date.parse(entry.expiresAt)>now).sort((a,b)=>Date.parse(b.discoveredAt)-Date.parse(a.discoveredAt)||Date.parse(b.observedAt)-Date.parse(a.observedAt)||a.id.localeCompare(b.id)),[data,now]);
  const alertsRows=useMemo<PennyAlertCandidate[]>(()=>(data?.entries||[]).map(entry=>({key:pennyObservationKey(entry),title:entry.title,retailer:entry.retailerName,observedAt:entry.observedAt,discoveredAt:entry.discoveredAt,expiresAt:entry.expiresAt?Date.parse(entry.expiresAt):Number.MAX_SAFE_INTEGER,evidence:entry.kind,onOpen:()=>{setSelected(entry.retailerId);setEvidence('all');document.getElementById('penny-deals')?.scrollIntoView({behavior:'smooth',block:'start'});}})),[data]);
  const alerts=usePennyAlerts(alertsRows,!!data,zip||'all');
  const stores=useMemo(()=>{
    const known=pennyRetailers.map(store=>({id:store.storeId,name:store.name}));
    const included=new Set(known.map(store=>store.id));
    for(const entry of entries)if(!included.has(entry.retailerId)){included.add(entry.retailerId);known.push({id:entry.retailerId,name:entry.retailerName});}
    const selectedStore=retailerDirectory.find(store=>store.id===selected);
    if(selectedStore&&!included.has(selectedStore.id))known.push({id:selectedStore.id,name:selectedStore.name});
    return known;
  },[entries,selected]);
  const counts=useMemo(()=>{const map=new Map<string,number>();for(const entry of entries)map.set(entry.retailerId,(map.get(entry.retailerId)||0)+1);return map;},[entries]);
  const retailer=selected==='all'?null:getPennyRetailer(selected),storeName=selected==='all'?'All stores':stores.find(store=>store.id===selected)?.name||selected;
  const selectedEntries=entries.filter(entry=>(selected==='all'||entry.retailerId===selected)&&(evidence==='all'||entry.kind===evidence));
  const source=data?.sources.find(source=>source.id===selected);
  const remaining=feed.nextCheck?Math.max(0,Math.ceil((feed.nextCheck-now)/1000)):0;
  const status=feed.loading?'Connecting':!feed.online?'Offline':feed.error?'Retrying':feed.refreshing?'Checking':'Watching';
  const unsupported=alerts.permission==='unsupported';
  function applyZip(event:FormEvent){event.preventDefault();const value=zipDraft.trim();if(value&&!/^\d{5}$/.test(value)){setZipError('Enter a five-digit ZIP, or leave it blank for all locations.');return;}setZip(value);setZipError('');}

  return <section id="penny-deals" className="penny-section" aria-labelledby="penny-title">
    <div className="penny-hero">
      <div className="penny-hero-copy">
        <div className="penny-eyebrow"><Zap size={14} aria-hidden="true"/> PENNY WATCH <span className={`penny-monitor ${feed.error||!feed.online?'is-waiting':''}`}><span/>{status}</span></div>
        <h2 id="penny-title">The <span>1¢</span> watchlist.</h2>
        <p>Home Depot and more. Exact one-cent observations, newest first. Catch new finds as they reach our connected sources.</p>
        <div className="penny-hero-actions">
          <button type="button" className={`penny-alert-button ${alerts.enabled?'is-enabled':''}`} onClick={()=>void (alerts.enabled?alerts.disable():alerts.enable())} disabled={unsupported||alerts.requesting||alerts.permission==='loading'||!data} aria-pressed={alerts.enabled}>
            {alerts.enabled?<Check size={17} aria-hidden="true"/>:unsupported?<BellOff size={17} aria-hidden="true"/>:<Bell size={17} aria-hidden="true"/>}
            {alerts.requesting?'Requesting permission…':alerts.enabled?'Penny alerts on':unsupported?'Alerts unavailable':'Enable penny alerts'}
          </button>
          <span className="penny-alert-scope">All stores{zip?` · ZIP ${zip}`:''}<br/>While this page stays open</span>
        </div>
      </div>
      <div className="penny-hero-mark" aria-hidden="true"><span>ONE CENT FINDS</span><strong>01<small>¢</small></strong><div><Radio size={14}/> FOLLOW THE PRICE</div></div>
    </div>

    {alerts.message&&<p className="penny-notification-message" role="status">{alerts.message}</p>}
    {unsupported&&<p className="penny-help">This browser does not support page notifications here. The penny feed still updates automatically.</p>}
    {alerts.permission==='denied'&&!alerts.message&&<p className="penny-help">Notifications are blocked in your browser. Allow notifications for this site to enable penny alerts.</p>}

    <div className="penny-store-tabs" role="group" aria-label="Penny stores">
      <button type="button" aria-pressed={selected==='all'} className={selected==='all'?'selected':''} onClick={()=>setSelected('all')}><Store size={15} aria-hidden="true"/>All stores<span>{entries.length}</span></button>
      {stores.map(store=><button type="button" key={store.id} aria-pressed={selected===store.id} className={`${selected===store.id?'selected':''} ${store.id==='homedepot'?'penny-home-depot-tab':''}`} onClick={()=>setSelected(store.id)}>{store.id==='homedepot'&&<span className="penny-store-dot"/>}{store.name}<span>{counts.get(store.id)||0}</span></button>)}
      <label className="penny-store-picker"><span className="sr-only">Choose another store for the penny watch</span><select value="" onChange={event=>{if(event.target.value)setSelected(event.target.value);}}><option value="">More stores</option>{retailerDirectory.filter(store=>!pennyRetailers.some(penny=>penny.storeId===store.id)).sort((a,b)=>a.name.localeCompare(b.name)).map(store=><option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
    </div>

    <div className="penny-store-header">
      <div><div className="penny-store-kicker">{retailer?coverageLabels[retailer.coverage]:'Exact $0.01 observations'}</div><h3>{storeName} <span>1¢ finds</span></h3><p>{retailer?.explanation||'Every store with an eligible one-cent observation appears here. Advertised prices and reviewed local reports are labeled separately.'}</p></div>
      <form className="penny-location" onSubmit={applyZip} noValidate>
        <label htmlFor={fieldId}><MapPin size={14} aria-hidden="true"/>Local ZIP</label><div><input id={fieldId} value={zipDraft} onChange={event=>setZipDraft(event.target.value)} inputMode="numeric" autoComplete="postal-code" maxLength={5} placeholder="All locations" aria-invalid={!!zipError} aria-describedby={zipError?`${fieldId}-error`:undefined}/><button type="submit" aria-label="Apply penny ZIP filter"><ArrowUpRight size={17} aria-hidden="true"/></button></div>
        {zip&&<button type="button" className="penny-clear-zip" onClick={()=>{setZip('');setZipDraft('');setZipError('');}}>Clear ZIP filter</button>}
        {zipError&&<p id={`${fieldId}-error`} className="penny-field-error" role="alert">{zipError}</p>}
      </form>
    </div>

    <div className="penny-feed-controls">
      <div className="penny-evidence-filters" role="group" aria-label="Penny evidence type">{[['all','All evidence'],['advertised','Advertised'],['local-report','Local reports']].map(([value,label])=><button key={value} type="button" aria-pressed={evidence===value} className={evidence===value?'selected':''} onClick={()=>setEvidence(value)}>{label}</button>)}</div>
      <div className="penny-refresh"><span><Clock3 size={13} aria-hidden="true"/>Newest first</span><button type="button" onClick={feed.refresh} disabled={feed.refreshing||remaining>0||!feed.online} aria-label={feed.refreshing?'Checking penny feed':remaining?`Next penny feed check in ${remaining} seconds`:'Check penny feed now'} title="Refresh the collected penny feed"><RefreshCw size={14} aria-hidden="true" className={feed.refreshing?'penny-spinning':''}/>{feed.refreshing?'Checking':remaining?`${remaining}s`:'Check now'}</button></div>
    </div>

    {feed.error&&<div className="penny-error" role="status"><Radio size={17} aria-hidden="true"/><p>{feed.error}{data&&' Existing observations remain below until their recorded expiry.'}</p></div>}
    {data?.localStatus==='unavailable'&&<p className="penny-help" role="status">Local reports could not be read on this check. Advertised findings remain available; local coverage is incomplete.</p>}
    {feed.loading?<div className="penny-loading" role="status"><RefreshCw size={23} className="penny-spinning" aria-hidden="true"/><strong>Checking the penny feed…</strong><p>Looking for exact $0.01 observations.</p></div>:selectedEntries.length?<>
      <div className="penny-results-label" aria-live="polite" aria-atomic="true">{selectedEntries.length} {selectedEntries.length===1?'observation':'observations'}{zip?` for ZIP ${zip}`:''}</div>
      <div className="penny-grid">{selectedEntries.map(entry=><PennyCard key={entry.id} entry={entry} now={now} onOpenDeal={onOpenDeal}/>)}</div>
    </>:<div className="penny-empty"><span className="penny-empty-icon"><Search size={24} aria-hidden="true"/></span><div><h4>{feed.error&&!data?'Penny feed temporarily unavailable':`No current 1¢ ${evidence==='local-report'?'local reports':evidence==='advertised'?'advertised prices':'finds'}${selected==='all'?'':` at ${storeName}`}`}</h4><p>{feed.error&&!data?'The feed will retry automatically.':`This feed has no matching observation${zip?` for ZIP ${zip}`:''} right now. Store shelves and registers can differ from online listings.`}</p></div><div className="penny-empty-actions">{selected!=='all'&&<button type="button" onClick={()=>setSelected('all')}>Watch all stores<ArrowUpRight size={15} aria-hidden="true"/></button>}{onChooseArea&&<button type="button" onClick={onChooseArea}>Find nearby stores<MapPin size={15} aria-hidden="true"/></button>}</div></div>}
    {data?.hasMore&&<p className="penny-help">Showing the newest observations in this feed window. More penny observations may be available.</p>}

    <div className="penny-bottom-line"><span><span className={`penny-status-dot ${feed.error?'is-waiting':''}`}/>{feed.lastSync?`Feed checked ${new Date(feed.lastSync).toLocaleTimeString()}`:'Waiting for first feed check'}{data?` · ${Math.round(data.nextPollMs/1000)}s checks`:''}</span>{onBrowseRetailer&&selected!=='all'&&<button type="button" onClick={()=>onBrowseRetailer(selected)}>All {storeName} deals<ArrowUpRight size={14} aria-hidden="true"/></button>}</div>

    <PennyLeadShelf retailerId={selected} zip={zip}/>
    <PennyLocalStores entries={entries} zip={zip||'28546'} retailerId={selected} now={now}/>

    <details className="penny-coverage"><summary><ChevronDown size={15} aria-hidden="true"/>What this watch can see<span>{source?.state==='live'?'Source connected':source?.state==='error'?'Source retrying':source?.state==='needs-key'?'Source needs connection':'Coverage & research'}</span></summary><div>
      <p>{retailer?.verificationNote||'A penny match requires an observed USD price of exactly $0.01. Coupon estimates, zero-dollar offers and general clearance are excluded.'}</p>
      <p>Fast feed checks show collected changes sooner. Retailer collection runs on its own schedule; a feed refresh does not rescan every store. Local reports are dated observations, and neither kind of listing reserves stock or guarantees checkout price. Background tabs may be slowed by your browser.</p>
      <p>Browser alerts cover newly arriving finds observed and discovered within the last 10 minutes. Existing results become your starting point when alerts are enabled; unchanged prices do not trigger repeat alerts.</p>
      {source&&<p><strong>{source.name}: </strong>{source.message}{source.checkedAt&&<> Last source attempt: <time dateTime={source.checkedAt}>{localTime(source.checkedAt)}</time>.</>}{source.lastSuccess&&<> Last successful source check: <time dateTime={source.lastSuccess}>{localTime(source.lastSuccess)}</time>.</>}</p>}
      {retailer&&<div className="penny-research-links">{retailer.sources.map(link=><a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer">{link.title}<ArrowUpRight size={12} aria-hidden="true"/></a>)}</div>}
    </div></details>
  </section>;
}

function PennyCard({entry,now,onOpenDeal}:{entry:PennyEntry;now:number;onOpenDeal?:PennySectionProps['onOpenDeal']}){
  const local=entry.kind==='local-report';
  return <article className="penny-card" data-penny-id={entry.id}>
    <div className="penny-card-top"><span className={`penny-evidence-badge ${local?'is-local':''}`}>{local?<MapPin size={12} aria-hidden="true"/>:<Radio size={12} aria-hidden="true"/>}{local?'Reviewed local report':'Advertised price'}</span><span className="penny-card-price">$0.01</span></div>
    <div className="penny-card-retailer">{entry.retailerName}</div><h4>{entry.title}</h4>
    <div className="penny-card-location"><MapPin size={14} aria-hidden="true"/><span>{local?entry.branchName||`Branch ${entry.branchId}`:entry.branchId?`Source store ${entry.branchId}`:entry.zip?`Source ZIP ${entry.zip}`:'Local stock unverified'}{entry.zip&&local?` · ${entry.zip}`:''}</span></div>
    {entry.address&&<p className="penny-card-address">{entry.address}</p>}
    {entry.aisle&&<p className="penny-card-address">Reported aisle: {entry.aisle}</p>}
    {entry.productId&&<p className="penny-product-id"><Package size={12} aria-hidden="true"/>Product reference: {entry.productId}</p>}
    {entry.priceTerms.length>0&&<ul className="penny-price-terms">{entry.priceTerms.map((term,index)=><li key={index}>{term}</li>)}</ul>}
    <div className="penny-card-times"><span><Clock3 size={12} aria-hidden="true"/>{local?'Observed':'Price checked'} <time dateTime={entry.observedAt} title={localTime(entry.observedAt)}>{age(entry.observedAt,now)}</time></span><span>Discovered <time dateTime={entry.discoveredAt} title={localTime(entry.discoveredAt)}>{age(entry.discoveredAt,now)}</time></span></div>
    <div className="penny-card-bottom"><span>{entry.condition==='unknown'?'Condition unspecified':entry.condition.replace('-',' ')} · {local?'Stock may change':'Store stock unverified'}</span>{entry.dealId&&onOpenDeal?<button type="button" onClick={()=>onOpenDeal(entry.dealId!)}>Details<ArrowUpRight size={15} aria-hidden="true"/></button>:entry.url?<a href={entry.url} target="_blank" rel="noopener noreferrer">Product page<ArrowUpRight size={15} aria-hidden="true"/></a>:<span>Product link unavailable</span>}</div>
  </article>;
}
