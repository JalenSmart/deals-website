import test from 'node:test';
import assert from 'node:assert/strict';
import {gamerpower,parseGamerPower,giveawayDeadline,GAMERPOWER_URL} from '../lib/gamerpower';
import {giveawayLabel} from '../lib/giveaway-labels';
import {isCurrentOffer} from '../lib/deal-freshness';
const now=Date.parse('2026-09-13T13:30:00Z');
const row=(patch:Record<string,unknown>={})=>({id:1,title:'Example Game Key Giveaway',worth:'$19.99',type:'Game',status:'Active',description:'A region-specific game. Base game required for extras.',instructions:'Sign in with a free account.',platforms:'PC, Steam',open_giveaway_url:'https://www.gamerpower.com/open/example-game',end_date:'N/A',...patch});
test('giveaway parser retains exact supplied full-size photo with thumbnail fallback',()=>{
 const image='https://www.gamerpower.com/offers/1b/example.jpg',thumbnail='https://www.gamerpower.com/offers/1/example.jpg';
 const result=parseGamerPower([row({image,thumbnail})],now)[0];assert.equal(result.image,image);assert.deepEqual(result.imageFallbacks,[thumbnail]);
});

test('all eligible giveaway types are labeled without unsupported savings',()=>{
 const deals=parseGamerPower([row(),row({id:2,type:'DLC'}),row({id:3,type:'Early Access',title:'Example Beta Key Giveaway'})],now);
 assert.deepEqual(deals.map(giveawayLabel),['Game giveaway','DLC / in-game item','Playtest access']);
 for(const deal of deals){assert.equal(deal.category,'gaming');assert.equal(deal.currency,'USD');assert.equal(deal.originalPrice,null);assert.equal(deal.discount,null);assert.equal(deal.price,0);assert.equal(deal.availability,'unknown');assert.equal(deal.lastChecked,new Date(now).toISOString());assert.equal(deal.availableAt,null);assert.equal(deal.image,'');}
 assert.equal(giveawayLabel({source:'walmart',giveawayType:'loot'}),null);
 assert.match(deals[1].note!,/Base game required/);assert.match(deals[1].note!,/Sign in with a free account/);
});
test('platform promotions and non-active entries never become free games',()=>{
 const deals=parseGamerPower([row({type:'Other'}),row({id:2,type:'Early Access',title:'DungeonLoot: Open Beta Has Arrived!'}),row({id:3,type:'Early Access',title:'GamerPower Mobile App'}),row({id:4,status:'Expired'})],now);
 assert.deepEqual(deals,[]);
});
test('missing or unexpected status aborts a snapshot rather than withdrawing valid offers',()=>{
 for(const status of [undefined,null,'','active','Unavailable',false,{}])assert.throws(()=>parseGamerPower([row({id:2}),row({status})],now),/Invalid giveaway status/);
});
test('no-timezone cutoff is deterministic and hides ended offers even while Active',()=>{
 const deadline=giveawayDeadline('2026-09-17 23:59:00');assert.equal(deadline.endsAt,'2026-09-17T09:59:00.000Z');assert.equal(deadline.label,'2026-09-17 23:59:00');
 const end=Date.parse(deadline.endsAt!);const [deal]=parseGamerPower([row({end_date:deadline.label})],end-1);
 assert.equal(isCurrentOffer(deal,end-1),true);assert.equal(isCurrentOffer(deal,end),false);assert.deepEqual(parseGamerPower([row({end_date:deadline.label})],end),[]);
 assert.equal(deal.giveawayEndsText,deadline.label);assert.match(deal.note!,/does not specify a timezone/);
});
test('unknown dates stay unknown; impossible dates and unsupported values fail',()=>{
 assert.deepEqual(giveawayDeadline('N/A'),{endsAt:null});
 for(const value of ['2026-02-30 00:00:00','2026-02-29 00:00:00','2026-09-17 24:00:00','2026-09-17 12:99:00','tomorrow',null])assert.throws(()=>giveawayDeadline(value));
 for(const worth of ['up to $25','$10-$20','EUR 10','$-5','N/A extra',undefined])assert.throws(()=>parseGamerPower([row({worth})],now));
 const [deal]=parseGamerPower([row({worth:'N/A'})],now);assert.equal(deal.originalPrice,null);assert.doesNotMatch(deal.note!,/lists a value/);
});
test('identical duplicate IDs collapse; conflicting IDs abort the snapshot',()=>{
 assert.equal(parseGamerPower([row(),row()],now).length,1);
 assert.throws(()=>parseGamerPower([row(),row({status:'Expired'})],now));
 assert.throws(()=>parseGamerPower([row(),row({title:'Different'})],now));
});
test('malformed envelopes, oversized fields and unsafe links fail closed',()=>{
 for(const data of [{status:500},null,Array(1001).fill(row()),[null],[row({id:'1'})],[row({type:'NewType'})],[row({title:'x'.repeat(501)})],[row({instructions:''})]])assert.throws(()=>parseGamerPower(data,now));
 for(const open_giveaway_url of ['http://www.gamerpower.com/open/example','https://evil.test/open/example','https://www.gamerpower.com:8443/open/example','https://name:secret@www.gamerpower.com/open/example','https://www.gamerpower.com/open/example?redirect=elsewhere','https://www.gamerpower.com/admin'])assert.throws(()=>parseGamerPower([row({open_giveaway_url})],now));
});
test('HTML in instructions becomes readable text without active markup',()=>{
 const [deal]=parseGamerPower([row({instructions:'Visit <a href="https://example.test">the provider</a>.<br>Read eligibility.<script>steal()</script>'})],now);
 assert.match(deal.note!,/Visit the provider\.\nRead eligibility\./);assert.doesNotMatch(deal.note!,/<a|<script|steal\(/);
});
test('collector makes one all-type request and recognizes documented empty status',async()=>{
 const original=globalThis.fetch;const calls:string[]=[];
 try{globalThis.fetch=async input=>{calls.push(String(input));return Response.json([row()]);};const result=await gamerpower();assert.equal(result.deals.length,1);assert.deepEqual(calls,[GAMERPOWER_URL]);assert(!GAMERPOWER_URL.includes('type=game'));
 globalThis.fetch=async()=>Response.json({status:201,status_message:'No active giveaways found'},{status:201});assert.deepEqual((await gamerpower()).deals,[]);
 globalThis.fetch=async()=>Response.json({status:500,message:'Failed'});await assert.rejects(gamerpower());
 globalThis.fetch=async()=>new Response('',{status:429,headers:{'Retry-After':'120'}});await assert.rejects(gamerpower(),(error:any)=>error.status===429&&error.retryAfterMs===120000);
 }finally{globalThis.fetch=original;}
});
