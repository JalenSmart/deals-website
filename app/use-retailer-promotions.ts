"use client";
import {useEffect,useRef,useState} from 'react';
import {currentPromotion,type RetailerPromotionPage} from '../lib/retailer-promotions';
export function useRetailerPromotions(query:string,store:string){
  const key=new URLSearchParams({q:query,store}).toString(),requested=useRef(key);requested.current=key;
  const [data,setData]=useState<{key:string;page:RetailerPromotionPage}|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true,sequence=0,controller:AbortController|null=null;
    setError('');setLoading(true);
    async function read(){
      if(document.hidden)return;
      const owner=++sequence;controller?.abort();controller=new AbortController();
      try{
        const response=await fetch('/api/retailer-promotions?'+key,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])});
        if(!response.ok)throw new Error('Store promotions are temporarily unavailable.');
        const page=await response.json() as RetailerPromotionPage;
        if(!page||!Array.isArray(page.rows)||!Array.isArray(page.stores)||page.rows.length>100||page.stores.length>100||page.total!==page.rows.length||page.rows.some(row=>!currentPromotion(row))||page.stores.some(store=>!store||typeof store.id!=='string'||!/^[a-z0-9-]{1,80}$/.test(store.id)||typeof store.name!=='string'||!store.name.trim()||store.name.length>120||!Number.isSafeInteger(store.count)||store.count<0))throw new Error('Store promotions need another check.');
        if(active&&owner===sequence&&requested.current===key){setData({key,page});setError('');}
      }catch(error){if(active&&owner===sequence&&requested.current===key&&!(error instanceof Error&&error.name==='AbortError'))setError(error instanceof Error?error.message:'Store promotions unavailable.');}
      finally{if(active&&owner===sequence&&requested.current===key)setLoading(false);}
    }
    const delay=setTimeout(()=>void read(),200),poll=setInterval(()=>void read(),30000);
    const visible=()=>{if(document.hidden){sequence++;controller?.abort();}else void read();};document.addEventListener('visibilitychange',visible);
    return()=>{active=false;controller?.abort();clearTimeout(delay);clearInterval(poll);document.removeEventListener('visibilitychange',visible);};
  },[key,retry]);
  return {data:data?.key===key?data.page:null,error,loading:loading||data?.key!==key&&!error,retry:()=>setRetry(value=>value+1)};
}
