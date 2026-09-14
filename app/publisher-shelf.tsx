'use client';
import {useEffect,useState} from 'react';
import PublisherOfferBlock from './publisher-offer';
import {publisherUrl} from '../lib/publisher-markup';
import type {publisherQuery} from '../lib/publisher-query';
type Data=ReturnType<typeof publisherQuery>;
const text=(value:unknown,max:number):value is string=>typeof value==='string'&&value.length<=max;
const integer=(value:unknown,min:number,max:number):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=min&&value<=max;
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const time=(value:unknown)=>typeof value==='string'&&Number.isFinite(Date.parse(value));
function validPage(value:unknown):value is Data{
  if(!record(value)||value.publisher!=='DealNews'||!Array.isArray(value.rows)||value.rows.length>12||!Array.isArray(value.stores)||value.stores.length>300||!integer(value.total,0,1000000)||!integer(value.totalPages,1,100000)||!integer(value.page,1,value.totalPages)||(value.nextPage!==null&&value.nextPage!==value.page+1)||(value.checkedAt!==null&&!time(value.checkedAt)))return false;
  if(value.stores.some(s=>!record(s)||!text(s.id,80)||!/^[a-z0-9-]{1,80}$/.test(s.id)||!text(s.name,200)||!integer(s.count,0,1000000)))return false;
  return value.rows.every(row=>record(row)&&text(row.id,2500)&&row.publisher==='DealNews'&&text(row.title,1000)&&text(row.retailer,200)&&text(row.retailerId,80)&&text(row.descriptionHtml,100000)&&text(row.descriptionText,100000)&&publisherUrl(row.url)!==null&&time(row.validUntil)&&time(row.publishedAt)&&time(row.observedAt)&&(row.expiresAt===null||time(row.expiresAt))&&(row.reportedPriceCents===null||integer(row.reportedPriceCents,0,99999900))&&Array.isArray(row.couponCodes)&&row.couponCodes.length<=50&&row.couponCodes.every(code=>text(code,40)));
}
export type PublisherSearchRequest={id:string;store:string;query:string};
export default function PublisherShelf({searchRequest}:{searchRequest?:PublisherSearchRequest|null}={}){
  const [store,setStore]=useState('all'),[query,setQuery]=useState(''),[codes,setCodes]=useState(false),[page,setPage]=useState(1),[retry,setRetry]=useState(0);
  const [state,setState]=useState<{key:string;data:Data|null;error:string;loading:boolean}>({key:'',data:null,error:'',loading:true});
  const [knownStores,setKnownStores]=useState<Data['stores']>([]);
  const [now,setNow]=useState(Date.now()),[expanded,setExpanded]=useState<string|null>(null);
  const key=JSON.stringify([store,query,codes,page]);
  useEffect(()=>{const chosen=new URL(location.href).searchParams.get('store');if(chosen&&/^[a-z0-9-]{1,80}$/.test(chosen))setStore(chosen);},[]);
  useEffect(()=>{if(!searchRequest)return;setStore(searchRequest.store);setQuery(searchRequest.query);setCodes(false);setPage(1);setExpanded(null);},[searchRequest]);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
  useEffect(()=>{
    let disposed=false,pending=false;let controller:AbortController|null=null;
    setState({key,data:null,error:'',loading:true});setExpanded(null);
    async function read(){
      if(disposed||pending||document.hidden)return;pending=true;controller=new AbortController();const active=controller,timer=setTimeout(()=>active.abort(),12000);
      try{const params=new URLSearchParams({store,q:query,codes:codes?'yes':'all',page:String(page)});const response=await fetch(`/api/publisher-offers?${params}`,{signal:active.signal,cache:'no-store'});if(!response.ok)throw Error('Could not load publisher offers.');const data:unknown=await response.json();active.signal.throwIfAborted();if(!validPage(data))throw Error('Invalid publisher response');if(!disposed){setKnownStores(previous=>[...new Map([...previous,...data.stores].map(s=>[s.id,s])).values()].slice(-300));setState({key,data,error:'',loading:false});}}
      catch{if(!disposed)setState(s=>({...s,key,loading:false,error:'These reports could not refresh. Try again.'}));}
      finally{clearTimeout(timer);pending=false;}
    }
    const debounce=setTimeout(()=>void read(),250),interval=setInterval(()=>void read(),30000);
    const visible=()=>{if(!document.hidden)void read();};document.addEventListener('visibilitychange',visible);
    return()=>{disposed=true;controller?.abort();clearTimeout(debounce);clearInterval(interval);document.removeEventListener('visibilitychange',visible);};
  },[key,retry]);
  const data=state.key===key?state.data:null,rows=data?.rows.filter(row=>Date.parse(row.validUntil)>now)||[];
  const storeOptions=data?.stores||knownStores,selectedStore=knownStores.find(s=>s.id===store);
  return <section id="store-offers" className="publisher-shelf" aria-labelledby="publisher-shelf-title">
    <div className="publisher-shelf-heading"><div><span className="publisher-attribution">More ways to save</span><h2 id="publisher-shelf-title" tabIndex={-1}>Store offers & coupon reports</h2><p>Browse shared DealNews reports, including storewide sales and coupon instructions. Open the full report for conditions; these are not automatically matched to your basket.</p></div>{data&&<span className="publisher-count">{data.total} reports</span>}</div>
    <div className="publisher-filters"><label>Search reports<input value={query} maxLength={160} placeholder="Product, category or coupon code" onChange={e=>{setQuery(e.target.value);setPage(1);}}/></label><label>Store<select value={store} onChange={e=>{setStore(e.target.value);setPage(1);}}><option value="all">All connected stores</option>{store!=='all'&&!storeOptions.some(s=>s.id===store)&&<option value={store}>{selectedStore?.name||store}{data?' — no current reports':' — loading reports'}</option>}{storeOptions.map(s=><option value={s.id} key={s.id}>{s.name} ({s.count})</option>)}</select></label><label className="publisher-code-toggle"><input type="checkbox" checked={codes} onChange={e=>{setCodes(e.target.checked);setPage(1);}}/>Has a reported coupon code</label></div>
    {state.error&&<p role="status">{state.error} <button type="button" onClick={()=>setRetry(v=>v+1)}>Retry</button></p>}
    {(state.loading||state.key!==key)&&<p role="status">Loading saved reports…</p>}
    {data&&!rows.length&&<p role="status">No current reports match these filters. Try another store or search.</p>}
    <div className="publisher-report-grid">{rows.map(row=><article className="publisher-report-card" key={row.id}><div className="publisher-report-top"><span>{row.retailer}</span><span>DealNews report</span></div><h3>{row.title}</h3>{row.reportedPriceCents!==null?<strong className="publisher-price">{new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(row.reportedPriceCents/100)} <small>reported price</small></strong>:<p className="publisher-promo-label">Storewide or conditional promotion · see terms</p>}{row.couponCodes.length>0&&<p className="publisher-codes">Reported {row.couponCodes.length===1?'code':'codes'}: <strong>{row.couponCodes.join(', ')}</strong></p>}<button className="publisher-expand" type="button" aria-expanded={expanded===row.id} onClick={()=>setExpanded(value=>value===row.id?null:row.id)}>{expanded===row.id?'Hide full report':'Read full report & conditions'}<span aria-hidden="true">{expanded===row.id?'−':'+'}</span></button>{expanded===row.id&&<PublisherOfferBlock offer={row}/>}<a className="publisher-original" href={row.url} target="_blank" rel="sponsored noopener noreferrer">View original on DealNews ↗</a></article>)}</div>
    {data&&data.totalPages>1&&<nav className="publisher-pagination" aria-label="Publisher report pages"><button type="button" disabled={data.page<=1} onClick={()=>setPage(data.page-1)}>Previous</button><span>{data.page} / {data.totalPages}</span><button type="button" disabled={!data.nextPage} onClick={()=>setPage(data.nextPage!)}>Next</button></nav>}
    <p className="publisher-shelf-footnote">Content and original referral links provided by <a href="https://www.dealnews.com/" target="_blank" rel="noopener noreferrer">DealNews</a>. Feed refreshes are scheduled independently of page visits. Confirm the final price and availability with the retailer.</p>
  </section>;
}
