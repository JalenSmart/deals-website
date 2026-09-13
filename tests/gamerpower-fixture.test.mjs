import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const {parseGamerPower,giveawayDeadline}=await import(new URL("../lib/gamerpower.ts",import.meta.url));
const source=JSON.parse(readFileSync(new URL('./fixtures/gamerpower-20260913.json',import.meta.url),'utf8'));
const now=Date.parse('2026-09-13T16:00:00Z');
const row=id=>source.find(value=>value.id===id);

test('the public fixture excludes expired listings and platform advertisements',()=>{
  const parsed=parseGamerPower(source,now),ids=new Set(parsed.map(value=>value.id));
  for(const id of [3769,3498,3632,502,27,2409,3293,1531])assert.equal(ids.has(`gamerpower-${id}`),false,`Excluded fixture ${id}`);
  assert.equal(parsed.length,90);
  for(const id of [3486,2817])assert.equal(ids.has(`gamerpower-${id}`),true,`Playable access ${id}`);
});

test('material restrictions survive when description and instructions differ',()=>{
  const parsed=parseGamerPower([row(3719),row(2965),row(2394),row(3775),row(2341),row(3398)],now);
  const notes=id=>parsed.find(value=>value.id===`gamerpower-${id}`).note;
  assert.match(notes(3719),/requires the base game/i);assert.match(notes(3719),/10 ARP/);
  assert.match(notes(2965),/30 days/);assert.match(notes(2394),/new players only/);
  assert.match(notes(3775),/not be available in all regions/i);assert.match(notes(3775),/Install the Epic Games Store App/);
  assert.match(notes(2341),/subscribe to their newsletter/i);assert.match(notes(3398),/opt in to email communications/i);
});

test('GamerPower worth is not treated as a verified former checkout price',()=>{
  const parsed=parseGamerPower([row(3719),row(3728),row(3486)],now);
  for(const deal of parsed){assert.equal(deal.price,0);assert.equal(deal.originalPrice,null);assert.equal(deal.discount,null);assert.equal(deal.availability,'unknown');assert.equal(deal.productIdentity,undefined);assert.equal(deal.coupon,null);}
  assert.match(parsed.find(value=>value.id==='gamerpower-3719').note,/GamerPower lists a value of \$4\.99/);
  assert.equal(parsed.find(value=>value.id==='gamerpower-3486').giveawayType,'playtest');
  assert.equal(parsed.find(value=>value.id==='gamerpower-3719').giveawayType,'loot');
});

test('unknown expiry stays unknown and impossible dates do not roll over',()=>{
  assert.deepEqual(giveawayDeadline('N/A'),{endsAt:null});
  for(const input of ['2026-02-30 23:59:00','2026-13-01 00:00:00','2026-09-13 24:01:00','tomorrow',null])assert.throws(()=>giveawayDeadline(input));
  const projected=parseGamerPower([row(3728)],now)[0];assert.equal(projected.endsAt,null);assert.equal(projected.lastChecked,new Date(now).toISOString());
});

test('error envelopes, conflicting identity, foreign URLs, and price text do not publish',()=>{
  assert.throws(()=>parseGamerPower({status:0,message:'Unavailable'},now));
  assert.throws(()=>parseGamerPower([row(3719),{...row(3719),title:'Different product'}],now));
  for(const url of ['https://evil.test/open/product','https://www.gamerpower.com:8443/open/product','https://name:secret@www.gamerpower.com/open/product'])assert.throws(()=>parseGamerPower([{...row(3719),open_giveaway_url:url}],now));
  for(const worth of ['up to $25','$10-$20','EUR 10','$-5','NaN',undefined])assert.throws(()=>parseGamerPower([{...row(3719),worth}],now));
});
