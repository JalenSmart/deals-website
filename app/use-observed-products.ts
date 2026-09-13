"use client";
import {useCallback,useEffect,useRef,useState} from 'react';
import {validateProduct,type ObservedProduct} from '../lib/product-selection';
import type {ProductPage} from '../lib/product-api';

const PAGE_SIZE=12,MAX_PAGES=5,DEADLINE=12_000;
// Only an endpoint deadline is shared. No query, result or cursor lives here.
const endpointCooldown={notBefore:0};
type Snapshot={key:string;pages:ProductPage[]};
type Status={key:string;loading:boolean;pending:boolean;loadingMore:boolean;error:string};
class ResetProducts extends Error{}
class RetryProducts extends Error {constructor(message:string,readonly retryAt:number){super(message);}}
const abortError=()=>new DOMException('Product request cancelled.','AbortError');
function retryAt(response:Response,now:number):number|null{
  if(response.status!==429&&response.status!==503)return null;
  const value=response.headers.get('Retry-After')?.trim();
  if(value&&/^\d+$/.test(value)){const next=now+Number(value)*1000;return Number.isSafeInteger(next)?Math.max(now+200,next):Number.MAX_SAFE_INTEGER;}
  if(value){const time=Date.parse(value);if(Number.isFinite(time)&&new Date(time).toUTCString()===value)return Math.max(now+200,time);}
  return now+3000;
}
function validatePage(value:unknown):ProductPage{
  const page=value as ProductPage;
  if(!page||page.ok!==true||!Array.isArray(page.rows)||page.rows.length>PAGE_SIZE||!Number.isSafeInteger(page.asOf)||page.asOf<=0
    ||(page.nextCursor!==null&&(typeof page.nextCursor!=='string'||page.nextCursor.length===0||page.nextCursor.length>512))
    ||!page.source||!['live','error','needs-key','pending'].includes(page.source.state)
    ||(page.source.lastSuccess!==undefined&&(typeof page.source.lastSuccess!=='string'||!Number.isFinite(Date.parse(page.source.lastSuccess)))))throw new Error('The product response could not be read. Try again.');
  const now=Date.now(),ids=new Set<string>(),rows:ObservedProduct[]=[];
  for(const row of page.rows){
    // A quote can expire in transit; its cursor is still valid for later rows.
    if(row&&Number.isSafeInteger(row.validUntil)&&row.validUntil<=now)continue;
    const valid=validateProduct(row,now);if(ids.has(valid.id))throw new Error('The product response repeated a listing. Refresh to continue.');ids.add(valid.id);rows.push(valid);
  }
  return {...page,rows};
}
function pause(ms:number,signal:AbortSignal){
  return new Promise<void>((resolve,reject)=>{
    if(signal.aborted){reject(signal.reason);return;}
    const cancel=()=>{clearTimeout(timer);signal.removeEventListener('abort',cancel);reject(signal.reason);};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve();},ms);
    signal.addEventListener('abort',cancel,{once:true});
  });
}
async function readPage(query:string,cursor:string|null,signal:AbortSignal):Promise<ProductPage>{
  signal.throwIfAborted();
  if(Date.now()<endpointCooldown.notBefore)throw new RetryProducts('Product search asked us to wait before refreshing.',endpointCooldown.notBefore);
  const params=new URLSearchParams({retailer:'walmart',q:query,limit:String(PAGE_SIZE)});if(cursor)params.set('cursor',cursor);
  const response=await fetch(`/api/products?${params}`,{signal,cache:'no-store'});
  const waitUntil=retryAt(response,Date.now());
  // Honor a received deadline even if its original query has been superseded.
  if(waitUntil!==null)endpointCooldown.notBefore=Math.max(endpointCooldown.notBefore,waitUntil);
  signal.throwIfAborted();
  if(waitUntil!==null){void response.body?.cancel().catch(()=>{});throw new RetryProducts('Product search is refreshing. Try again shortly.',waitUntil);}
  if(response.status===409){const body=await response.json() as {code?:unknown};signal.throwIfAborted();if(body?.code==='RESET_REQUIRED')throw new ResetProducts();}
  if(!response.ok){void response.body?.cancel().catch(()=>{});throw new Error(response.status===400?'Use up to six search words or an exact Walmart item ID.':'Product search is temporarily unavailable. Your manual basket still works.');}
  const value:unknown=await response.json();signal.throwIfAborted();return validatePage(value);
}

export function useObservedProducts(query:string,enabled=true){
  const key=query.trim(),valid=key.length<=2048&&!/[\u0000-\u001f\u007f]/.test(key);
  const requested=useRef({key,enabled});requested.current={key,enabled};
  const cache=useRef<Snapshot|null>(null),actions=useRef<{refresh:()=>void;loadMore:()=>void}|null>(null);
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null),[now,setNow]=useState(Date.now());
  const [status,setStatus]=useState<Status>({key,loading:enabled,pending:enabled,loadingMore:false,error:''});
  const refresh=useCallback(()=>actions.current?.refresh(),[]),loadMore=useCallback(()=>actions.current?.loadMore(),[]);
  useEffect(()=>{
    let disposed=false,sequence=0,active:AbortController|null=null,running=false;
    if(cache.current?.key!==key){cache.current=null;setSnapshot(null);}
    setStatus({key,loading:enabled&&valid&&!cache.current,pending:enabled&&valid,loadingMore:false,error:valid?'':'Use up to 2048 characters for a product search or link.'});
    if(!enabled||!valid){actions.current=null;return;}
    const current=(owner:number)=>!disposed&&owner===sequence&&requested.current.key===key&&requested.current.enabled;
    async function run(mode:'refresh'|'more'){
      if(disposed||running||document.hidden)return;
      const previous=cache.current?.key===key?cache.current:null;
      if(mode==='more'&&(!previous||previous.pages.length>=MAX_PAGES||!previous.pages.at(-1)?.nextCursor))return;
      if(Date.now()<endpointCooldown.notBefore){setStatus({key,loading:false,pending:false,loadingMore:false,error:'Product search asked us to wait before refreshing.'});return;}
      const owner=++sequence,controller=new AbortController();active=controller;running=true;
      setStatus({key,loading:!previous,pending:true,loadingMore:mode==='more',error:''});
      let timedOut=false;
      const cancel=new Promise<never>((_,reject)=>controller.signal.addEventListener('abort',()=>reject(abortError()),{once:true}));
      const deadline=setTimeout(()=>{timedOut=true;controller.abort();},DEADLINE);
      const work=async()=>{
        let reset=false,retried=false;
        const target=Math.min(MAX_PAGES,mode==='more'?(previous?.pages.length??0)+1:Math.max(1,previous?.pages.length??0));
        let pages=mode==='more'?[...previous!.pages]:[],cursor=mode==='more'?pages.at(-1)!.nextCursor:null;
        let seen=new Set(pages.map(page=>page.nextCursor).filter((value):value is string=>value!==null));
        while(pages.length<target){
          controller.signal.throwIfAborted();
          if(document.hidden||!current(owner))throw abortError();
          try{
            const page=await readPage(key,cursor,controller.signal);
            if(page.nextCursor!==null&&(page.nextCursor===cursor||seen.has(page.nextCursor)))throw new Error('Product pagination did not advance. Refresh to continue.');
            const ids=new Set(pages.flatMap(part=>part.rows.map(row=>row.id)));if(page.rows.some(row=>ids.has(row.id)))throw new Error('The product response repeated a listing. Refresh to continue.');
            pages.push(page);cursor=page.nextCursor;if(cursor===null)break;seen.add(cursor);
          }catch(error){
            if(error instanceof ResetProducts&&!reset){reset=true;pages=[];cursor=null;seen=new Set();continue;}
            if(error instanceof RetryProducts&&!retried&&error.retryAt-Date.now()<=5000){retried=true;await pause(Math.max(0,error.retryAt-Date.now()),controller.signal);continue;}
            if(error instanceof ResetProducts)throw new Error('The product list changed again. Refresh to continue.');
            throw error;
          }
        }
        return {key,pages};
      };
      try{
        const accepted=await Promise.race([work(),cancel]);
        if(current(owner)&&!controller.signal.aborted){cache.current=accepted;setSnapshot(accepted);setNow(Date.now());setStatus({key,loading:false,pending:false,loadingMore:false,error:''});}
      }catch(error){
        if(current(owner))setStatus({key,loading:false,pending:false,loadingMore:false,error:timedOut?'The product request timed out. Try again.':controller.signal.aborted?'':error instanceof Error?error.message:'Product search is unavailable.'});
      }finally{clearTimeout(deadline);if(active===controller)active=null;if(owner===sequence)running=false;}
    }
    actions.current={refresh:()=>{clearTimeout(debounce);if(active){++sequence;active.abort();active=null;running=false;}void run('refresh');},loadMore:()=>void run('more')};
    const debounce=setTimeout(()=>void run('refresh'),200);
    const poll=setInterval(()=>{if(!document.hidden)void run('refresh');},15_000);
    const tick=setInterval(()=>{if(!document.hidden)setNow(Date.now());},1000);
    const visibility=()=>{
      if(document.hidden){++sequence;active?.abort();active=null;running=false;setStatus(s=>s.key===key?{...s,loading:false,pending:false,loadingMore:false}:s);}
      else{clearTimeout(debounce);setNow(Date.now());void run('refresh');}
    };
    document.addEventListener('visibilitychange',visibility);
    return()=>{disposed=true;++sequence;active?.abort();actions.current=null;clearTimeout(debounce);clearInterval(poll);clearInterval(tick);document.removeEventListener('visibilitychange',visibility);};
  },[key,enabled,valid]);
  const matching=enabled&&snapshot?.key===key?snapshot:null,last=matching?.pages.at(-1);
  const capped=!!matching&&matching.pages.length>=MAX_PAGES&&last?.nextCursor!==null;
  const results=matching?.pages.flatMap(page=>page.rows).filter(row=>row.validUntil>now&&row.availability!=='out-of-stock')??[];
  const data:ProductPage|null=last?{...last,rows:results,nextCursor:capped?null:last.nextCursor}:null;
  const own=enabled&&status.key===key;
  return {results,data,capped,loading:enabled&&valid&&(own?status.loading:!matching),pending:enabled&&valid&&(own?status.pending:true),loadingMore:!!own&&status.loadingMore,error:own?status.error:'',refresh,loadMore};
}
