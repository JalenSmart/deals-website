import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {moduleLoader} from './plain-cart-harness.mjs';
const parser=moduleLoader()('lib/jcpenney-promotions');
const now=Date.parse('2026-09-14T03:13:46Z'),secret='PRIVATE-SENTINEL-8675309';
const errorFor=(html,meta)=>{try{parser.parseJCPenneyPromotions(html,now,meta);assert.fail('Expected rejection');}catch(error){assert.match(error.message,/^JCPenney did not return the recognized coupon page \[/);return error.message;}};

test('response metadata does not change recognized coupon output',()=>{
 const html=readFileSync(new URL('./fixtures/jcpenney-promotions.html',import.meta.url),'utf8');
 const rows=parser.parseJCPenneyPromotions(html,now);
 assert.deepEqual(rows.entries.filter(row=>row.code!==null).map(row=>row.code),['BEDROOM','LV2TEACH','4U2SAVE','4BLUSH']);
 assert.deepEqual(rows.entries.filter(row=>row.code===null).map(row=>row.inStoreRedemption),['teacher-id','original-barcode']);
 assert.deepEqual(parser.parseJCPenneyPromotions(html,now,{status:200,contentType:'text/html; charset=utf-8'}),rows);
});
test('recognition diagnostics cannot publish arbitrary page, link or header values',()=>{
 const html=`<title>${secret}</title><link rel="canonical" href="https://unknown.example/${secret}"><script>window.__PRELOADED_STATE__={token:"${secret}"};</script>`;
 const error=errorFor(html,{status:200,contentType:`application/x-${secret}; token=${secret}`});
 assert.match(error,/status=200 media=other chars=\d+ titles=1 titleMatch=false canonicals=1 canonicalMatch=false stateScripts=1/);
 assert(!error.includes(secret));assert(!error.includes('https:'));assert(!error.includes('unknown.example'));
});
test('media type, status and counts have bounded fixed representations',()=>{
 for(const [type,expected] of [['TEXT/HTML; token='+secret,'text/html'],[' application/json ; token='+secret,'application/json'],['application/xhtml+xml','application/xhtml+xml'],['text/plain','text/plain'],['x-'+secret,'other'],[null,'missing'],['','missing']]){
  const message=errorFor('<title>Other</title>',{status:200,contentType:type});assert(message.includes('media='+expected+' '));assert(!message.includes(secret));
 }
 assert.match(errorFor(''),/status=unknown media=missing/);
 for(const status of [0,NaN,600,secret])assert.match(errorFor('',{status,contentType:null}),/status=unknown/);
 const links='<link rel="canonical" href="https://www.jcpenney.com/m/jcpenney-coupons">';
 const message=errorFor(('<title>'+secret+'</title>').repeat(200)+links.repeat(200));
 assert.match(message,/titles=99 titleMatch=false canonicals=99/);assert(message.length<300);assert(!message.includes(secret));
});
test('duplicate canonical is still rejected despite matching title',()=>{
 const link='<link rel="canonical" href="https://www.jcpenney.com/m/jcpenney-coupons">';
 assert.match(errorFor('<title>JCPenney Coupons &amp; Promo Codes</title>'+link+link),/titleMatch=true canonicals=2 canonicalMatch=false/);
});
test('collector forwards metadata with exactly the original request behavior',async()=>{
 const calls=[];const provider=moduleLoader({'./retailer-core':{request:async(url,init)=>{calls.push({url,init});return new Response('<title>Other</title>',{status:202,headers:{'content-type':'application/json; token='+secret}});}}})('lib/jcpenney-promotions');
 await assert.rejects(provider.collectJCPenneyPromotions(),error=>{assert.match(error.message,/status=202 media=application\/json/);assert(!error.message.includes(secret));return true;});
 assert.deepEqual(calls,[{url:'https://www.jcpenney.com/m/jcpenney-coupons',init:{redirect:'manual'}}]);
});
test('request failures propagate unchanged without another fetch',async()=>{
 let calls=0;const error=new Error('Source returned HTTP 403');
 const provider=moduleLoader({'./retailer-core':{request:async()=>{calls++;throw error;}}})('lib/jcpenney-promotions');
 await assert.rejects(provider.collectJCPenneyPromotions(),e=>e===error);assert.equal(calls,1);
});
