"use client";
import {useEffect,useRef,useState} from "react";
import {Copy,Check,Tag} from "lucide-react";
import {bestCouponPlan,additionalCouponTerms} from "../lib/coupons";
import {money,type Deal} from "../lib/catalog";
export default function CouponBreakdown({deal}:{deal:Deal}){
  const plan=bestCouponPlan(deal);
  const scope=JSON.stringify([deal.id,deal.source,deal.price,deal.coupon,deal.promotions,deal.couponCandidates]);
  const latest=useRef({deal,scope});latest.current={deal,scope};
  const mounted=useRef(false),request=useRef(0);
  const [feedback,setFeedback]=useState<{scope:string;code:string;error:boolean}|null>(null);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;request.current++;};},[]);
  const terms=additionalCouponTerms(deal).filter(term=>!plan||(term.id!==null&&!plan.promotions.some(p=>p.id===term.id)));
  const codes=new Set([...(plan?.promotions??[]),...terms].map(offer=>offer.code).filter(Boolean));
  const visibleFeedback=feedback?.scope===scope&&codes.has(feedback.code)?feedback:null;
  const copied=visibleFeedback&&!visibleFeedback.error?visibleFeedback.code:'';
  const copyError=visibleFeedback?.error?'Copy unavailable. You can select and copy the code.':'';
  function currentCode(code:string){
    if(!mounted.current||latest.current.scope!==scope)return false;
    const current=latest.current.deal,now=Date.now(),currentPlan=bestCouponPlan(current,now);
    return [...(currentPlan?.promotions??[]),...additionalCouponTerms(current,now)].some(offer=>offer.code===code);
  }
  async function copy(code:string){
    if(!mounted.current)return;
    const id=++request.current;setFeedback(null);
    if(!currentCode(code))return;
    try{await navigator.clipboard.writeText(code);if(id===request.current&&currentCode(code))setFeedback({scope,code,error:false});}
    catch{if(id===request.current&&currentCode(code))setFeedback({scope,code,error:true});}
  }
  const codeButton=(code:string)=><button key={code} onClick={()=>copy(code)} aria-label={`Copy coupon ${code}`}><code>{code}</code>{copied===code?<Check size={15}/>:<Copy size={15}/>}</button>;
  const copyFeedback=<>{copyError&&<p className="coupon-estimate" role="alert">{copyError}</p>}<span className="sr-only" role="status">{copied&&`Copied ${copied}`}</span></>;
  const additional=terms.length?<div className="coupon-box"><Tag size={18}/><div><strong>Additional offer{terms.length>1?'s':''}</strong>{terms.map((term,index)=><div key={index}><p>{term.label}</p>{term.code&&<div className="coupon-codes">{codeButton(term.code)}</div>}{term.requirements.length>0&&<ul>{term.requirements.map((requirement,i)=><li key={i}>{requirement}</li>)}</ul>}</div>)}<p>Eligibility varies. {terms.length>1?'These offers are':'This offer is'} not deducted from the displayed price.</p></div></div>:null;
  if(!plan)return additional?<>{additional}{copyFeedback}</>:null;
  return <section className="coupon-breakdown" aria-label="Coupon price breakdown"><h3><Tag size={17}/> A little extra off</h3>
    <dl>{deal.originalPrice!==null&&<div><dt>{deal.reference}</dt><dd>{money(deal.originalPrice,deal.currency)}</dd></div>}
    <div><dt>Current item price</dt><dd>{money(deal.price,deal.currency)}</dd></div>
    {plan.promotions.map(p=><div key={p.id}><dt>{p.code||p.label}</dt><dd>{p.type==="percent"?`${p.value}% off`:`−${money(p.value,deal.currency)}`}</dd></div>)}
    <div className="coupon-total"><dt>With eligible {plan.promotions.length>1?"stacked offers":"coupon"}</dt><dd>{money(plan.price,deal.currency)}</dd></div></dl>
    <p className="coupon-estimate">Calculated item price before tax and shipping. Checkout acceptance is unverified.</p>
    <div className="coupon-codes">{[...new Set(plan.promotions.map(p=>p.code).filter((code):code is string=>!!code))].map(codeButton)}</div>
    {copyFeedback}<ul>{plan.promotions.map(p=><li key={p.id}>{p.label}</li>)}{plan.requirements.map(r=><li key={r}>{r}</li>)}</ul>
    {additional}
  </section>;
}
