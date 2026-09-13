"use client";
import {useEffect,useRef,useState} from 'react';
import type {CartInput,CartItem} from '../lib/cart-engine';
import type {AddonEstimate} from '../lib/addon-estimates';
import AddonWorker from './addon-calculator.worker?worker';
export type AddonRequest={baseline:Omit<CartInput,'now'>;addon:CartItem;basis:string;validUntil:number|null};
export function useAddonCalculator(input:AddonRequest|null,now:number){
  const key=JSON.stringify(input),current=useRef(key);current.current=key;
  const flight=useRef<{worker:Worker;timer:ReturnType<typeof setTimeout>}|null>(null);
  const [calculation,setCalculation]=useState<{key:string;result:AddonEstimate;at:number;expiresAt:number}|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  function stop(){if(flight.current){flight.current.worker.terminate();clearTimeout(flight.current.timer);flight.current=null;}}
  useEffect(()=>{stop();setCalculation(null);setBusy(false);setError('');return stop;},[key]);
  function calculate(){
    stop();setCalculation(null);setBusy(false);setError('');if(!input)return;const at=Date.now();
    if(input.validUntil!==null&&input.validUntil<=at){setError('The saved offer needs another check before comparing.');return;}
    setBusy(true);const id=crypto.randomUUID();
    try{
      const worker=new AddonWorker();
      const timer=setTimeout(()=>{if(flight.current?.worker!==worker)return;stop();setBusy(false);setError('The comparison took too long. Try again with fewer coupons.');},15000);
      flight.current={worker,timer};
      worker.onmessage=(event:MessageEvent<{id:string;result?:AddonEstimate;error?:string}>)=>{
        if(event.data.id!==id||current.current!==key||flight.current?.worker!==worker)return;
        stop();setBusy(false);
        if(!event.data.result||event.data.error){setError(event.data.error||'No comparison was returned.');return;}
        const expiries=input.baseline.offers.map(offer=>offer.expiresAt?Date.parse(offer.expiresAt):Infinity).filter(end=>end>at);
        const expiresAt=Math.min(at+60000,input.validUntil??Infinity,...expiries);
        setCalculation({key,result:event.data.result,at,expiresAt});
      };
      worker.onerror=()=>{if(flight.current?.worker!==worker)return;stop();setBusy(false);setError('The comparison could not start. Reload and try again.');};
      worker.postMessage({id,baseline:{...input.baseline,now:new Date(at).toISOString()},addon:input.addon});
    }catch{stop();setBusy(false);setError('This browser could not start the comparison. Try a current browser.');}
  }
  const isCurrent=()=>!!input&&!!calculation&&calculation.key===current.current&&calculation.expiresAt>Date.now();
  return {calculate,calculating:busy,error,isCurrent,result:calculation&&calculation.key===key&&calculation.expiresAt>now&&input?calculation.result:null,at:calculation?.at};
}
