"use client";
import {useEffect,useRef,useState} from 'react';
import type {CartInput,CartResult} from '../lib/cart-engine';
import CartCalculatorWorker from './cart-calculator.worker?worker';

export function useCartCalculator(input:Omit<CartInput,'now'>,now:number){
  const key=JSON.stringify(input),current=useRef(key);current.current=key;
  const running=useRef<{worker:Worker;timer:ReturnType<typeof setTimeout>}|null>(null);
  const [calculation,setCalculation]=useState<{key:string;result:CartResult;at:number;expiresAt:number}|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  function stop(){if(running.current){running.current.worker.terminate();clearTimeout(running.current.timer);running.current=null;}}
  useEffect(()=>{stop();setBusy(false);setError('');return stop;},[key]);
  function calculate(){
    stop();setError('');setBusy(true);
    const at=Date.now(),id=crypto.randomUUID();
    try{
      const worker=new CartCalculatorWorker();
      const timer=setTimeout(()=>{if(running.current?.worker!==worker)return;stop();setBusy(false);setError('The calculation took too long. Try again with fewer offers.');},15000);
      running.current={worker,timer};
      worker.onmessage=(event:MessageEvent<{id:string;result?:CartResult;error?:string}>)=>{
        if(event.data.id!==id||current.current!==key||running.current?.worker!==worker)return;
        stop();setBusy(false);
        if(event.data.error||!event.data.result){setError(event.data.error||'No calculation was returned. Try again.');return;}
        const expiries=input.offers.map(offer=>offer.expiresAt?Date.parse(offer.expiresAt):Infinity).filter(expiry=>expiry>at);
        setCalculation({key,result:event.data.result,at,expiresAt:Math.min(at+60000,...expiries)});
      };
      worker.onerror=()=>{if(running.current?.worker!==worker)return;stop();setBusy(false);setError('The calculator could not start. Reload this page and try again.');};
      worker.postMessage({id,input:{...input,now:new Date(at).toISOString()}});
    }catch{stop();setBusy(false);setError('This browser could not start the calculator. Try a current browser.');}
  }
  const dirty=!calculation||calculation.key!==key||calculation.expiresAt<=now;
  return {calculate,calculating:busy,error,dirty,result:calculation?.result||null,calculatedAt:calculation?new Date(calculation.at).toISOString():undefined};
}
