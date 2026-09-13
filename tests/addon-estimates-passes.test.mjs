import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';

// Defaults work when this test and the model are copied into the Site checkout.
const modelPath=process.env.ADDON_ESTIMATES_MODULE||resolve(process.cwd(),'lib/addon-estimates.ts');
const enginePath=process.env.ADDON_ENGINE_MODULE||resolve(dirname(modelPath),'cart-engine.ts');
const identityPath=process.env.ADDON_IDENTITY_MODULE||resolve(dirname(modelPath),'cart-identity.ts');
const require=createRequire(resolve(process.cwd(),'package.json'));
const ts=require('typescript');
const engine=await import(pathToFileURL(enginePath).href),identity=await import(pathToFileURL(identityPath).href);
const conditions=await import(pathToFileURL(resolve(dirname(modelPath),'cart-price-conditions.ts')).href);
const source=readFileSync(modelPath,'utf8');
test('comparison performs exactly two actual evaluations without changing evidence or original basket',()=>{
 const calls=[],exports={};
 const output=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 vm.runInNewContext(output,{exports,Date,Set,Number,TypeError,Error,require(name){
  if(name==='./cart-engine')return {...engine,evaluateCart(input){calls.push(input);return engine.evaluateCart(input);}};
  if(name==='./cart-identity')return identity;
  if(name==='./cart-price-conditions')return conditions;
  throw new Error('Unexpected dependency '+name);
 }});
 const item=Object.freeze({key:'a',title:'Synthetic original',itemId:'123',unitPriceCents:1000,quantity:1,priceVerified:false});
 const addon=Object.freeze({key:'b',title:'Synthetic addition',itemId:'456',unitPriceCents:100,quantity:1,priceVerified:false});
 const offer=Object.freeze({id:'x',title:'Synthetic offer',kind:'amount',mechanism:'seller_code',scope:Object.freeze({kind:'cart'}),amountCents:200,channel:'any',expiresAt:null,verified:false});
 const input=Object.freeze({items:Object.freeze([item]),offers:Object.freeze([offer]),now:'2026-09-13T12:00:00Z',shopper:Object.freeze({channel:'shipping',beforeCharges:Object.freeze({shippingCents:null,taxCents:null,feesCents:null,verified:false})})});
 const result=exports.compareAddonEstimate(input,addon);
 assert.equal(calls.length,2);assert.equal(calls[0],input);assert.equal(calls[1].shopper,input.shopper);assert.equal(calls[1].offers,input.offers);
 assert.notEqual(calls[1].items,input.items);assert.equal(calls[1].items[0],item);assert.equal(calls[1].items[1],addon);
 assert.equal(offer.verified,false);assert.equal(addon.priceVerified,false);assert.equal(result.before.discountCents,200);assert.equal(result.status,'conditional');
});
