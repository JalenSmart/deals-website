import type {SourceFreshness} from '../lib/source-freshness';
import {ChevronDown} from 'lucide-react';
function age(milliseconds:number|null){
  if(milliseconds===null)return 'Unknown';
  const minutes=Math.ceil(milliseconds/60000);
  if(minutes<1)return 'Just checked';if(minutes<60)return `${minutes} min`;
  const hours=Math.floor(minutes/60),rest=minutes%60;
  return `${hours}h${rest?` ${rest}m`:''}`;
}
export default function ListingFreshness({value}:{value:SourceFreshness}){
  if(!value.total)return null;
  return <details className="source-freshness"><summary><ChevronDown size={14} aria-hidden="true"/>Listing freshness <span>{value.within15Minutes.toLocaleString()} / {value.total.toLocaleString()} checked within 15 min</span></summary>
    <dl><div><dt>Median age</dt><dd>{age(value.medianAgeMs)}</dd></div><div><dt>95% of usable checks within</dt><dd>{age(value.p95AgeMs)}</dd></div><div><dt>Oldest observation</dt><dd>{age(value.oldestAgeMs)}</dd></div></dl>
    <p>{value.overOneHour.toLocaleString()} {value.overOneHour===1?'observation':'observations'} over one hour old{value.unknown?`; ${value.unknown.toLocaleString()} with an unusable or future check time`:''}. Based on {value.known.toLocaleString()} usable check times at {new Date(value.asOf).toLocaleTimeString()}.</p>
    <p>A successful request can check one page. These ages describe retained listings across the source; they do not measure when a retailer changed its prices or confirm checkout availability.</p>
  </details>;
}
