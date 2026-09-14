"use client";
import {useId} from "react";
import {ChartNoAxesColumnIncreasing} from "lucide-react";
import type {PriceHistory as History} from "../lib/price-history";
import {money} from "../lib/catalog";

const date=(value:number)=>new Date(value).toLocaleString("en-US",{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
export default function PriceHistory({history,priceUnit}:{history:History|null;priceUnit?:string}){
  const amount=(cents:number)=>money(cents/100)+(priceUnit?` ${priceUnit}`:'');
  const id=useId(),points=history?.status==="available"?history.points:[],latest=points.at(-1);
  const low=points.length?Math.min(...points.map(p=>p.priceCents)):0,high=points.length?Math.max(...points.map(p=>p.priceCents)):0;
  const first=points[0],span=latest&&first?latest.observedAt-first.observedAt:0;
  return <section className="price-history" aria-labelledby={id}>
    <div className="price-history-heading"><h3 id={id}><ChartNoAxesColumnIncreasing size={17} aria-hidden="true"/>Observed listing prices</h3><span>30-day window</span></div>
    {!latest?<p className="price-history-status">{history?.status==="pending"?"History starts with our next successful check of this listing.":"Price history is temporarily unavailable."}</p>:<>
      <div className="price-history-stats"><div><span>Lowest shown</span><strong>{amount(low)}</strong></div><div><span>Latest check</span><strong>{amount(latest.priceCents)}</strong></div></div>
      {points.length>1?<>
        <svg className="price-history-chart" viewBox="0 0 400 94" role="img" aria-label={`${points.length} saved price records, from ${date(first.observedAt)} to ${date(latest.observedAt)}. Lowest ${amount(low)}, highest ${amount(high)}. Exact records are listed below.`}>
          <line x1="12" y1="77" x2="388" y2="77" className="price-history-baseline"/>
          {points.map((p,i)=>{const x=12+(span?(p.observedAt-first.observedAt)/span:0.5)*376,y=high===low?44:16+(high-p.priceCents)/(high-low)*58;return <circle key={p.observedAt} cx={x} cy={y} r={i===points.length-1?4.5:3} className={i===points.length-1?"price-history-latest":"price-history-point"}><title>{`${date(p.observedAt)}: ${amount(p.priceCents)}`}</title></circle>;})}
        </svg>
        <div className="price-history-dates"><time dateTime={new Date(first.observedAt).toISOString()}>{date(first.observedAt)}</time><time dateTime={new Date(latest.observedAt).toISOString()}>{date(latest.observedAt)}</time></div>
      </>:<p className="price-history-status">First recorded check: {date(latest.observedAt)}. More checks will build the history.</p>}
      <details className="price-history-records"><summary>View {points.length} saved price {points.length===1?"record":"records"}</summary><div className="price-history-table" role="region" aria-label="Saved price records" tabIndex={0}><table><caption>Up to 120 saved price changes and the latest successful check, within 30 days. Times use your device’s time zone.</caption><thead><tr><th scope="col">Observed</th><th scope="col">Item price</th></tr></thead><tbody>{[...points].reverse().map(p=><tr key={p.observedAt}><td><time dateTime={new Date(p.observedAt).toISOString()}>{date(p.observedAt)}</time><small>Saved {date(p.recordedAt)}</small></td><td>{amount(p.priceCents)}</td></tr>)}</tbody></table></div></details>
    </>}
    <p className="price-history-note">Recorded item prices, before extra coupons, shipping or tax. Gaps between checks are unknown. Seller, variant and local availability may be unspecified; check the store’s listing.</p>
  </section>;
}
