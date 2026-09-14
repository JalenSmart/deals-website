import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL,fileURLToPath} from 'node:url';
const SITE=fileURLToPath(new URL('..',import.meta.url)).replace(/[\\/]$/,'');
const clone=value=>JSON.parse(JSON.stringify(value));
const {parseOfficeDepotPromotions}=await import(pathToFileURL(SITE+'/lib/officedepot-promotions.ts'));
const {parseJCPenneyPromotions}=await import(pathToFileURL(SITE+'/lib/jcpenney-promotions.ts'));
const {parseKohlsPromotions}=await import(pathToFileURL(SITE+'/lib/kohls-promotions.ts'));
const kohlsDetails=fs.readFileSync(SITE+'/tests/fixtures/kohls-printpass.html','utf8');
const {currentPromotion,calendarBounds,PROMOTION_TTL_MS}=await import(pathToFileURL(SITE+'/lib/retailer-promotions.ts'));
const definitions=[
 {source:'officedepot',now:Date.parse('2026-09-14T04:00:52.790Z'),parse:parseOfficeDepotPromotions,fixture:'officedepot-promotions.html'},
 {source:'jcpenney',now:Date.parse('2026-09-14T03:13:46Z'),parse:parseJCPenneyPromotions,fixture:'jcpenney-promotions.html'},
 {source:'kohls',now:Date.parse('2026-09-14T06:20:00Z'),parse:(html,at)=>parseKohlsPromotions(html,kohlsDetails,'https://www.kohls.com/ecom/PrintPass/GENERIC_CUSTOMERAPPRECIATION/20260910.html',at),fixture:'kohls-listing.html'}
].map(def=>({...def,html:fs.readFileSync(SITE+'/tests/fixtures/'+def.fixture,'utf8')}));

export function buildCases(){
 const cases=[];
 for(const def of definitions){
  const make=at=>def.parse(def.html,at);
  function add(name,change=()=>{},accept=false){
   const input={feed:make(def.now),lease:{lease:'d6dc2f22-0eb5-40ca-b932-a3c661955ebd',source:def.source,claimedAt:def.now-1000,mode:'promotions-v1'},now:def.now};
   change(input,make);cases.push({name:def.source+': '+name,source:def.source,accept,...input});
  }
  add('actual parser output',()=>{},true);
  add('delayed publish retains TTL',input=>{input.now+=10000;},true);
  add('earlier publication cutoff retained',input=>{input.feed.entries.forEach(row=>row.validUntil=input.now+1000);},true);
  add('five-second future skew normalized',(input,make)=>{input.feed=make(input.now+5000);},true);
  add('claim-minus-five-second boundary',(input,make)=>{input.feed=make(input.lease.claimedAt-5000);},true);
  add('fresh complete empty feed',input=>{input.feed.entries=[];},true);
  add('last millisecond of lease',input=>{input.now=input.lease.claimedAt+89999;},true);
  add('expired lease exact boundary',input=>{input.now=input.lease.claimedAt+90000;});
  add('consumed lease',input=>{input.lease.consumed=true;});
  add('wrong lease mode',input=>{input.lease.mode='public-v1';});
  add('noninteger claim timestamp',input=>{input.lease.claimedAt+=0.5;});
  add('future lease beyond skew',input=>{input.lease.claimedAt=input.now+5001;});
  add('future timestamp beyond skew',(input,make)=>{input.feed=make(input.now+5001);});
  add('timestamp too far before claim',(input,make)=>{input.feed=make(input.lease.claimedAt-5001);});
  add('stale empty feed',input=>{input.feed.entries=[];input.feed.observedAt=new Date(input.now-120000).toISOString();});
  add('invalid empty timestamp',input=>{input.feed.entries=[];input.feed.observedAt='not-a-date';});
  add('wrong empty-feed name',input=>{input.feed.entries=[];input.feed.retailer='Other';});
  add('lease source mismatch',input=>{input.lease.source='bestbuy';});
  add('feed source mismatch',input=>{input.feed.retailerId='bestbuy';});
  add('row source mismatch',input=>{input.feed.entries[0].retailerId='bestbuy';});
  add('row name mismatch',input=>{input.feed.entries[0].retailer='Other';});
  add('row timestamp differs from feed',input=>{input.feed.entries[0].observedAt=new Date(input.now-1).toISOString();});
  add('ID and code mismatch',input=>{input.feed.entries[0].code='DIFFERENT20';});
  add('wrong ID prefix',input=>{input.feed.entries[0].id='other:'+input.feed.entries[0].id;});
  add('duplicate IDs and codes',input=>{input.feed.entries.push(clone(input.feed.entries[0]));});
  add('unknown feed property',input=>{input.feed.debug=false;});
  add('unknown row property',input=>{input.feed.entries[0].extraField=false;});
  add('foreign source URL',input=>{input.feed.entries[0].sourceUrl='https://example.test/';});
  add('noncanonical source path',input=>{input.feed.entries[0].sourceUrl=def.source==='officedepot'?'https://www.officedepot.com/':'https://www.jcpenney.com/';});
  add('foreign shop URL',input=>{input.feed.entries[0].shopUrl='https://example.test/';});
  add('wrong precision',input=>{input.feed.entries[0].datePrecision=def.source==='kohls'?'minute':'date-only';});
  add('wrong source zone',input=>{input.feed.entries[0].sourceTimezone=def.source==='officedepot'?'America/Chicago':'America/New_York';});
  add('invented later TTL',input=>{input.feed.entries[0].validUntil=input.now+PROMOTION_TTL_MS+1;});
  add('expired row',input=>{input.feed.entries[0].validUntil=input.now;});
  add('false checkout flag changed',input=>{input.feed.entries[0].checkoutVerified=true;});
  add('false cart flag changed',input=>{input.feed.entries[0].cartCalculationAllowed=true;});
  add('Staples-only metadata',input=>{input.feed.entries[0].redemption='retailer-clip';});
  add('empty terms',input=>{input.feed.entries[0].terms=[];});
  add('nested terms',input=>{input.feed.entries[0].terms=[['nested']];});
  add('blank title',input=>{input.feed.entries[0].title='   ';});
  add('blank subtitle',input=>{input.feed.entries[0].subtitle=' \t\n ';});
  add('blank terms',input=>{input.feed.entries[0].terms=[' \t\n '];});
  add('missing entries',input=>{delete input.feed.entries;});
  if(def.source==='officedepot'){
   add('canonical action URL required',input=>{input.feed.entries[0].shopUrl='https://www.officedepot.com/print';});
   add('ID date mismatch',input=>{input.feed.entries[0].id='officedepot:SUMMER20:2026-09-25';});
   add('invented start',input=>{input.feed.entries[0].startsAt='2026-06-21T03:00:00Z';});
   add('incorrect Eastern deadline',input=>{input.feed.entries[0].expiresAt='2026-09-27T04:59:00.000Z';});
  }else if(def.source==='kohls'){
   add('invented timestamp',input=>{input.feed.entries[0].expiresAt='2026-09-20T23:59:59-05:00';});
   add('missing date-only start',input=>{input.feed.entries[0].validFromDate=null;});
   add('wrong PrintPass family',input=>{input.feed.entries[0].detailsUrl='https://www.kohls.com/ecom/PrintPass/OTHER/20260910.html';});
   add('wrong source calendar identity',input=>{input.feed.entries[0].validThroughDate='2026-09-21';});
  }else{
   add('duplicate code with distinct item ID',input=>{const row=clone(input.feed.entries[0]);row.id='jcpenney:00000000-0000-4000-8000-000000000000:'+row.code;input.feed.entries.push(row);});
   add('missing item ID',input=>{input.feed.entries[0].id='jcpenney::'+input.feed.entries[0].code;});
   add('start date disagreement',input=>{input.feed.entries[0].validFromDate='2026-09-01';});
   add('future advertised start',input=>{input.feed.entries[0].startsAt='2026-09-15T00:00:00-05:00';input.feed.entries[0].validFromDate='2026-09-15';});
   add('offsetless expiry',input=>{input.feed.entries[0].expiresAt='2026-09-13T23:59:59';});
  }
 }
 return cases;
}

// The adapter invokes actual strict ingress validation and returns its normalized feed.
export async function runProbes(validate){
 const results=[];
 for(const entry of buildCases()){
  const before=clone(entry.feed);let output,error;
  try{output=await validate(entry.feed,entry.lease,entry.now,entry.source);}catch(caught){error=caught;}
  if(!entry.accept){results.push({name:entry.name,passed:!!error,expected:'reject',actual:error?'rejected':'accepted'});continue;}
  try{
   if(error)throw error;
   const at=Math.min(Date.parse(before.observedAt),entry.now),iso=new Date(at).toISOString();
   assert.equal(output.retailerId,before.retailerId);assert.equal(output.retailer,before.retailer);assert.equal(output.observedAt,iso);
   assert.equal(output.entries.length,before.entries.length);assert.deepEqual(entry.feed,before,'input was mutated');
   for(let index=0;index<output.entries.length;index++){
    const row=output.entries[index],original=before.entries[index];assert.equal(row.observedAt,iso);
    assert(currentPromotion(row,entry.now),'consumer validation failed');
    const end=original.datePrecision==='date-only'?calendarBounds(original.validFromDate,original.validThroughDate).end:Date.parse(original.expiresAt);
    assert(row.validUntil<=Math.min(original.validUntil,at+PROMOTION_TTL_MS,end),'validity extended');
    const strip=value=>{const{observedAt,validUntil,...rest}=value;return rest;};assert.deepEqual(strip(row),strip(original),'advertised evidence changed');
   }
   results.push({name:entry.name,passed:true,expected:'accept',actual:'accepted with bounded identical evidence'});
  }catch(caught){results.push({name:entry.name,passed:false,expected:'accept',actual:String(caught.message||caught)});}
 }
 return{total:results.length,passed:results.filter(row=>row.passed).length,failed:results.filter(row=>!row.passed),results};
}

if(process.argv.includes('--fixtures-only')){
 const all=buildCases();
 for(const entry of all.filter(row=>row.name.endsWith('actual parser output')))assert(entry.feed.entries.every(row=>currentPromotion(row,entry.now)));
 console.log(JSON.stringify({ready:true,cases:all.length,validCases:all.filter(row=>row.accept).length,fixtures:all.filter(row=>row.name.endsWith('actual parser output')).map(row=>({source:row.source,rows:row.feed.entries.length,fieldCount:Object.keys(row.feed.entries[0]).length})),note:'Ingress checks await the actual module.'},null,2));
}
