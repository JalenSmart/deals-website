"use client";
import {useEffect,useRef,useState} from 'react';
import {Copy,Check} from 'lucide-react';
import {offerIdentity} from '../lib/offer-identity';
import type {Deal} from '../lib/catalog';

export default function OfferIdentity({deal}:{deal:Deal}){
  const {fields,conflict}=offerIdentity(deal);
  const [copied,setCopied]=useState(''),[message,setMessage]=useState('');
  const attempt=useRef(0);
  const signature=JSON.stringify([deal.id,fields,conflict]);
  const identity=useRef(signature);identity.current=signature;
  useEffect(()=>{setCopied('');setMessage('');return()=>{attempt.current++;};},[signature]);
  async function copy(label:string,value:string){
    const current=++attempt.current;
    try{await navigator.clipboard.writeText(value);if(current===attempt.current&&identity.current===signature){setCopied(label);setMessage(`${label} copied.`);}}
    catch{if(current===attempt.current&&identity.current===signature){setCopied('');setMessage('Select the identifier below to copy it.');}}
  }
  if(!fields.length&&!conflict)return null;
  const fieldRow=(field:typeof fields[number])=><div key={field.label}><dt>{field.label}</dt><dd><input aria-label={field.label} readOnly value={field.value} onFocus={event=>event.target.select()}/><button type="button" aria-label={`Copy ${field.label}`} onClick={()=>copy(field.label,field.value)}>{copied===field.label?<Check size={16}/>:<Copy size={16}/>}</button></dd></div>;
  return <section className="offer-identity" aria-label="Exact listing identifiers"><h3>Match the exact listing</h3><p>Compare these identifiers at the store. A different seller or variant can have a different price.</p>{conflict&&<p className="identity-warning">The source identifiers conflict. Confirm the exact item on the store’s listing.</p>}<dl>{fields.slice(0,1).map(fieldRow)}</dl>{fields.length>1&&<details><summary>Seller and variant details</summary><dl>{fields.slice(1).map(fieldRow)}</dl></details>}<span role="status">{message}</span></section>;
}
