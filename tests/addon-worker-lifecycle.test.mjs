import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
const site=process.env.ADDON_TEST_SITE??fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(site+'/package.json'),ts=require('typescript');
const source=await readFile(site+'/app/use-addon-calculator.ts','utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const epoch=Date.parse('2026-09-13T18:00:00.000Z');
const input=()=>({baseline:{items:[{key:'a',title:'A',itemId:'123',quantity:1,unitPriceCents:100}],offers:[],shopper:{channel:'shipping',beforeCharges:{shippingCents:null,taxCents:null,feesCents:null}}},addon:{key:'extra',title:'Extra',itemId:'456',quantity:1,unitPriceCents:50},basis:'draft-A',validUntil:null});
function harness(){
 const slots=[],effects=[],timers=new Map(),workers=[];let cursor=0,clock=epoch,timerId=0,uuid=0,broken=false;
 const react={
  useRef(value){const position=cursor++;if(!slots[position])slots[position]={current:value};return slots[position];},
  useState(value){const position=cursor++;if(!Object.hasOwn(slots,position))slots[position]=typeof value==='function'?value():value;return [slots[position],next=>{slots[position]=typeof next==='function'?next(slots[position]):next;}];},
  useEffect(effect,deps){const position=cursor++,previous=slots[position];if(!previous||deps.some((value,i)=>value!==previous.deps[i]))effects.push(()=>{previous?.cleanup?.();slots[position]={deps:[...deps],cleanup:effect()};});},
 };
 class Clock extends Date{static now(){return clock;}}
 class Worker{
  constructor(){if(broken)throw Error('unsupported');this.terminated=false;workers.push(this);}
  postMessage(message){this.message=message;}
  terminate(){this.terminated=true;}
  reply(result,id=this.message.id){this.onmessage({data:{id,result}});}
  error(message='failed'){this.onmessage({data:{id:this.message.id,error:message}});}
 }
 const exports={};
 vm.runInNewContext(compiled,{exports,require:key=>key==='react'?react:key.includes('addon-calculator.worker?worker')?{default:Worker}:{},Date:Clock,Worker,crypto:{randomUUID:()=>String(++uuid)},setTimeout:(callback,ms)=>{timers.set(++timerId,{callback,ms});return timerId;},clearTimeout:id=>timers.delete(id),console});
 const render=(data,time=clock)=>{cursor=0;const value=exports.useAddonCalculator(data,time);while(effects.length)effects.shift()();return value;};
 return {render,workers,timers,setClock(value){clock=value;},breakWorker(){broken=true;},timeout(){for(const {callback} of [...timers.values()])callback();},unmount(){for(const slot of slots)slot?.cleanup?.();}};
}
test('calculation is explicit and worker receives an immutable current snapshot with server-independent time',()=>{
 const h=harness(),data=input(),serialized=JSON.stringify(data);let view=h.render(data);assert.equal(h.workers.length,0);assert.equal(view.result,null);assert.equal(view.isCurrent(),false);
 view.calculate();view=h.render(data);const worker=h.workers[0];assert.equal(view.calculating,true);assert.equal(worker.message.baseline.now,new Date(epoch).toISOString());assert.equal(JSON.stringify(data),serialized);
 const result={marker:'current'};worker.reply(result);view=h.render(data);assert.equal(view.result,result);assert.equal(view.isCurrent(),true);assert.equal(view.calculating,false);assert.equal(h.timers.size,0);assert.equal(worker.terminated,true);
});
test('editing and reverting a pending draft rejects the old response permanently',()=>{
 const h=harness(),a=input();h.render(a).calculate();const old=h.workers[0],b=structuredClone(a);b.addon.quantity=2;b.basis='draft-B';h.render(b);assert.equal(old.terminated,true);
 h.render(a);old.reply({marker:'old'});const view=h.render(a);assert.equal(view.result,null);assert.equal(view.isCurrent(),false);assert.equal(h.timers.size,0);
});
test('an invalid null draft terminates pending work and restored draft does not accept its queued result',()=>{
 const h=harness(),data=input();h.render(data).calculate();const old=h.workers[0];h.render(null);old.reply({marker:'invalid'});assert.equal(h.render(null).result,null);
 h.render(data);old.reply({marker:'restored'});assert.equal(h.render(data).result,null);assert.equal(h.render(data).isCurrent(),false);
});
test('completed A is permanently cleared by editing B, even after reverting exactly to A',()=>{
 const h=harness(),a=input();h.render(a).calculate();h.workers[0].reply({marker:'completed-A'});assert.equal(h.render(a).isCurrent(),true);
 const b=structuredClone(a);b.addon.unitPriceCents=99;b.basis='draft-B';h.render(b);assert.equal(h.render(b).result,null);
 const restored=h.render(a);assert.equal(restored.result,null);assert.equal(restored.isCurrent(),false);
});
test('completed A does not revive after an invalid draft is repaired back to A',()=>{
 const h=harness(),a=input();h.render(a).calculate();h.workers[0].reply({marker:'completed-A'});assert.equal(h.render(a).isCurrent(),true);
 h.render(null);assert.equal(h.render(null).result,null);const repaired=h.render(a);assert.equal(repaired.result,null);assert.equal(repaired.isCurrent(),false);
});
test('starting a same-input recalculation immediately removes the preceding preview and Add authorization',()=>{
 const h=harness(),data=input();h.render(data).calculate();h.workers[0].reply({marker:'old'});assert.equal(h.render(data).isCurrent(),true);
 h.render(data).calculate();const pending=h.render(data);assert.equal(pending.calculating,true);assert.equal(pending.result,null);assert.equal(pending.isCurrent(),false);
 h.workers[1].reply({marker:'new'});assert.equal(h.render(data).result.marker,'new');assert.equal(h.render(data).isCurrent(),true);
});
for(const [name,finish] of [['error',h=>h.workers[1].error('Check these inputs')],['timeout',h=>h.timeout()]])test(`a failed same-input recalculation (${name}) cannot leave the old preview or Add enabled`,()=>{
 const h=harness(),data=input();h.render(data).calculate();h.workers[0].reply({marker:'old'});assert.equal(h.render(data).isCurrent(),true);
 h.render(data).calculate();finish(h);const view=h.render(data);assert.ok(view.error);assert.equal(view.calculating,false);assert.equal(view.result,null);assert.equal(view.isCurrent(),false);
});
test('raw draft basis changes invalidate a result even when normalized add-on is unchanged',()=>{
 const h=harness(),a=input();h.render(a).calculate();h.workers[0].reply({marker:'a'});const current=h.render(a);assert.equal(current.isCurrent(),true);
 const b={...a,basis:'different raw draft'};const next=h.render(b);assert.equal(next.result,null);assert.equal(next.isCurrent(),false);assert.equal(current.isCurrent(),false);
});
test('changed basket, fulfillment, coupon identity and source deadline all invalidate a completed preview',()=>{
 for(const change of [d=>d.baseline.items[0].quantity=2,d=>d.baseline.shopper.channel='pickup',d=>d.baseline.offers=[{id:'new',expiresAt:null}],d=>d.validUntil=epoch+30000]){
  const h=harness(),data=input();h.render(data).calculate();h.workers[0].reply({marker:'a'});const old=h.render(data),next=structuredClone(data);change(next);assert.equal(h.render(next).result,null);assert.equal(old.isCurrent(),false);
 }
});
test('identical-input second calculation rejects first response, wrong ID and first-worker error',()=>{
 const h=harness(),data=input();h.render(data).calculate();const first=h.workers[0];h.render(data).calculate();const second=h.workers[1];
 first.reply({marker:'old'});first.onerror();second.reply({marker:'wrong'},'wrong');assert.equal(h.render(data).result,null);assert.equal(h.render(data).calculating,true);
 second.reply({marker:'new'});assert.equal(h.render(data).result.marker,'new');assert.equal(h.render(data).isCurrent(),true);
});
test('known source deadline refuses calculation at exact boundary without starting a worker',()=>{
 const h=harness(),data=input();data.validUntil=epoch;h.render(data).calculate();const view=h.render(data);assert.equal(h.workers.length,0);assert.equal(view.isCurrent(),false);assert.match(view.error,/another check/);
});
for(const [name,configure] of [['offer expiry',d=>d.baseline.offers=[{id:'o',expiresAt:new Date(epoch+1000).toISOString()}]],['source deadline',d=>d.validUntil=epoch+1000]])test(`${name} hides result and blocks Add at exact boundary`,()=>{
 const h=harness(),data=input();configure(data);h.render(data).calculate();h.workers[0].reply({marker:'valid'});h.setClock(epoch+999);let view=h.render(data);assert.equal(view.isCurrent(),true);assert.notEqual(view.result,null);
 h.setClock(epoch+1000);assert.equal(view.isCurrent(),false,'captured Add guard must check wall clock without another render');view=h.render(data);assert.equal(view.result,null);assert.equal(view.isCurrent(),false);
});
test('a worker response after known expiry never authorizes Add or a fresh-clock render',()=>{
 const h=harness(),data=input();data.validUntil=epoch+1000;h.render(data).calculate();h.setClock(epoch+1500);h.workers[0].reply({marker:'late'});const view=h.render(data);assert.equal(view.result,null);assert.equal(view.isCurrent(),false);assert.equal(view.calculating,false);
});
test('no-expiry preview is usable only until its sixty-second ceiling',()=>{
 const h=harness(),data=input();h.render(data).calculate();h.workers[0].reply({marker:'a'});h.setClock(epoch+59999);assert.equal(h.render(data).isCurrent(),true);h.setClock(epoch+60000);assert.equal(h.render(data).result,null);assert.equal(h.render(data).isCurrent(),false);
});
test('timeout terminates work, clears timer and prevents late publication',()=>{
 const h=harness(),data=input();h.render(data).calculate();const worker=h.workers[0];assert.equal([...h.timers.values()][0].ms,15000);h.timeout();worker.reply({marker:'late'});const view=h.render(data);assert.equal(worker.terminated,true);assert.equal(view.result,null);assert.equal(view.calculating,false);assert.equal(view.isCurrent(),false);assert.match(view.error,/too long/);assert.equal(h.timers.size,0);
});
test('unmount terminates pending worker and prevents queued publication',()=>{
 const h=harness(),data=input();h.render(data).calculate();const worker=h.workers[0];h.unmount();assert.equal(worker.terminated,true);assert.equal(h.timers.size,0);worker.reply({marker:'unmounted'});assert.equal(h.render(data).result,null);
});
test('startup, worker event and calculation errors stop safely with actionable messages',()=>{
 const broken=harness(),data=input();broken.breakWorker();broken.render(data).calculate();assert.match(broken.render(data).error,/could not start/);assert.equal(broken.render(data).calculating,false);
 for(const action of [w=>w.onerror(),w=>w.error('Bad quantity')]){const h=harness();h.render(data).calculate();const worker=h.workers[0];action(worker);const view=h.render(data);assert.equal(view.result,null);assert.equal(view.isCurrent(),false);assert.equal(view.calculating,false);assert.ok(view.error);assert.equal(worker.terminated,true);assert.equal(h.timers.size,0);}
});
test('actual worker dispatcher returns the model result and catches invalid input without a fake result',async()=>{
 const workerSource=await readFile(site+'/app/addon-calculator.worker.ts','utf8');
 const workerCompiled=ts.transpileModule(workerSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const messages=[],calls=[];const self={postMessage:data=>messages.push(data)};
 vm.runInNewContext(workerCompiled,{exports:{},self,Error,require:key=>({compareAddonEstimate:(baseline,addon)=>{calls.push({baseline,addon});if(!addon)throw Error('One added cart item is required.');return {marker:'model-result'};}})});
 const data=input();self.onmessage({data:{id:'good',baseline:{...data.baseline,now:new Date(epoch).toISOString()},addon:data.addon}});assert.equal(messages[0].id,'good');assert.equal(messages[0].result.marker,'model-result');assert.equal(calls[0].addon,data.addon);
 self.onmessage({data:{id:'bad',baseline:data.baseline,addon:null}});assert.equal(messages[1].id,'bad');assert.match(messages[1].error,/required/);assert.equal(messages[1].result,undefined);
});
