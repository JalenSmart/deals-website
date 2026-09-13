"use client";

import {useEffect,useRef,useState} from 'react';
import type {SavedCheck,SavedFind} from '../lib/saved-finds';

export function useSavedChecks(items:readonly SavedFind[]){
  const key=[...new Set(items.map(item=>item.id))].sort().join('\n'),requested=useRef(key);requested.current=key;
  const [snapshot,setSnapshot]=useState<{key:string;checks:Record<string,SavedCheck>}>({key:'',checks:{}}),[refresh,setRefresh]=useState(0);
  useEffect(()=>{
    let active=true,pending=false,resume=false,controller:AbortController|null=null;
    const ids=key?key.split('\n'):[];
    async function check(){
      if(!active||pending||!ids.length||document.hidden)return;
      resume=false;pending=true;controller=new AbortController();
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]);
      setSnapshot({key,checks:Object.fromEntries(ids.map(id=>[id,{status:'loading'}]))});
      let cursor=0;
      const publish=(id:string,result:SavedCheck)=>{if(active&&!controller?.signal.aborted&&requested.current===key)setSnapshot(previous=>({key,checks:{...(previous.key===key?previous.checks:{}),[id]:result}}));};
      async function worker(){
        while(active&&cursor<ids.length){if(document.hidden){controller?.abort();break;}
          const id=ids[cursor++];
          if(signal.aborted){publish(id,{status:'error'});continue;}
          try{
            const response=await fetch(`/api/deal?id=${encodeURIComponent(id)}`,{signal,cache:'no-store'});
            if(response.status===404){publish(id,{status:'not-found'});continue;}
            if(!response.ok)throw new Error('Unavailable');
            const data=await response.json() as {deal?:unknown};signal.throwIfAborted();
            publish(id,{status:'ok',deal:data.deal,receivedAt:Date.now()});
          }catch{publish(id,{status:'error'});}
        }
      }
      try{await Promise.all(Array.from({length:Math.min(3,ids.length)},worker));}finally{pending=false;if(resume&&active&&!document.hidden){resume=false;void check();}}
    }
    void check();const timer=setInterval(()=>void check(),30000);
    const visible=()=>{if(document.hidden){resume=false;controller?.abort();}else if(pending){if(controller?.signal.aborted)resume=true;}else void check();};document.addEventListener('visibilitychange',visible);
    return()=>{active=false;controller?.abort();clearInterval(timer);document.removeEventListener('visibilitychange',visible);};
  },[key,refresh]);
  return {checks:snapshot.key===key?snapshot.checks:{},refresh:()=>setRefresh(value=>value+1)};
}

