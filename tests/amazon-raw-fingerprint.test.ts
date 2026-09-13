import test from 'node:test';
import assert from 'node:assert/strict';
import {amazonPublic,amazonState} from '../lib/amazon-public';
import {parseAmazonGridPage} from '../lib/amazon-grid.js';

const product=(asin:string,price?:string)=>({asin,title:'Synthetic offer '+asin,link:'/dp/'+asin,...(price===undefined?{}:{price:{priceToPay:{price},basisPrice:{price:'100.00'}}}),dealDetails:{state:'AVAILABLE'}});
const html=(products:unknown[],startIndex=0,nextIndex:number|null=startIndex+30,extra:Record<string,unknown>={})=>`<script>x.mountWidget('fixture',${JSON.stringify({currencyIsoCode:'USD',site:'amazon.com',promotionsSearchPageSize:30,productSearchResponse:{products,startIndex,nextIndex},...extra})})</script>`;
async function usingPages(pages:(url:URL,index:number)=>string|Response,run:(calls:URL[])=>Promise<void>){
 const original=globalThis.fetch,calls:URL[]=[];
 globalThis.fetch=async input=>{const url=new URL(String(input));assert.equal(url.origin,'https://www.amazon.com');assert.equal(url.pathname,'/deals');calls.push(url);const response=pages(url,calls.length);return typeof response==='string'?new Response(response):response;};
 try{await run(calls);}finally{globalThis.fetch=original;}
}

test('four shared-source requests reach the priced third page after distinct unpriced pages',async()=>{
 await usingPages(url=>{const n=Number(url.searchParams.get('promotionsSearchStartIndex')||0);return n===0?html([product('B000000001')],0,30):n===30?html([product('B000000002')],30,60):html([product('B000000003','25.00')],60,null);},async calls=>{
  let cursor:string|undefined;const found=new Set<string>();
  for(let i=0;i<4;i++){const before=calls.length,batch=await amazonPublic(cursor);assert.equal(calls.length,before+1);assert.equal(batch.snapshot,false);cursor=batch.cursor;for(const deal of batch.deals)found.add(deal.id);}
  assert.deepEqual(calls.map(url=>Number(url.searchParams.get('promotionsSearchStartIndex')||0)),[0,30,0,60]);assert.deepEqual([...found],['amazon-B000000003']);
 });
});
test('a repeated priced subset does not stop distinct raw ASIN pages',async()=>{
 await usingPages(url=>{const n=Number(url.searchParams.get('promotionsSearchStartIndex')||0);return html([product('B000000001','25.00'),product(n?'B000000003':'B000000002')],n,n+30);},async calls=>{
  const a=await amazonPublic(),b=await amazonPublic(a.cursor);assert.equal(new URL(amazonState(b.cursor).targets[0].next!).searchParams.get('promotionsSearchStartIndex'),'60');assert.equal(calls.length,2);
 });
});
test('identical raw pages still stop the continuation while retaining a refreshed price',async()=>{
 await usingPages(url=>{const n=Number(url.searchParams.get('promotionsSearchStartIndex')||0);return html([product('B000000001',n?'20.00':'25.00'),product('B000000002')],n,n+30);},async calls=>{
  const a=await amazonPublic(),b=await amazonPublic(a.cursor);assert.equal(amazonState(b.cursor).targets[0].next,null);assert.equal(b.deals[0].price,20);assert.equal(calls.length,2);
 });
});
test('raw page fingerprints ignore ordering and duplicate ASIN copies',()=>{
 const a=parseAmazonGridPage(html([product('B000000001'),product('B000000002')]));
 const b=parseAmazonGridPage(html([product('B000000002'),product('B000000001'),product('B000000001')]));assert.equal(a.pageFingerprint,b.pageFingerprint);
});
test('source ASINs without valid prices or titles support traversal but never become deal rows',()=>{
 const p=product('B000000001');const result=parseAmazonGridPage(html([p,{...product('B000000002'),title:null},product('B000000003','bad-price')]));
 assert.equal(result.pageFingerprint,'raw-v1:B000000001,B000000002,B000000003');assert.deepEqual(result.deals,[]);assert.deepEqual(result.observed,[]);assert.equal(result.cursor!.startIndex,30);
});
test('missing original price stays unknown and does not create a sale',()=>{
 const p={...product('B000000001','20.00'),price:{priceToPay:{price:'20.00'}}};const result=parseAmazonGridPage(html([p]));assert.equal(result.observed.length,1);assert.equal(result.observed[0].originalPrice,null);assert.equal(result.deals.length,0);assert.equal(result.pageFingerprint,'raw-v1:B000000001');
});
test('malformed ASINs and foreign-currency widgets do not produce raw identities',()=>{
 assert.equal(parseAmazonGridPage(html([product('invalid'),product('B000000001!')])).pageFingerprint,null);
 assert.equal(parseAmazonGridPage(html([product('B000000001')],0,30,{currencyIsoCode:'EUR'})).pageFingerprint,null);
 assert.equal(parseAmazonGridPage(html([product('B000000001')],0,30,{site:'amazon.co.uk'})).pageFingerprint,null);
});
test('unsafe product links remain excluded even when their raw ASIN exists',()=>{
 for(const link of ['https://evil.example/dp/B000000001','https://www.amazon.com:8443/dp/B000000001','https://name:password@www.amazon.com/dp/B000000001']){
  const result=parseAmazonGridPage(html([{...product('B000000001','20.00'),link}]));assert.equal(result.deals.length,0);assert.equal(result.observed.length,0);
 }
});
test('raw identities retain the existing hundred-row per-widget bound',()=>{
 const products=Array.from({length:110},(_,i)=>product('B'+String(i).padStart(9,'0')));const result=parseAmazonGridPage(html(products));assert.equal(result.pageFingerprint!.slice('raw-v1:'.length).split(',').length,100);
});
test('wrong offsets and backward next indices still reject continuation',()=>{
 assert.equal(parseAmazonGridPage(html([product('B000000001')]),'https://www.amazon.com/deals?promotionsSearchStartIndex=30').cursor,null);
 assert.equal(parseAmazonGridPage(html([product('B000000001')],30,30),'https://www.amazon.com/deals?promotionsSearchStartIndex=30').cursor,null);
 assert.equal(parseAmazonGridPage(html([product('B000000001')],30,0),'https://www.amazon.com/deals?promotionsSearchStartIndex=30').cursor,null);
});
test('legacy filtered fingerprint is not mistaken for a versioned raw repeated page',async()=>{
 await usingPages(()=>html([product('B000000001')],30,60),async calls=>{
  const state=amazonState();state.tick=1;state.targets[0].next='https://www.amazon.com/deals?promotionsSearchStartIndex=30';state.targets[0].fingerprint='';
  const result=await amazonPublic(JSON.stringify(state));assert.equal(new URL(amazonState(result.cursor).targets[0].next!).searchParams.get('promotionsSearchStartIndex'),'60');assert.equal(calls.length,1);
 });
});
test('head refresh preserves a deeper cursor and its raw fingerprint',async()=>{
 await usingPages(()=>html([product('B000000001')]),async calls=>{
  const state=amazonState();state.targets[0].next='https://www.amazon.com/deals?promotionsSearchStartIndex=90';state.targets[0].fingerprint='raw-v1:B000000099';
  const result=await amazonPublic(JSON.stringify(state)),next=amazonState(result.cursor).targets[0];assert.equal(next.next,state.targets[0].next);assert.equal(next.fingerprint,state.targets[0].fingerprint);assert.equal(calls.length,1);
 });
});
test('429 preserves the shared-source pause and does not dispatch a second request',async()=>{
 await usingPages(()=>new Response('Busy',{status:429,headers:{'Retry-After':'120'}}),async calls=>{await assert.rejects(amazonPublic(),(error:any)=>error.status===429&&error.retryAfterMs===120000);assert.equal(calls.length,1);});
});
