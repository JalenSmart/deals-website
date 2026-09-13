import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.PRICE_DEALS_SITE||fileURLToPath(new URL('..',import.meta.url));
const require=createRequire(path.join(site,'package.json')),ts=require('typescript');
const filename=new URL('../lib/ulta-progressive.ts',import.meta.url),exports={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require,URL,Error,TextEncoder,crypto});
const {ULTA,ultaPageUrl,readUltaCursor,readUltaPage,createUltaCollector}=exports;
const {parseUlta}=await import(pathToFileURL(path.join(site,'lib/providers.ts')));
const fixture=n=>JSON.parse(fs.readFileSync(new URL('./fixtures/ulta/'+n,import.meta.url),'utf8'));
const head=fixture('head.json'),depth=fixture('page2.json');
const html=f=>'<title>Sale | Ulta Beauty</title><script>window.__APOLLO_STATE__ = '+JSON.stringify(f.tree)+'</script>'+f.next.map(url=>'<a href="'+url+'">Load More</a>').join('');
const failure=(message,retryAfterMs=0,status,nextCursor)=>Object.assign(new Error(message),{retryAfterMs,status,nextCursor});
const list=f=>Object.values(f.tree.ROOT_QUERY)[0].content.modules[0].items;
function synthetic(page,{next=page+1,ids=['test-'+page],empty=false}={}){
 const row=structuredClone(list(head)[0]);
 return {next:next===null?[]:[ULTA.url+'?page='+next],tree:{ROOT_QUERY:{['Page('+JSON.stringify({moduleParams:page===1?{}:{page:String(page)},url:{path:'/promotion/sale'}})+')']:{content:{modules:[{type:'ProductListingResults',items:empty?[]:ids.map(id=>({...row,productId:id,action:{url:'https://www.ulta.com/p/'+id+'?sku=12345'}}))}]}}}}};
}
const helper=request=>createUltaCollector({request,parseDeals:parseUlta,failure});
const response=f=>({text:async()=>html(f)});

test('real archived head and current page2 confirm64 items and exact continuation URLs',()=>{
 const a=readUltaPage(html(head),ULTA.url),b=readUltaPage(html(depth),ULTA.url+'?page=2');
 assert.equal(a.items.length,64);assert.equal(b.items.length,64);
 assert.equal(a.next,ULTA.url+'?page=2');assert.equal(b.next,ULTA.url+'?page=3');
 assert.equal(b.page,2);assert.notEqual(a.identity,b.identity);
 const previous=new Set(a.items.map(p=>p.productId));assert.equal(b.items.filter(p=>!previous.has(p.productId)).length,64);
});
test('actual production price parser preserves exact URLs, images and rejects source price ranges',()=>{
 const deals=parseUlta(html(depth));assert.equal(deals.length,35);assert.equal(parseUlta(html(head)).length,32);
 for(const d of deals){const p=list(depth).find(p=>'ulta-'+p.productId===d.id);assert.ok(p);assert.equal(d.url,p.action.url);assert.equal(d.image,p.image.imageUrl);assert.equal(d.price,Number(p.salePrice.replace(/[$,]/g,'')));assert.ok(d.originalPrice>d.price);assert.equal(d.availability,'unknown');assert.equal(d.currency,'USD');assert.ok(!p.salePrice.includes(' - '));}
});
test('strict continuation URLs reject authority changes, credentials, unrelated or duplicate parameters',()=>{
 for(const u of ['http://www.ulta.com/promotion/sale?page=2','https://evil.test/promotion/sale?page=2','https://me@www.ulta.com/promotion/sale?page=2','https://www.ulta.com:444/promotion/sale?page=2','/promotion/sale?page=2&page=3','/promotion/sale?page=02','/promotion/sale?page=2&loadPreviousIndex=1','/promotion/sale#fragment','/promotion/clearance?page=2','/promotion/sale?page=1.5','/promotion/sale?page=0','/promotion/sale?page=Infinity'])assert.equal(ultaPageUrl(u),null,u);
 assert.equal(ultaPageUrl('/promotion/sale?page=2').page,2);
});
test('wrong-page head body cannot refresh deeper offers',()=>assert.throws(()=>readUltaPage(html(head),ULTA.url+'?page=2'),/confirm/));
test('contradictory Apollo module page and next link fail',()=>{
 const f=synthetic(3);f.next=[ULTA.url+'?page=3'];assert.throws(()=>readUltaPage(html(f),ULTA.url+'?page=2'),/confirm/);
});
test('a head response carrying a different explicit page number fails even without a next link',()=>assert.throws(()=>readUltaPage(html(synthetic(3,{next:null})),ULTA.url),/confirm/));
test('malformed or multiple continuation links fail rather than masquerading as terminal pages',()=>{
 for(const links of [[ULTA.url+'?page=2&page=3'],['https://evil.test/'],[ULTA.url+'?page=2',ULTA.url+'?page=3']]){const f=structuredClone(head);f.next=links;assert.throws(()=>readUltaPage(html(f),ULTA.url));}
});
test('verified terminal depth pages and explicitly empty terminal pages are supported',()=>{
 const f=synthetic(2,{next:null});assert.equal(readUltaPage(html(f),ULTA.url+'?page=2').next,null);
 const empty=synthetic(2,{next:null,empty:true});assert.equal(readUltaPage(html(empty),ULTA.url+'?page=2').items.length,0);
 assert.throws(()=>readUltaPage(html(synthetic(1,{next:null,empty:true})),ULTA.url),/empty/);
});
test('missing, ambiguous or oversized listing states fail closed',()=>{
 assert.throws(()=>readUltaPage('<title>Verify you are human</title>',ULTA.url));
 const f=structuredClone(head);Object.values(f.tree.ROOT_QUERY)[0].content.modules.push(structuredClone(Object.values(f.tree.ROOT_QUERY)[0].content.modules[0]));assert.throws(()=>readUltaPage(html(f),ULTA.url),/ambiguous/);
 const big=synthetic(1,{ids:Array.from({length:201},(_,i)=>String(i))});assert.throws(()=>readUltaPage(html(big),ULTA.url),/ambiguous/);
});
test('corrupt and unsafe cursors reset without requesting their stored URL',()=>{
 const base=readUltaCursor();
 for(const patch of [{next:'https://evil.test/'},{turn:'depth'},{next:ULTA.url+'?page=5'},{headNext:ULTA.url+'?page=3'},{headFingerprint:'not-a-hash'},{extra:true}])assert.equal(JSON.stringify(readUltaCursor(JSON.stringify({...base,...patch}))),JSON.stringify(base));
});
test('one request each turn rotates head,D2,head,D3,head,D4 without wholesale withdrawals',async()=>{
 const urls=[],run=helper(async url=>{urls.push(url);return response(synthetic(ultaPageUrl(url).page));});let cursor;
 for(let i=0;i<9;i++){const batch=await run(cursor);cursor=batch.cursor;assert.equal(batch.snapshot,false);assert.equal(batch.withdraw,undefined);}
 assert.deepEqual(urls.map(x=>ultaPageUrl(x).page),[1,2,1,3,1,4,1,2,1]);
 assert.equal(ULTA.intervalMs,180000);assert.equal(ULTA.ttlMs,1800000);assert.ok(6*ULTA.intervalMs<ULTA.ttlMs);
});
test('a terminal depth page rotates back using previously published head continuation',async()=>{
 const pages=[],run=helper(async url=>{const p=ultaPageUrl(url).page;pages.push(p);return response(synthetic(p,{next:p===2?null:2}));});let cursor;
 for(let i=0;i<4;i++)cursor=(await run(cursor)).cursor;
 assert.deepEqual(pages,[1,2,1,2]);
});
test('head with no continuation clears saved deep discovery',async()=>{
 let count=0;const run=helper(async url=>response(synthetic(ultaPageUrl(url).page,{next:++count===3?null:ultaPageUrl(url).page+1})));let cursor;
 for(let i=0;i<3;i++)cursor=(await run(cursor)).cursor;
 const s=readUltaCursor(cursor);assert.equal(s.next,null);assert.equal(s.turn,'head');
});
test('transport429 preserves the exact backoff error and makes no additional request',async()=>{
 let calls=0;const error=failure('too many',3600000,429);const run=helper(async()=>{calls++;throw error;});await assert.rejects(run(),e=>e===error);assert.equal(calls,1);
});
test('depth404 resets only future discovery and preserves retryAfter',async()=>{
 const first=await helper(async()=>response(head))();let calls=0;const run=helper(async()=>{calls++;throw failure('gone',99999,404);});await assert.rejects(run(first.cursor),e=>e.status===404&&e.retryAfterMs===99999&&readUltaCursor(e.nextCursor).turn==='head');assert.equal(calls,1);
});
test('repeated head identities on a deeper response are rejected without publishing a batch',async()=>{
 const first=await helper(async()=>response(head))();const repeated=structuredClone(head);const key=Object.keys(repeated.tree.ROOT_QUERY)[0],page=repeated.tree.ROOT_QUERY[key];delete repeated.tree.ROOT_QUERY[key];repeated.tree.ROOT_QUERY['Page({"moduleParams":{"page":"2"},"url":{"path":"/promotion/sale"}})']=page;repeated.next=[ULTA.url+'?page=3'];
 await assert.rejects(helper(async()=>response(repeated))(first.cursor),/repeated/);
});
test('real head and real page2 collector batches keep old IDs and price parser output unchanged',async()=>{
 const run=helper(async url=>response(ultaPageUrl(url).page===1?head:depth));const a=await run(),b=await run(a.cursor);
 assert.deepEqual(b.deals.map(d=>[d.id,d.price,d.originalPrice]),parseUlta(html(depth)).map(d=>[d.id,d.price,d.originalPrice]));assert.equal(b.snapshot,false);assert.equal(readUltaCursor(b.cursor).next,ULTA.url+'?page=3');
});
test('unrelated recommendation products outside the listing module cannot enter the batch',async()=>{
 const f=structuredClone(head),foreign=structuredClone(list(head)[0]);foreign.productId='not-in-listing';f.tree.recommendations=[foreign];
 assert.ok(parseUlta(html(f)).some(d=>d.id==='ulta-not-in-listing'));
 const batch=await helper(async()=>response(f))();assert.ok(!batch.deals.some(d=>d.id==='ulta-not-in-listing'));
});
test('a recommendation with the same product ID cannot replace the listing SKU or price in either tree order',async()=>{
 for(const first of [true,false]){
  const f=synthetic(1),observed=list(f)[0],foreign=structuredClone(observed);
  foreign.salePrice='$1.00';foreign.action.url='https://www.ulta.com/p/other-shade?sku=99999';foreign.image.imageUrl='https://media.ultainc.com/i/ulta/99999';
  f.tree=first?{recommendations:[foreign],...f.tree}:{...f.tree,recommendations:[foreign]};
  const batch=await helper(async()=>response(f))();assert.equal(batch.deals.length,1);
  assert.equal(batch.deals[0].price,26);assert.equal(batch.deals[0].originalPrice,52);
  assert.equal(batch.deals[0].url,observed.action.url);assert.equal(batch.deals[0].image,observed.image.imageUrl);
 }
});
test('the production parser receives only the exact projected listing data',async()=>{
 const f=synthetic(1),foreign=structuredClone(list(f)[0]);foreign.productId='foreign';
 f.tree.recommendations=[foreign];list(f)[0].recommendations=[foreign];
 let input;
 const batch=await createUltaCollector({request:async()=>response(f),failure,parseDeals:body=>{input=body;return parseUlta(body);}})();
 assert.equal(batch.deals.length,1);assert.ok(!input.includes('recommendations'));assert.ok(!input.includes('foreign'));
 assert.ok(!input.includes('ROOT_QUERY'));assert.equal(input.match(/productId/g).length,1);
});
test('malformed, non-dollar, range and nonscalar sale or reference prices are excluded before parsing',async()=>{
 const bad=['$oops','$','$0.00','$-1.00','-$1.00','$1e2','$1.999','$1.2','$01.00','$1,20.00','$12-$24','$12 – $24','$12 to $24','$12 / $24','USD 12.00','€12.00','12.00',12,null,{},['$12.00'],' $12.00 ','$12.00\n','$99999999999999999.00'];
 for(const field of ['salePrice','listPrice'])for(const value of bad){
  const f=synthetic(1,{ids:['bad','good']});list(f)[0][field]=value;
  const batch=await helper(async()=>response(f))();
  assert.deepEqual(batch.deals.map(d=>d.id),['ulta-good'],field+': '+JSON.stringify(value));
 }
});
test('valid scalar dollar amounts keep their exact listed value including correctly grouped thousands',async()=>{
 for(const [sale,reference,price,original] of [['$12','$24',12,24],['$0.99','$2.00',0.99,2],['$1,234.56','$2,345.67',1234.56,2345.67]]){
  const f=synthetic(1);Object.assign(list(f)[0],{salePrice:sale,listPrice:reference});
  const batch=await helper(async()=>response(f))();assert.equal(batch.deals.length,1);
  assert.equal(batch.deals[0].price,price);assert.equal(batch.deals[0].originalPrice,original);
 }
});
test('conflicting duplicate product IDs are excluded regardless of order or conflicting price validity',async()=>{
 const mutations=[p=>p.salePrice='$1.00',p=>p.listPrice='$99.00',p=>p.salePrice='$oops',p=>p.action.url+='&variant=other',p=>p.image.imageUrl+='-other',p=>p.promoText='Different qualification'];
 for(const mutate of mutations)for(const reverse of [false,true]){
  const f=synthetic(1,{ids:['conflicting','good']}),duplicate=structuredClone(list(f)[0]);mutate(duplicate);
  list(f).push(duplicate);if(reverse)list(f).reverse();
  const batch=await helper(async()=>response(f))();assert.deepEqual(batch.deals.map(d=>d.id),['ulta-good']);
 }
});
test('an identical duplicate listing is retained once while a later conflict cannot be resurrected',async()=>{
 const f=synthetic(1),row=list(f)[0];list(f).push(structuredClone(row));
 const batch=await helper(async()=>response(f))();assert.equal(batch.deals.length,1);
 list(f).push({...structuredClone(row),salePrice:'$1.00'},structuredClone(row));
 assert.equal((await helper(async()=>response(f))()).deals.length,0);
});
test('unchanged and increased scalar prices are excluded without suppressing other observed discounts',async()=>{
 const f=synthetic(1,{ids:['equal','higher','discount']});
 list(f)[0].salePrice=list(f)[0].listPrice;list(f)[1].salePrice='$100.00';
 const batch=await helper(async()=>response(f))();assert.deepEqual(batch.deals.map(d=>d.id),['ulta-discount']);
});
