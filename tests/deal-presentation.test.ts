import test from "node:test";
import assert from "node:assert/strict";
import {dealIdFromSearch,dealShareUrl} from "../lib/deal-links";
import {isCurrentOffer} from "../lib/deal-freshness";
import {normalize} from "../lib/retailer-core";

test("shared links preserve exact compound IDs while excluding private browsing context",()=>{
  const id="cheapshark-Yxz+/=a&b";
  const url=dealShareUrl("https://example.com/?q=private-search&zip=10001#account",id);
  assert.equal(new URL(url).pathname,"/");
  assert.deepEqual([...new URL(url).searchParams.keys()],["deal"]);
  assert.equal(new URL(url).hash,"");
  assert.equal(dealIdFromSearch(new URL(url).search),id);
});
test("malformed or oversized selected IDs cannot enter URL state",()=>{
  for(const search of ["", "?deal=", "?deal=%00", "?deal=%0A", `?deal=${"x".repeat(301)}`]) assert.equal(dealIdFromSearch(search),null);
});
test("a failed feed refresh cannot keep an ended offer locally eligible",()=>{
  const endsAt="2026-09-13T04:00:00.000Z", deadline=Date.parse(endsAt);
  const cached={availability:"unknown" as const,endsAt};
  assert.equal(isCurrentOffer(cached,deadline-1),true);
  assert.equal(isCurrentOffer(cached,deadline),false);
  assert.equal(isCurrentOffer(cached,deadline+60000),false);
  assert.equal(isCurrentOffer({availability:"out-of-stock",endsAt:null},deadline),false);
  assert.equal(isCurrentOffer({availability:"unknown",endsAt:"invalid"},deadline),false);
});
test("a normalized price observation does not imply stock evidence",()=>{
  const item={id:"steam-1",source:"steam",retailer:"Steam",retailerId:"steam",title:"Example game",price:10,url:"https://store.steampowered.com/app/1/"};
  assert.equal(normalize(item).availability,"unknown");
  assert.equal(normalize({...item,availability:"in-stock"}).availability,"in-stock");
});
