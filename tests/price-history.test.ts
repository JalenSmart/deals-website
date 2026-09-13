import test from "node:test";
import assert from "node:assert/strict";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import PriceHistoryPanel from "../app/price-history";
import {presentHistory,emptyHistory,HISTORY_WINDOW_MS} from "../lib/price-history";
import type {Deal} from "../lib/catalog";

const now=Date.parse("2026-09-13T08:00:00.000Z");
const deal={id:"example-1",price:20,originalPrice:100,lastChecked:new Date(now).toISOString()} as Deal;
const series={series_key:"fixture",last_observed_at:now,last_recorded_at:now,last_price_cents:2000};
test("history never backfills a listed original price or discovery time",()=>{
  assert.deepEqual(presentHistory(deal,null,[],now),emptyHistory());
  assert.deepEqual(presentHistory(deal,series,[],now).points,[{observedAt:now,recordedAt:now,priceCents:2000}]);
});
test("captured source time and price must both match the recorded series",()=>{
  assert.equal(presentHistory(deal,{...series,last_observed_at:now+1},[],now).status,"pending");
  assert.equal(presentHistory(deal,{...series,last_price_cents:1999},[],now).status,"pending");
});
test("history excludes records beyond the captured check, outside retention or with invalid cents",()=>{
  const rows=[{observed_at:now-10,recorded_at:now-5,price_cents:2500},{observed_at:now+1,recorded_at:now,price_cents:100},{observed_at:now-HISTORY_WINDOW_MS-1,recorded_at:now,price_cents:100},{observed_at:now-20,recorded_at:now,price_cents:1999.9}];
  assert.deepEqual(presentHistory(deal,series,rows,now).points,[{observedAt:now-10,recordedAt:now-5,priceCents:2500},{observedAt:now,recordedAt:now,priceCents:2000}]);
});
test("source observation and recording time stay separate",()=>{
  const past={...deal,lastChecked:new Date(now-60000).toISOString()};
  assert.deepEqual(presentHistory(past,{...series,last_observed_at:now-60000},[],now).points,[{observedAt:now-60000,recordedAt:now,priceCents:2000}]);
});
test("bounded output keeps latest real observation and exact cent precision",()=>{
  const rows=Array.from({length:300},(_,i)=>({observed_at:now-300+i,recorded_at:now,price_cents:101+i}));
  const result=presentHistory(deal,series,rows,now);assert.equal(result.points.length,121);assert.equal(result.points.at(-1)?.priceCents,2000);assert.ok(result.points.every((p,i)=>!i||p.observedAt>result.points[i-1].observedAt));
});
test("unavailable history never claims collection has started",()=>{
  const html=renderToStaticMarkup(createElement(PriceHistoryPanel,{history:emptyHistory("unavailable")}));
  assert.match(html,/temporarily unavailable/);assert.doesNotMatch(html,/History starts|Lowest shown/);
});
test("a single actual check renders an honest first-record state",()=>{
  const html=renderToStaticMarkup(createElement(PriceHistoryPanel,{history:presentHistory(deal,series,[],now)}));
  assert.match(html,/First recorded check/);assert.match(html,/\$20\.00/);assert.doesNotMatch(html,/\$100\.00|price-history-chart/);
});
test("recorded changes render discrete observations and accessible exact values",()=>{
  const history=presentHistory(deal,series,[{observed_at:now-60000,recorded_at:now-30000,price_cents:1900}],now);
  const html=renderToStaticMarkup(createElement(PriceHistoryPanel,{history}));
  assert.match(html,/Lowest \$19\.00, highest \$20\.00/);assert.match(html,/Gaps between checks are unknown/);assert.match(html,/Saved /);assert.equal((html.match(/<circle/g)||[]).length,2);
});
