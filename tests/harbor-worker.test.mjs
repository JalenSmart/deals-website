import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=require('esbuild'),{Miniflare,createFetchMock}=require('miniflare');
test('browser-export parser and collector run against both captured feeds in actual workerd',async()=>{
 const script=(await build({stdin:{contents:`import {collectHarborCoupons} from './lib/harborfreight-coupons';export default {async fetch(request){try{return Response.json(await collectHarborCoupons(undefined,Number(new URL(request.url).searchParams.get('at'))))}catch(error){return Response.json({error:String(error)},{status:500})}}}`,resolveDir:process.cwd()},bundle:true,platform:'browser',format:'esm',write:false,external:['cloudflare:workers','node:*']})).outputFiles[0].text;
 const mock=createFetchMock();mock.disableNetConnect();
 for(const name of ['harborfreight-coupons.xml','harborfreight-coupons-updated.xml'])mock.get('https://go.harborfreight.com').intercept({path:'/feed/',method:'GET'}).reply(200,fs.readFileSync(new URL('./fixtures/'+name,import.meta.url),'utf8'));
 mock.get('https://go.harborfreight.com').intercept({path:'/feed/?paged=2',method:'GET'}).reply(200,fs.readFileSync(new URL('./fixtures/harborfreight-coupons-page2.xml',import.meta.url),'utf8'));
 const mf=new Miniflare({modules:true,script,compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],fetchMock:mock});
 try{
  for(const [at,partial] of [['2026-09-14T07:04:11.903Z',false],['2026-09-14T07:56:16.515Z',true]]){
   const r=await mf.dispatchFetch('https://local.test/?at='+Date.parse(at)),body=await r.json();assert.equal(r.status,200,body.error);
   assert.equal(body.discoveryFeeds.length,partial?2:1);assert.equal(body.discoveryFeeds.flatMap(feed=>feed.entries).length,partial?118:94);assert.deepEqual(body.deals,[]);
   assert.equal(body.message.includes('campaign awaiting'),false);
  }
  mock.assertNoPendingInterceptors();
 }finally{await mf.dispose();}
});
