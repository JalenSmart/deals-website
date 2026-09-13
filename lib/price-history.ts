import type {Deal} from "./catalog";

export const HISTORY_DAYS=30;
export const HISTORY_WINDOW_MS=HISTORY_DAYS*86400000;
export type PriceObservation={observedAt:number;recordedAt:number;priceCents:number};
export type PriceHistory={status:"available"|"pending"|"unavailable";windowDays:number;points:PriceObservation[]};
export type HistorySeries={series_key:string;last_observed_at:number;last_recorded_at:number;last_price_cents:number};
export type HistoryPoint={observed_at:number;recorded_at:number;price_cents:number};
export const emptyHistory=(status:PriceHistory["status"]="pending"):PriceHistory=>({status,windowDays:HISTORY_DAYS,points:[]});

// The database chooses the series from this listing's current identity. The
// source timestamp and price must still match the row captured by the request.
export function presentHistory(deal:Deal,series:HistorySeries|null,rows:HistoryPoint[],now=Date.now()):PriceHistory{
  const observedAt=Date.parse(deal.lastChecked),priceCents=Math.round(deal.price*100);
  if(!series||series.last_observed_at!==observedAt||series.last_price_cents!==priceCents)return emptyHistory();
  const valid=(point:PriceObservation)=>Number.isSafeInteger(point.observedAt)&&Number.isSafeInteger(point.recordedAt)&&Number.isSafeInteger(point.priceCents)&&point.priceCents>=0&&point.priceCents<=100000000&&point.observedAt>=now-HISTORY_WINDOW_MS&&point.observedAt<=observedAt&&point.observedAt<=now+300000&&point.recordedAt>0&&point.recordedAt<=now+300000;
  const latest={observedAt,recordedAt:series.last_recorded_at,priceCents};
  if(!valid(latest))return emptyHistory("unavailable");
  const points=new Map<number,PriceObservation>();
  for(const row of rows){const point={observedAt:row.observed_at,recordedAt:row.recorded_at,priceCents:row.price_cents};if(valid(point))points.set(point.observedAt,point);}
  points.set(latest.observedAt,latest);
  return {status:"available",windowDays:HISTORY_DAYS,points:[...points.values()].sort((a,b)=>a.observedAt-b.observedAt).slice(-121)};
}
