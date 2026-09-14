import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {buildHostedDiscoveryCompletion,decodeDiscoveryRecords} from '../lib/discovery-collector-atomic';
import {parseHarborCouponRss,parseHarborCouponCampaign} from '../lib/harborfreight-coupons';
import {officialDiscoveryKey} from '../lib/official-coupon-discoveries';
import {executeCompletion} from './collector-support/sqlite-runner.mjs';
function setup(){
  const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../drizzle/0000_brown_bedlam.sql',import.meta.url),'utf8'));
  const now=Date.now(),owner=randomUUID(),p=parseHarborCouponRss(readFileSync(new URL('./fixtures/harborfreight-coupons.xml',import.meta.url),'utf8'),Date.parse('2026-09-14T07:04:11.903Z'));
  const feed=parseHarborCouponCampaign(p.campaigns[0].content,p.campaigns[0],p.products,'2026-09-14T07:04:11.903Z',true);
  feed.observedAt=new Date(now).toISOString();
  for(const row of feed.entries){row.observedAt=feed.observedAt;row.validUntil=now+1800000;row.validThroughDate=new Date(now+7*86400000).toISOString().slice(0,10);row.sourcePublishedAt=new Date(now-60000).toISOString();}
  db.prepare('INSERT INTO price_locks VALUES(?,?,?)').run('scanner:harborfreight',owner,now+90000);
  const input={source:'harborfreight',owner,revision:randomUUID(),status:{id:'harborfreight',name:'Harbor Freight',state:'live' as const,count:0,checkedAt:new Date(now).toISOString(),message:'Checked',nextCheck:now+900000,failures:0},discoveryFeeds:[feed]};
  return {db,now,feed,input};
}
test('obsolete owners cannot publish discoveries, success status or a late failure',()=>{
  for(const state of ['missing','expired','replaced']){const s=setup();try{
    if(state==='missing')s.db.exec('DELETE FROM price_locks');else if(state==='expired')s.db.prepare('UPDATE price_locks SET until=?').run(Date.now()-1);else s.db.prepare('UPDATE price_locks SET owner=?').run(randomUUID());
    assert.equal(executeCompletion(s.db,buildHostedDiscoveryCompletion(s.input,s.now)).won,false);assert.equal(s.db.prepare('SELECT count(*) n FROM price_records').get()!.n,0);
  }finally{s.db.close();}}
});
test('success publishes only its campaign; repeated and late failed completions cannot overwrite it',()=>{
  const s=setup();try{
    s.db.prepare('INSERT INTO price_records VALUES(?,?,?,?,?)').run('publisher-feed:harborfreight','publisher-feed','{"retained":true}',s.now,s.now+12345);
    const batch=buildHostedDiscoveryCompletion(s.input,s.now);assert(executeCompletion(s.db,batch).won);assert.equal(executeCompletion(s.db,batch).won,false);
    const record=()=>s.db.prepare('SELECT value,expires_at FROM price_records WHERE key=?').get(officialDiscoveryKey(s.feed));const before=record();
    assert.equal(executeCompletion(s.db,buildHostedDiscoveryCompletion({...s.input,revision:randomUUID(),discoveryFeeds:undefined,status:{...s.input.status,state:'error'}},s.now)).won,false);assert.deepEqual(record(),before);
    assert.equal(s.db.prepare("SELECT value FROM price_records WHERE key='publisher-feed:harborfreight'").get()!.value,'{"retained":true}');
  }finally{s.db.close();}
});
test('failed campaign write rolls back ownership and every preceding write',()=>{
  const s=setup();try{
    const batch=buildHostedDiscoveryCompletion(s.input,s.now);batch.statements.splice(2,0,{sql:'INSERT INTO absent_table VALUES(1)',params:[]});assert.throws(()=>executeCompletion(s.db,batch));
    assert.equal(s.db.prepare('SELECT owner FROM price_locks').get()!.owner,s.input.owner);assert.equal(s.db.prepare('SELECT count(*) n FROM price_records').get()!.n,0);
  }finally{s.db.close();}
});
test('bounded reader reports capacity failures instead of truncating current coupon totals',()=>{
  assert.equal(decodeDiscoveryRecords(Array.from({length:16},()=>({value:'{}'}))).length,16);
  assert.throws(()=>decodeDiscoveryRecords(Array.from({length:17},()=>({value:'{}'}))));assert.throws(()=>decodeDiscoveryRecords([{value:null}]));
});
