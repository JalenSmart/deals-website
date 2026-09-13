"use client";
import {useCallback,useEffect,useState} from "react";
import type {Deal} from "../lib/catalog";
import type {PriceHistory} from "../lib/price-history";

export function useDealDetail(id:string|null){
  const [state,setState]=useState<{id:string|null;deal:Deal|null;history:PriceHistory|null;loading:boolean;error:string}>({id:null,deal:null,history:null,loading:false,error:""});
  const [attempt,setAttempt]=useState(0);
  const retry=useCallback(()=>setAttempt(value=>value+1),[]);
  useEffect(()=>{
    if(!id){setState({id:null,deal:null,history:null,loading:false,error:""});return;}
    let disposed=false,pending=false,etag="",active:AbortController|null=null;
    setState({id,deal:null,history:null,loading:true,error:""});
    async function check(){
      if(disposed||pending)return;
      pending=true;
      const controller=new AbortController();active=controller;
      const cancelled=new Promise<never>((_,reject)=>controller.signal.addEventListener("abort",()=>reject(new Error("This check took too long. Try again.")),{once:true}));
      const deadline=setTimeout(()=>controller.abort(),12000);
      try{
        const read=async()=>{
          const response=await fetch(`/api/deal?id=${encodeURIComponent(id!)}`,{signal:controller.signal,cache:"no-store",headers:etag?{"If-None-Match":etag}:{}});
          controller.signal.throwIfAborted();
          const data=response.ok?await response.json() as {deal:Deal;history?:PriceHistory}:null;
          controller.signal.throwIfAborted();
          return {response,data};
        };
        const {response,data}=await Promise.race([read(),cancelled]);
        if(disposed)return;
        if(response.status===304){
          if(!etag)throw new Error("Could not confirm this offer.");
          setState(s=>({...s,loading:false,error:""}));return;
        }
        if(response.status===404){etag="";setState({id,deal:null,history:null,loading:false,error:""});return;}
        if(!response.ok||!data?.deal||data.deal.id!==id)throw new Error("Could not confirm this offer.");
        etag=response.headers.get("etag")||"";
        setState({id,deal:data.deal,history:data.history??null,loading:false,error:""});
      }catch{
        if(!disposed)setState(s=>({...s,loading:false,error:controller.signal.aborted?"This check took too long. Try again.":"This offer could not be checked. Please try again shortly."}));
      }finally{
        clearTimeout(deadline);
        if(active===controller)active=null;
        pending=false;
      }
    }
    void check();
    const timer=setInterval(()=>{if(!document.hidden)void check();},15000);
    return()=>{disposed=true;active?.abort();clearInterval(timer);};
  },[id,attempt]);
  return {...(state.id===id?state:{id,deal:null,history:null,loading:!!id,error:""}),retry};
}
