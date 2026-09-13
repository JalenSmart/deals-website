"use client";
import {useEffect,useState} from "react";
import type {Deal} from "../lib/catalog";
import type {PriceHistory} from "../lib/price-history";

export function useDealDetail(id:string|null){
  const [state,setState]=useState<{id:string|null;deal:Deal|null;history:PriceHistory|null;loading:boolean;error:string}>({id:null,deal:null,history:null,loading:false,error:""});
  useEffect(()=>{
    if(!id){setState({id:null,deal:null,history:null,loading:false,error:""});return;}
    const controller=new AbortController();let pending=false,etag="";
    setState({id,deal:null,history:null,loading:true,error:""});
    async function check(){
      if(pending)return;pending=true;
      try{
        const response=await fetch(`/api/deal?id=${encodeURIComponent(id!)}`,{signal:controller.signal,cache:"no-store",headers:etag?{"If-None-Match":etag}:{}});
        if(controller.signal.aborted)return;
        if(response.status===304){setState(s=>({...s,loading:false,error:""}));return;}
        if(response.status===404){etag="";setState({id,deal:null,history:null,loading:false,error:""});return;}
        if(!response.ok)throw new Error("This offer could not be checked. Please try again shortly.");
        const data=await response.json() as {deal:Deal;history?:PriceHistory};
        if(controller.signal.aborted)return;
        etag=response.headers.get("etag")||"";setState({id,deal:data.deal,history:data.history??null,loading:false,error:""});
      }catch(e){if(!controller.signal.aborted)setState(s=>({...s,loading:false,error:e instanceof Error?e.message:"Could not check this offer."}));}
      finally{pending=false;}
    }
    void check();const timer=setInterval(()=>{if(!document.hidden)void check();},15000);
    return()=>{controller.abort();clearInterval(timer);};
  },[id]);
  return state.id===id?state:{id,deal:null,history:null,loading:!!id,error:""};
}
