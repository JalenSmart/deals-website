"use client";

import {useEffect,useRef,useState} from 'react';
import type {PennyEntry,PennyFeed} from '../lib/penny-deals';

const MAX_BYTES=512*1024,DEADLINE_MS=12000;
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const text=(value:unknown,max=2000):value is string=>typeof value==='string'&&value.length>0&&value.length<=max&&!/[\u0000-\u001f\u007f]/u.test(value);
const timestamp=(value:unknown):value is string=>typeof value==='string'&&value.length<=40&&/^\d{4}-\d{2}-\d{2}T/.test(value)&&Number.isFinite(Date.parse(value));
function safeLink(value:unknown){
  if(value===null)return true;
  if(!text(value)||/[\u0000-\u0020\\]/u.test(value))return false;
  if(/^\/out\/[A-Za-z0-9._~!$&'()*+,;=:@%+-]+$/.test(value))return true;
  try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password&&!url.port;}catch{return false;}
}

export function parsePennyFeed(value:unknown,zip:string|null):PennyFeed{
  const invalid=()=>{throw new Error('The penny feed returned an unreadable response.');};
  if(!record(value)||!timestamp(value.asOf)||value.sourceZip!==zip||!Array.isArray(value.entries)||value.entries.length>500||!Array.isArray(value.sources)||value.sources.length>250
    ||!Number.isSafeInteger(value.nextPollMs)||Number(value.nextPollMs)<1000||Number(value.nextPollMs)>300000||typeof value.hasMore!=='boolean'||!['available','unavailable'].includes(String(value.localStatus)))return invalid();
  const ids=new Set<string>();
  for(const row of value.entries){
    if(!record(row)||!text(row.id,500)||ids.has(row.id)||!['advertised','local-report'].includes(String(row.kind))||row.priceCents!==1||row.currency!=='USD'
      ||!text(row.retailerId,100)||!text(row.retailerName,160)||!text(row.title,500)||!timestamp(row.observedAt)||!timestamp(row.discoveredAt)||row.expiresAt!==null&&!timestamp(row.expiresAt)
      ||Date.parse(row.observedAt)>Date.parse(value.asOf)||Date.parse(row.discoveredAt)>Date.parse(value.asOf)||!['in-stock','unknown'].includes(String(row.availability))
      ||!['new','used','open-box','refurbished','unknown'].includes(String(row.condition))||!text(row.source,160)||!Array.isArray(row.priceTerms)||row.priceTerms.length>40||row.priceTerms.some(term=>!text(term,1000))||!safeLink(row.url))return invalid();
    for(const key of ['productId','branchName','branchId','address','zip','aisle','dealId'])if(row[key]!==undefined&&!text(row[key],500))return invalid();
    if(row.zip!==undefined&&!/^\d{5}$/.test(String(row.zip)))return invalid();
    if(zip!==null&&row.zip!==zip)return invalid();
    if(row.kind==='local-report'&&(!row.branchId||!row.address||!row.zip||!timestamp(row.expiresAt)||zip!==null&&row.zip!==zip))return invalid();
    ids.add(row.id);
  }
  for(const source of value.sources){
    if(!record(source)||!text(source.id,100)||!text(source.name,160)||!['live','error','needs-key','pending'].includes(String(source.state))||!Number.isSafeInteger(source.count)||Number(source.count)<0||source.checkedAt!==null&&!timestamp(source.checkedAt)||typeof source.message!=='string'||source.message.length>3000)return invalid();
    if(source.lastSuccess!==undefined&&!timestamp(source.lastSuccess))return invalid();
  }
  return value as unknown as PennyFeed;
}

export function pennyRetryDelay(response:Pick<Response,'headers'|'status'>,failures:number,now=Date.now()):number{
  const retry=response.headers.get('Retry-After')?.trim();
  const requested=retry&&/^\d+$/.test(retry)?Number(retry)*1000:retry?Date.parse(retry)-now:0;
  return Math.max(2000,Math.min(60000,2000*2**Math.min(5,Math.max(0,failures))),Number.isFinite(requested)?requested:0);
}

export function pennyObservationKey(entry:PennyEntry):string{
  return JSON.stringify([entry.kind,entry.retailerId,entry.productId||entry.dealId||entry.id,entry.branchId||entry.zip||'',entry.discoveredAt]);
}

async function readPennyJSON(response:Response,signal:AbortSignal):Promise<unknown>{
  if(!/^application\/json(?:\s*;|$)/i.test(response.headers.get('Content-Type')||''))throw new Error('The penny feed response was not JSON.');
  const reader=response.body?.getReader();if(!reader)throw new Error('The penny feed response was empty.');
  const decoder=new TextDecoder('utf-8',{fatal:true});let bytes=0,body='';
  const cancel=()=>{void reader.cancel(signal.reason).catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});
  try{
    while(true){signal.throwIfAborted();const chunk=await reader.read();signal.throwIfAborted();if(chunk.done)break;bytes+=chunk.value.byteLength;if(bytes>MAX_BYTES)throw new Error('The penny feed response was too large.');body+=decoder.decode(chunk.value,{stream:true});}
    return JSON.parse(body+decoder.decode());
  }finally{signal.removeEventListener('abort',cancel);void reader.cancel().catch(()=>{});}
}

type FeedState={key:string;data:PennyFeed|null;loading:boolean;refreshing:boolean;error:string;lastSync:number|null;nextCheck:number|null;online:boolean};
export function usePennyFeed(sourceZip?:string|null){
  const zip=sourceZip&&/^\d{5}$/.test(sourceZip)?sourceZip:null,key=zip||'all';
  const [state,setState]=useState<FeedState>({key,data:null,loading:true,refreshing:false,error:'',lastSync:null,nextCheck:null,online:true});
  const refresh=useRef<()=>void>(()=>{});
  useEffect(()=>{
    let active=true,timer:ReturnType<typeof setTimeout>|undefined,controller:AbortController|undefined,busy=false,etag='',cached:PennyFeed|null=null,failures=0,deadline=0,pollMs=2000;
    setState({key,data:null,loading:true,refreshing:false,error:'',lastSync:null,nextCheck:null,online:navigator.onLine});
    const schedule=(delay:number)=>{
      if(!active)return;
      if(timer)clearTimeout(timer);
      deadline=Date.now()+delay;
      setState(previous=>previous.key===key?{...previous,nextCheck:deadline}:previous);
      timer=setTimeout(()=>void check(),Math.min(delay,2147483647));
    };
    const check=async()=>{
      if(!active||busy)return;
      if(Date.now()<deadline){schedule(deadline-Date.now());return;}
      if(!navigator.onLine){setState(previous=>({...previous,loading:false,refreshing:false,online:false,error:'You are offline. Reconnecting will check for new penny finds.',nextCheck:null}));return;}
      if(timer)clearTimeout(timer);
      busy=true;controller=new AbortController();const signal=controller.signal;
      const timeout=setTimeout(()=>controller?.abort(new Error('The penny feed check timed out. Retrying automatically.')),DEADLINE_MS);
      setState(previous=>({...previous,refreshing:true,online:true}));
      let delay=pollMs,httpFailure=false;
      try{
        const response=await fetch(`/api/penny${zip?`?zip=${zip}`:''}`,{signal,cache:'no-store',headers:etag?{'If-None-Match':etag}:undefined});
        signal.throwIfAborted();
        if(!response.ok&&response.status!==304){httpFailure=true;delay=pennyRetryDelay(response,failures++);throw new Error(response.status===429?'The feed requested a brief wait. Retrying automatically.':'The penny feed is temporarily unavailable. Retrying automatically.');}
        if(response.status===304){if(!cached)throw new Error('The penny feed has no cached snapshot.');}
        else{cached=parsePennyFeed(await readPennyJSON(response,signal),zip);etag=response.headers.get('ETag')||'';pollMs=cached.nextPollMs;}
        signal.throwIfAborted();failures=0;delay=pollMs;
        if(active)setState(previous=>({...previous,data:cached,loading:false,error:'',lastSync:Date.now(),online:true}));
      }catch(error){
        if(!active)return;
        if(!httpFailure)delay=Math.min(60000,2000*2**Math.min(5,failures++));
        setState(previous=>({...previous,loading:false,error:error instanceof Error?error.message:'Penny feed check failed. Retrying automatically.'}));
      }finally{
        clearTimeout(timeout);busy=false;controller=undefined;
        if(active){setState(previous=>({...previous,refreshing:false}));schedule(delay);}
      }
    };
    const resume=()=>{if(!document.hidden||navigator.onLine)void check();};
    const offline=()=>setState(previous=>({...previous,online:false,error:'You are offline. Reconnecting will check for new penny finds.'}));
    refresh.current=()=>void check();
    document.addEventListener('visibilitychange',resume);window.addEventListener('online',resume);window.addEventListener('offline',offline);
    void check();
    return()=>{active=false;if(timer)clearTimeout(timer);controller?.abort();document.removeEventListener('visibilitychange',resume);window.removeEventListener('online',resume);window.removeEventListener('offline',offline);};
  },[key,zip]);
  const current=state.key===key?state:{key,data:null,loading:true,refreshing:false,error:'',lastSync:null,nextCheck:null,online:true};
  return {...current,refresh:()=>refresh.current()};
}
