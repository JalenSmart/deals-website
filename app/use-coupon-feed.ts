"use client";
import {useEffect,useRef,useState} from 'react';
import type {CouponCatalogPage} from '../lib/coupon-catalog';
export function useCouponFeed(params:URLSearchParams,enabled=true){
  const key=params.toString(),requested=useRef(key);requested.current=key;
  const [data,setData]=useState<{key:string;page:CouponCatalogPage}|null>(null);
  const [error,setError]=useState(''),[loading,setLoading]=useState(true),[retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true,controller:AbortController|null=null,sequence=0;
    setError('');setLoading(enabled);
    if(!enabled)return;
    async function read(){
      const owner=++sequence;
      controller?.abort();controller=new AbortController();
      try{
        const response=await fetch(`/api/coupons?${key}`,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]),cache:'no-store'});
        if(!response.ok)throw new Error('Coupon sources are refreshing. Please try again.');
        const page=await response.json() as CouponCatalogPage;
        if(active&&owner===sequence&&requested.current===key){setData({key,page});setError('');}
      }catch(error){if(active&&owner===sequence&&!(error instanceof Error&&error.name==='AbortError'))setError(error instanceof Error?error.message:'Coupons unavailable.');}
      finally{if(active&&owner===sequence)setLoading(false);}
    }
    const timer=setTimeout(()=>void read(),200);
    const poll=setInterval(()=>{if(!document.hidden)void read();},30000);
    const visible=()=>{if(!document.hidden)void read();};document.addEventListener('visibilitychange',visible);
    return()=>{active=false;controller?.abort();clearTimeout(timer);clearInterval(poll);document.removeEventListener('visibilitychange',visible);};
  },[key,enabled,retry]);
  return {data:enabled&&data?.key===key?data.page:null,error,loading:enabled&&(loading||data?.key!==key&&!error),retry:()=>setRetry(value=>value+1)};
}
