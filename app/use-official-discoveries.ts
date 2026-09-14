"use client";
import {useEffect,useRef,useState} from 'react';
import {validateOfficialDiscoveryPage,type OfficialDiscoveryPage} from '../lib/official-coupon-discoveries';
export function useOfficialDiscoveries(query='',store='all',page=1,counts=false){
  const key=new URLSearchParams({q:query,store,page:String(page),...(counts?{counts:'1'}:{})}).toString();
  const requested=useRef(key);requested.current=key;
  const [state,setState]=useState<{key:string;data:OfficialDiscoveryPage|null;error:string;loading:boolean}|null>(null),[retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true,sequence=0,controller:AbortController|null=null;
    const owned=(id:number)=>active&&sequence===id&&requested.current===key;
    async function read(){
      if(document.hidden)return;
      const id=++sequence;controller?.abort();controller=new AbortController();
      setState(old=>({key,data:old?.key===key?old.data:null,error:'',loading:true}));
      try{
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]);
        const response=await fetch('/api/official-coupon-discoveries?'+key,{signal});
        if(!response.ok)throw new Error('Official coupon discoveries are temporarily unavailable.');
        const data=validateOfficialDiscoveryPage(await response.json(),counts);signal.throwIfAborted();
        if(owned(id))setState({key,data,error:'',loading:false});
      }catch(error){if(owned(id))setState({key,data:null,error:error instanceof Error&&error.name==='TimeoutError'?'The coupon check timed out. Try again.':'Official coupon discoveries are temporarily unavailable.',loading:false});}
    }
    const delay=setTimeout(()=>void read(),200),poll=setInterval(()=>void read(),30000);
    const visible=()=>{if(document.hidden){sequence++;controller?.abort();}else void read();};
    document.addEventListener('visibilitychange',visible);
    return()=>{active=false;sequence++;controller?.abort();clearTimeout(delay);clearInterval(poll);document.removeEventListener('visibilitychange',visible);};
  },[key,counts,retry]);
  const current=state?.key===key?state:null;
  return {data:current?.data||null,error:current?.error||'',loading:current?.loading??true,retry:()=>setRetry(value=>value+1)};
}
