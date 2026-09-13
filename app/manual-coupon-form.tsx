"use client";
import {useState,type FormEvent} from 'react';
import {Plus} from 'lucide-react';
import type {CartItem,CartOffer,Channel} from '../lib/cart-engine';

export type ManualOfferDraft = Omit<CartOffer,'id'|'verified'|'mechanism'> & {verified:false;mechanism:'other';origin:'manual';code?:string};
const money=(text:string,optional=false)=>{
  if(!text.trim()&&optional)return undefined;
  if(!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/.test(text))throw new Error('Use a dollar amount with up to two decimal places.');
  const value=Math.round(Number(text)*100);if(value>100000000)throw new Error('The amount is above the planner limit.');return value;
};

export default function ManualCouponForm({items,channel,onAdd,onCancel}:{items:readonly CartItem[];channel:Channel;onAdd:(offer:ManualOfferDraft)=>void;onCancel:()=>void}) {
  const [title,setTitle]=useState(''),[code,setCode]=useState(''),[kind,setKind]=useState<CartOffer['kind']>('amount'),[value,setValue]=useState(''),[minimum,setMinimum]=useState(''),[expiry,setExpiry]=useState(''),[scope,setScope]=useState<'cart'|'items'>('cart'),[ids,setIds]=useState<string[]>([]),[fulfillment,setFulfillment]=useState<Channel|'any'>(channel),[error,setError]=useState('');
  const candidates=[...new Map(items.filter(item=>item.itemId&&/^[1-9]\d{0,19}$/.test(item.itemId)).map(item=>[item.itemId!,item])).values()];
  function submit(event:FormEvent){
    event.preventDefault();try{
      const name=title.trim(),couponCode=code.trim();if(!name||name.length>500)throw new Error('Enter a coupon name.');
      if(couponCode.length>100||/[\u0000-\u001f]/.test(couponCode))throw new Error('Use a coupon code up to 100 characters.');
      let amountCents:number|undefined,percentBps:number|undefined;
      if(kind==='percent'){if(!/^(?:0|[1-9]\d{0,2})(?:\.\d{1,2})?$/.test(value))throw new Error('Enter a percentage with up to two decimal places.');percentBps=Math.round(Number(value)*100);if(percentBps<1||percentBps>10000)throw new Error('The percentage must be above 0 and no more than 100.');}
      else{amountCents=money(value);if(!amountCents)throw new Error('Enter an amount above zero.');}
      const minimumSpendCents=money(minimum,true);let expiresAt:string|null=null;
      if(expiry){const date=new Date(expiry);if(!Number.isFinite(date.getTime()))throw new Error('Enter a valid expiry time.');expiresAt=date.toISOString();}
      const itemIds=ids.filter(id=>candidates.some(item=>item.itemId===id));if(scope==='items'&&!itemIds.length)throw new Error('Select an item with a known Walmart item ID.');
      onAdd({title:name,...(couponCode?{code:couponCode}:{}),kind,...(amountCents!==undefined?{amountCents}:{}),...(percentBps!==undefined?{percentBps}:{}),...(minimumSpendCents!==undefined?{minimumSpendCents}:{}),expiresAt,scope:scope==='cart'?{kind:'cart'}:{kind:'items',itemIds},channel:fulfillment,verified:false,mechanism:'other',origin:'manual'});
    }catch(reason){setError(reason instanceof Error?reason.message:'Check the coupon fields.');}
  }
  return <form id="wcp-manual-coupon-form" className="wcp-entry-form wcp-coupon-form" onSubmit={submit}><label>Coupon name<input value={title} onChange={event=>setTitle(event.target.value)} placeholder="Name the offer you found" required maxLength={500}/></label><label>Code <span>optional</span><input value={code} onChange={event=>setCode(event.target.value)} placeholder="Enter the code exactly as shown" maxLength={100} autoComplete="off"/></label><div className="wcp-coupon-pair"><label>Offer type<select value={kind} onChange={event=>setKind(event.target.value as CartOffer['kind'])}><option value="amount">Dollars off</option><option value="percent">Percent off</option><option value="future_cash">Walmart Cash later</option></select></label><label>{kind==='percent'?'Percent off':'Amount in dollars'}<input inputMode="decimal" value={value} onChange={event=>setValue(event.target.value)} placeholder={kind==='percent'?'Percent':'Dollars'} required/></label></div><div className="wcp-coupon-pair"><label>Minimum spend <span>optional</span><input inputMode="decimal" value={minimum} onChange={event=>setMinimum(event.target.value)} placeholder="Unknown / none supplied"/></label><label>Fulfillment<select value={fulfillment} onChange={event=>setFulfillment(event.target.value as Channel|'any')}><option value="shipping">Shipping</option><option value="pickup">Pickup</option><option value="delivery">Delivery</option><option value="in_store">In store</option><option value="any">Not restricted in my estimate</option></select></label></div><label>Applies to<select value={scope} onChange={event=>setScope(event.target.value as 'cart'|'items')}><option value="cart">Whole basket estimate</option><option value="items">Specific Walmart item IDs</option></select></label>{scope==='items'&&<fieldset className="wcp-item-selector"><legend>Choose eligible items</legend>{candidates.length?candidates.map(item=><label key={item.itemId}><input type="checkbox" checked={ids.includes(item.itemId!)} onChange={event=>setIds(event.target.checked?[...ids,item.itemId!]:ids.filter(id=>id!==item.itemId))}/><span>{item.title}<small>Item {item.itemId}</small></span></label>):<p>These lines do not have known Walmart item IDs. Add a product with an exact ID, or keep this as a whole-basket estimate.</p>}</fieldset>}<label>Expiry <span>optional · your local time</span><input type="datetime-local" value={expiry} onChange={event=>setExpiry(event.target.value)}/></label><p className="wcp-form-note">Your estimate is unverified. It will not stack with other unconfirmed offers or reduce the confirmed calculation.</p>{error&&<p className="wcp-error" role="alert">{error}</p>}<div className="wcp-form-actions"><button type="submit" className="wcp-secondary-button"><Plus size={16}/> Add coupon estimate</button><button type="button" className="wcp-text-button" onClick={onCancel}>Cancel</button></div></form>;
}
