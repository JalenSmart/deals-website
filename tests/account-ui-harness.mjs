import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
export const site=process.env.ACCOUNT_TEST_SITE||fileURLToPath(new URL('../',import.meta.url));
const shared=await import(pathToFileURL(path.join(site,'tests/v25-ux-harness.mjs')).href);
const {reactHarness,fakeClock,deferred,find,textOf,nodes,browser}=shared;
export const compile=(relative,dependencies={},globals={})=>shared.compile(path.relative(shared.site,path.resolve(site,relative)),dependencies,globals);
export {reactHarness,fakeClock,deferred,find,textOf,nodes,browser};
export const account=(id='A',phone=null)=>({id:'00000000-0000-4000-8000-'+id.toLowerCase().charCodeAt(0).toString(16).padStart(12,'0'),email:id.toLowerCase()+'@example.test',emailVerified:true,needsProfile:false,profile:{username:'buyer_'+id.toLowerCase(),favoriteStores:['amazon'],phone,phoneVerified:false}});
export function harness(initial=null,{source='app/account-setup.tsx',dependencies={}}={}){
 const react=reactHarness(),clock=fakeClock(),requests=[],changes=[];
 const props={current:initial,onAccount:a=>changes.push(a),onClose(){},onAlerts(){}};
 class ClockDate extends Date{static now(){return 1789309771663+clock.now;}}
 const globals={...clock.globals,AbortSignal,Date:ClockDate,DOMException,Headers,Response,TextDecoder,TextEncoder,ReadableStream,fetch:(url,options={})=>{const req={url,options,...deferred()};requests.push(req);return req.promise;}};
 const requestModule=compile('lib/account-request.ts',{},globals);
 const module=compile(source,{'react':react.react,'lucide-react':new Proxy({},{get:(_target,key)=>key}),'./modal':{default:'Modal'},'./account-captcha':{default:'AccountCaptcha'},'../lib/account-request':requestModule,'../lib/stores':{retailerDirectory:[{id:'amazon',name:'Amazon',kind:'retailer'},{id:'walmart',name:'Walmart',kind:'retailer'}],nearbyBrands:[]},...dependencies},globals);
 const render=()=>react.render(()=>module.default(props));render();
 const findButton=label=>{const button=find(react.view,n=>n.type==='button'&&(n.props['aria-label']===label||textOf(n).trim()===label));assert.ok(button,'Missing button '+label);return button;};
 const form=()=>{const form=find(react.view,n=>n.type==='form');assert.ok(form,'Missing form');return form;};
 const input=predicate=>{const node=find(react.view,n=>n.type==='input'&&predicate(n.props));assert.ok(node,'Missing input');return node;};
 return {react,clock,requests,changes,props,render,get view(){return react.view;},words:()=>textOf(react.view),findButton,input,form,
 submit(){const pending=form().props.onSubmit({preventDefault(){}});render();return pending;},
 click(label){const pending=findButton(label).props.onClick();render();return pending;},
 change(predicate,value){input(predicate).props.onChange({target:{value}});return render();},
 async reply(index,body,status=200,headers={}){assert.ok(requests[index],'Missing request '+index);requests[index].resolve(Response.json(body,{status,headers}));await react.settle();await react.settle();},
 async bodyPending(index){let controller,cancelled=false;const stream=new ReadableStream({start(c){controller=c;},cancel(){cancelled=true;}});requests[index].resolve(new Response(stream,{status:200,headers:{'Content-Type':'application/json'}}));await react.settle();return{resolve(value){if(cancelled)return;controller.enqueue(new TextEncoder().encode(JSON.stringify(value)));controller.close();},get cancelled(){return cancelled;}};},
 tick:ms=>clock.advance(ms,()=>react.settle()),settle:()=>react.settle(),unmount:()=>react.unmount(),
 setCurrent(value){props.current=value;return render();},
 };
}
