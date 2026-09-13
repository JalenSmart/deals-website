import test from 'node:test';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import vm from 'node:vm';
const site=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(site+'/package.json'),ts=require('typescript');
const source=(await readFile(site+'/app/use-cart-calculator.ts','utf8')).replaceAll('import.meta.url',JSON.stringify('https://example.test/app/use-cart-calculator.ts'));
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const epoch=Date.parse('2026-09-13T18:00:00.000Z');
const input=()=>({items:[{key:'a',title:'A',itemId:'123',quantity:1,unitPriceCents:100}],offers:[],shopper:{channel:'shipping',beforeCharges:{shippingCents:null,taxCents:null,feesCents:null}}});
const visibleResult=view=>view.dirty?null:view.result;

function harness(){
 const slots=[],effects=[],timers=new Map(),workers=[];let cursor=0,clock=epoch,timerId=0,uuid=0,broken=false;
 const react={
  useRef(value){const position=cursor++;if(!slots[position])slots[position]={current:value};return slots[position];},
  useState(value){const position=cursor++;if(!Object.hasOwn(slots,position))slots[position]=value;return [slots[position],next=>{slots[position]=typeof next==='function'?next(slots[position]):next;}];},
  useEffect(effect,deps){const position=cursor++,previous=slots[position];if(!previous||deps.some((value,i)=>value!==previous.deps[i]))effects.push(()=>{previous?.cleanup?.();slots[position]={deps:[...deps],cleanup:effect()};});},
 };
 class Clock extends Date {static now(){return clock;}}
 class Worker {
  constructor(){if(broken)throw Error('unsupported');this.terminated=false;workers.push(this);}
  postMessage(message){this.message=message;}
  terminate(){this.terminated=true;}
  reply(result,id=this.message.id){this.onmessage({data:{id,result}});}
 }
 const exports={};
 vm.runInNewContext(compiled,{exports,require:key=>key==='react'?react:key.includes('cart-calculator.worker?worker')?{default:Worker}:{},Date:Clock,Worker,URL,crypto:{randomUUID:()=>String(++uuid)},setTimeout:callback=>{timers.set(++timerId,callback);return timerId;},clearTimeout:id=>timers.delete(id),console});
 const render=(data,time=clock)=>{clock=time;cursor=0;const result=exports.useCartCalculator(data,time);while(effects.length)effects.shift()();return result;};
 return {render,workers,timers,setClock(value){clock=value;},breakWorker(){broken=true;},timeout(){for(const callback of [...timers.values()])callback();},unmount(){for(const slot of slots)slot?.cleanup?.();}};
}

test('Worker executes only on explicit calculate and returns current result',()=>{
 const h=harness(),data=input();let view=h.render(data);assert.equal(h.workers.length,0);assert.equal(view.result,null);
 view.calculate();view=h.render(data);assert.equal(h.workers.length,1);assert.equal(view.calculating,true);assert.equal(h.workers[0].message.input.now,new Date(epoch).toISOString());
 const result={marker:'current'};h.workers[0].reply(result);view=h.render(data);assert.equal(view.result,result);assert.equal(view.dirty,false);assert.equal(view.calculating,false);assert.equal(h.workers[0].terminated,true);assert.equal(h.timers.size,0);
});
test('Editing terminates pending worker and ignores queued old result even after reverting input',()=>{
 const h=harness(),a=input();h.render(a).calculate();const old=h.workers[0];
 const b=structuredClone(a);b.items[0].quantity=2;h.render(b);assert.equal(old.terminated,true);assert.equal(h.timers.size,0);
 old.reply({marker:'stale'});assert.equal(h.render(b).result,null);
 h.render(a);old.reply({marker:'stale-reverted'});assert.equal(h.render(a).result,null);
});
test('Two calculations with identical inputs still reject the first job result',()=>{
 const h=harness(),data=input();h.render(data).calculate();const first=h.workers[0];h.render(data).calculate();const second=h.workers[1];
 assert.equal(first.terminated,true);first.reply({marker:'stale'});assert.equal(h.render(data).result,null);assert.equal(h.render(data).calculating,true);
 second.reply({marker:'fresh'},'wrong-id');assert.equal(h.render(data).result,null);second.reply({marker:'fresh'});assert.equal(h.render(data).result.marker,'fresh');
});
test('Timeout terminates and queued messages cannot republish a timed-out calculation',()=>{
 const h=harness(),data=input();h.render(data).calculate();const worker=h.workers[0];h.timeout();let view=h.render(data);
 assert.equal(worker.terminated,true);assert.equal(view.calculating,false);assert.match(view.error,/too long/);worker.reply({marker:'late'});view=h.render(data);assert.equal(view.result,null);assert.match(view.error,/too long/);
});
test('Unmount terminates outstanding work and clears timers',()=>{
 const h=harness(),data=input();h.render(data).calculate();h.unmount();assert.equal(h.workers[0].terminated,true);assert.equal(h.timers.size,0);assert.doesNotThrow(()=>h.workers[0].reply({marker:'unmounted'}));
});
test('Known offer expiry hides completed results at the exact boundary',()=>{
 const h=harness(),data=input();data.offers=[{id:'o',expiresAt:new Date(epoch+1000).toISOString()}];h.render(data).calculate();h.workers[0].reply({marker:'result'});
 assert.equal(h.render(data,epoch+999).dirty,false);const expired=h.render(data,epoch+1000);assert.equal(expired.dirty,true);assert.equal(visibleResult(expired),null);
});
test('A result that arrives after its offer expiry cannot be displayed',()=>{
 const h=harness(),data=input();data.offers=[{id:'o',expiresAt:new Date(epoch+1000).toISOString()}];h.render(data).calculate();h.setClock(epoch+1500);h.workers[0].reply({marker:'expired-in-flight'});
 const view=h.render(data,epoch+1500);assert.equal(view.dirty,true);assert.equal(visibleResult(view),null);assert.equal(view.calculating,false);
});
test('No-expiry calculations invalidate after one minute and changed fulfillment hides old totals',()=>{
 const h=harness(),data=input();h.render(data).calculate();h.workers[0].reply({marker:'result'});
 assert.equal(h.render(data,epoch+59999).dirty,false);assert.equal(visibleResult(h.render(data,epoch+60000)),null);
 const changed=structuredClone(data);changed.shopper.channel='pickup';assert.equal(visibleResult(h.render(changed)),null);
});
test('Worker startup and execution errors leave actionable status without synchronous fallback',()=>{
 const h=harness(),data=input();h.breakWorker();h.render(data).calculate();let view=h.render(data);assert.equal(view.calculating,false);assert.match(view.error,/could not start/);assert.equal(view.result,null);
 const running=harness();running.render(data).calculate();running.workers[0].onerror();view=running.render(data);assert.equal(view.calculating,false);assert.match(view.error,/could not start/);assert.equal(running.workers[0].terminated,true);
});
