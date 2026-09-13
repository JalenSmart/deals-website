import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const site=process.env.PRICE_DEALS_SITE??process.cwd(),require=createRequire(site+'/package.json'),ts=require('typescript');
const domain=await import(pathToFileURL(site+'/lib/product-domain.ts'));
const sql=await import(pathToFileURL(site+'/lib/product-sql.ts'));
function harness({failBatch=false}={}){
 const batches=[],cleanups=[];
 const db={
  prepare(sql){return {bind(...params){return {sql,params,async run(){cleanups.push({sql,params});}};}};},
  async batch(statements){batches.push(statements);if(failBatch)throw new Error('Synthetic database failure');return statements.map(()=>({success:true}));}
 };
 const code=ts.transpileModule(readFileSync(site+'/lib/product-repository.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const module={exports:{}};
 const load=id=>id==='cloudflare:workers'?{env:{DB:db}}:id==='./product-domain'?domain:id==='./product-sql'?sql:(()=>{throw new Error('Unexpected import '+id);})();
 new Function('require','exports','module',code)(load,module.exports,module);
 return {api:module.exports,batches,cleanups};
}
async function observation(i=1,note='Synthetic note'){
 const now=Date.now(),stamp=new Date(now-1000).toISOString();
 return domain.createProductObservation({state:'observed',product:{id:'walmart-'+i,source:'walmart',retailer:'Walmart',retailerId:'walmart',url:'https://www.walmart.com/ip/'+i,productIdentity:{itemId:String(i)},currency:'USD',condition:'new',title:'Synthetic coffee maker',category:'home',price:10,originalPrice:null,discount:null,image:'',availability:'in-stock',firstSeen:stamp,lastChecked:stamp,availableAt:null,endsAt:null,coupon:null,note,reference:''}},{now});
}
test('valid large observations split by encoded bytes and remain one atomic source batch',async()=>{
 const input=await Promise.all(Array.from({length:200},(_,i)=>observation(i+1,'x'.repeat(8000))));
 const f=harness();await f.api.writeProductObservations(input);
 assert.equal(f.batches.length,1);
 const writes=f.batches[0].filter(s=>s.sql.includes('INSERT INTO price_products'));
 assert(writes.length>1);assert.equal(writes.reduce((n,s)=>n+JSON.parse(s.params[0]).length,0),200);
 for(const s of writes){assert(new TextEncoder().encode(s.params[0]).byteLength<=1_000_000);assert(JSON.parse(s.params[0]).length<=200);}
});
test('multi-byte product notes obey the UTF-8 cap rather than JavaScript character length',async()=>{
 const input=await Promise.all(Array.from({length:200},(_,i)=>observation(i+1,'€'.repeat(8000))));
 const f=harness();await f.api.writeProductObservations(input);assert.equal(f.batches.length,1);
 const statements=f.batches[0];assert(statements.length>2);assert.equal(statements.reduce((n,s)=>n+JSON.parse(s.params[0]).length,0),200);
 for(const s of statements)assert(new TextEncoder().encode(s.params[0]).byteLength<=1_000_000);
});
test('small page stays atomic and successful cleanup follows the write',async()=>{const f=harness();await f.api.writeProductObservations([await observation(1),await observation(2)]);assert.equal(f.batches.length,1);assert.equal(JSON.parse(f.batches[0][0].params[0]).length,2);assert(f.cleanups.length<=1);});
test('validation failure produces no database writes; transaction failure propagates without cleanup',async()=>{
 const f=harness(),o=await observation(1);await assert.rejects(f.api.writeProductObservations([o,{...o,listingKey:'tampered'}]));assert.equal(f.batches.length,0);
 const g=harness({failBatch:true});await assert.rejects(g.api.writeProductObservations([o]),/Synthetic database failure/);assert.equal(g.cleanups.length,0);
});
