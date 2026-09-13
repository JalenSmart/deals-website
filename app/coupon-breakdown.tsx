"use client";
import {useState} from "react";
import {Copy,Check,Tag} from "lucide-react";
import {bestCouponPlan,additionalCouponTerms} from "../lib/coupons";
import {money,type Deal} from "../lib/catalog";
export default function CouponBreakdown({deal}:{deal:Deal}){
  const plan=bestCouponPlan(deal);const [copied,setCopied]=useState("");const [copyError,setCopyError]=useState("");
  const terms=additionalCouponTerms(deal).filter(term=>!plan||(term.id!==null&&!plan.promotions.some(p=>p.id===term.id)));
  const additional=terms.length?<div className="coupon-box"><Tag size={18}/><div><strong>Additional offer{terms.length>1?'s':''}</strong>{terms.map((term,index)=><div key={index}><p>{term.label}</p>{term.code&&<p>Coupon code: <code>{term.code}</code></p>}{term.requirements.length>0&&<ul>{term.requirements.map((requirement,i)=><li key={i}>{requirement}</li>)}</ul>}</div>)}<p>Eligibility varies. {terms.length>1?'These offers are':'This offer is'} not deducted from the displayed price.</p></div></div>:null;
  if(!plan)return additional;
  return <section className="coupon-breakdown" aria-label="Coupon price breakdown"><h3><Tag size={17}/> A little extra off</h3>
    <dl>{deal.originalPrice!==null&&<div><dt>{deal.reference}</dt><dd>{money(deal.originalPrice,deal.currency)}</dd></div>}
    <div><dt>Current item price</dt><dd>{money(deal.price,deal.currency)}</dd></div>
    {plan.promotions.map(p=><div key={p.id}><dt>{p.code||p.label}</dt><dd>{p.type==="percent"?`${p.value}% off`:`−${money(p.value,deal.currency)}`}</dd></div>)}
    <div className="coupon-total"><dt>With eligible {plan.promotions.length>1?"stacked offers":"coupon"}</dt><dd>{money(plan.price,deal.currency)}</dd></div></dl>
    <p className="coupon-estimate">Calculated item price before tax and shipping. Checkout acceptance is unverified.</p>
    <div className="coupon-codes">{plan.promotions.filter(p=>p.code).map(p=><button key={p.id} onClick={async()=>{try{await navigator.clipboard.writeText(p.code!);setCopied(p.code!);setCopyError("");}catch{setCopyError("Copy unavailable. You can select and copy the code.");}}} aria-label={`Copy coupon ${p.code}`}><code>{p.code}</code>{copied===p.code?<Check size={15}/>:<Copy size={15}/>}</button>)}</div>
    {copyError&&<p className="coupon-estimate" role="alert">{copyError}</p>}<ul>{plan.promotions.map(p=><li key={p.id}>{p.label}</li>)}{plan.requirements.map(r=><li key={r}>{r}</li>)}</ul><span className="sr-only" role="status">{copied&&`Copied ${copied}`}</span>
    {additional}
  </section>;
}
