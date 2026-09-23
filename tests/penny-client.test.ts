import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePennyFeed,pennyObservationKey,pennyRetryDelay} from '../app/use-penny-feed';
import {newPennyAlerts,pennySeenJSON,readPennySeen,type PennyAlertCandidate} from '../app/use-penny-alerts';
import type {PennyEntry,PennyFeed} from '../lib/penny-deals';

const now=Date.parse('2026-09-18T15:00:00.000Z');
const iso=(offset=0)=>new Date(now+offset).toISOString();
function entry(overrides:Partial<PennyEntry>={}):PennyEntry{return {id:'deal:hd-123',kind:'advertised',retailerId:'homedepot',retailerName:'The Home Depot',title:'Exact penny test item',priceCents:1,currency:'USD',observedAt:iso(),discoveredAt:iso(),expiresAt:iso(600000),availability:'unknown',condition:'new',priceTerms:[],url:'/out/hd-123',source:'homedepot',dealId:'hd-123',...overrides};}
function page(overrides:Partial<PennyFeed>={}):PennyFeed{return {entries:[entry()],sources:[{id:'homedepot',name:'The Home Depot',state:'live',count:1,checkedAt:iso(),message:'Public source'}],asOf:iso(),nextPollMs:2000,hasMore:false,localStatus:'available',sourceZip:null,...overrides};}
function candidate(overrides:Partial<PennyAlertCandidate>={}):PennyAlertCandidate{return {key:'test-key',title:'A fresh exact-cent observation',retailer:'The Home Depot',observedAt:iso(),discoveredAt:iso(),expiresAt:now+600000,evidence:'advertised',...overrides};}

test('penny client accepts routed retailer offers and explicit reviewed local observations',()=>{
  assert.equal(parsePennyFeed(page(),null).entries[0].url,'/out/hd-123');
  const local=entry({id:'local:123',kind:'local-report',url:'https://www.homedepot.com/p/123',branchId:'123',branchName:'Store 123',address:'Example address',zip:'10001'});
  assert.equal(parsePennyFeed(page({entries:[local],sourceZip:'10001'}),'10001').entries[0].kind,'local-report');
});

test('penny client refuses approximate prices, unsafe links and out-of-scope local evidence',()=>{
  for(const bad of [
    {...entry(),priceCents:0}, {...entry(),priceCents:2}, {...entry(),currency:'EUR'},
    entry({url:'javascript:alert(1)'}),entry({url:'//evil.example/path'}),entry({url:'/out/x?redirect=https://evil.example'}),entry({url:'https://user:pass@store.example/'}),
    entry({observedAt:iso(1)}),entry({discoveredAt:'invalid'}),
    entry({kind:'local-report',branchId:'123',address:'Example',zip:'10002'}),
  ])assert.throws(()=>parsePennyFeed(page({entries:[bad as PennyEntry],sourceZip:'10001'}),'10001'));
  assert.throws(()=>parsePennyFeed(page({sourceZip:'10001'}),'10002'));
  assert.throws(()=>parsePennyFeed(page({entries:[entry(),entry()]}),null));
});

test('ZIP-scoped advertised prices require matching source location evidence',()=>{
  const scoped=page({entries:[entry({zip:'28546'})],sourceZip:'28546'});
  assert.equal(parsePennyFeed(scoped,'28546').entries[0].zip,'28546');
  for(const row of [entry(),entry({zip:'10001'})])assert.throws(()=>parsePennyFeed({...scoped,entries:[row]},'28546'));
});

test('penny retry pacing respects both Retry-After forms and bounded error backoff',()=>{
  const response=(retry:string)=>({status:503,headers:new Headers({'Retry-After':retry})});
  assert.equal(pennyRetryDelay(response('90'),0,now),90000);
  assert.equal(pennyRetryDelay(response(new Date(now+120000).toUTCString()),0,now),120000);
  assert.equal(pennyRetryDelay(response('invalid'),0,now),2000);
  assert.equal(pennyRetryDelay(response('invalid'),8,now),60000);
  assert.equal(pennyRetryDelay(response('0'),0,now),2000);
});

test('refresh-only changes do not change alert identity; price epochs and branches do',()=>{
  const original=entry({productId:'sku-123',branchId:'store-a'});
  assert.equal(pennyObservationKey(original),pennyObservationKey({...original,observedAt:iso(10000)}));
  assert.notEqual(pennyObservationKey(original),pennyObservationKey({...original,branchId:'store-b'}));
  assert.notEqual(pennyObservationKey(original),pennyObservationKey({...original,discoveredAt:iso(10000)}));
});

test('only unseen, unexpired, genuinely recent observations can notify',()=>{
  const fresh=candidate(),seen=new Map([['already-seen',now]]);
  const rows=[fresh,fresh,candidate({key:'already-seen'}),candidate({key:'expired',expiresAt:now}),candidate({key:'future',observedAt:iso(1)}),candidate({key:'old-price',observedAt:iso(-600001)}),candidate({key:'old-discovery',discoveredAt:iso(-600001)}),candidate({key:'invalid',observedAt:'not-a-date'})];
  assert.deepEqual(newPennyAlerts(rows,seen,now).map(row=>row.key),['test-key']);
  assert.deepEqual(newPennyAlerts([candidate({evidence:'local-report',observedAt:iso(-5*3600000),discoveredAt:iso()})],new Map(),now),[]);
});

test('seen history is versioned, capped and rejects corrupt or future timestamps',()=>{
  const stored=new Map<string,number>([['current',now],['old',now-8*86400000],['future',now+1]]);
  assert.deepEqual([...readPennySeen(pennySeenJSON(stored,now),now).keys()],['current']);
  assert.equal(readPennySeen('invalid',now).size,0);
  assert.equal(readPennySeen('{"version":2,"entries":[["x",1]]}',now).size,0);
  const oversized=new Map(Array.from({length:2500},(_,i)=>[`item-${i}`,now-i] as [string,number]));
  assert.equal(readPennySeen(pennySeenJSON(oversized,now),now).size,2000);
});
