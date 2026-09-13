import test from 'node:test';
import assert from 'node:assert/strict';
import {compile,reactHarness,fakeClock,find,textOf,harness as accountHarness} from './account-ui-harness.mjs';
function widget({loaded=true,initialProps={}}={}){
 const h=reactHarness(),clock=fakeClock(),tokens=[],renders=[],removed=[],scripts=[];
 const api={render(element,options){const id=String(renders.length);renders.push({element,options,id});return id;},remove:id=>removed.push(id)};
 const window=loaded?{turnstile:api}:{};
 const document={documentElement:{dataset:{theme:'dark'}},head:{appendChild(script){scripts.push(script);}},createElement(){return {remove(){this.removed=true;}};}};
 const react={...h.react,useRef(initial){const ref=h.react.useRef(initial);if(initial===null&&!ref.current)ref.current={tagName:'DIV'};return ref;}};
 const component=compile('app/account-captcha.tsx',{'react':react},{...clock.globals,window,document});
 const props={siteKey:'public-test-site-key',resetKey:0,onToken:token=>tokens.push(token),...initialProps};
 h.render(()=>component.default(props));
 return{h,clock,tokens,renders,removed,scripts,window,api,props,async settle(){await h.settle();await h.settle();},reset(){props.resetKey++;h.render();},unmount:()=>h.unmount()};
}
test('reset removes prior widget and ignores every stale provider callback',async()=>{
 const f=widget();await f.settle();const old=f.renders[0].options;old.callback('token-A');await f.settle();f.reset();await f.settle();const count=f.tokens.length;old.callback('late-token-A');old['expired-callback']();old['error-callback']('300030');await f.settle();assert.equal(f.tokens.length,count);assert.deepEqual(f.removed,['0']);f.renders[1].options.callback('token-B');await f.settle();assert.equal(f.tokens.at(-1),'token-B');f.unmount();
});
test('unmount removes widget and suppresses callbacks and state writes',async()=>{
 const f=widget();await f.settle();const callback=f.renders[0].options.callback,count=f.tokens.length;f.unmount();callback('late-token');await f.settle();assert.deepEqual(f.removed,['0']);assert.equal(f.tokens.length,count);assert.equal(f.h.writesAfterUnmount,0);assert.equal(f.clock.timers.size,0);
});
test('retry creates a fresh widget and cannot reuse the expired widget token',async()=>{
 const f=widget();await f.settle();const old=f.renders[0].options;old.callback('one-use-token');old['expired-callback']();await f.settle();assert.equal(f.tokens.at(-1),null);find(f.h.view,n=>n.type==='button'&&textOf(n)==='Retry verification').props.onClick();f.h.render();await f.settle();const count=f.tokens.length;old.callback('one-use-token');await f.settle();assert.equal(f.tokens.length,count);assert.equal(f.renders.length,2);f.unmount();
});
test('late script readiness after closing does not create a widget or update state',async()=>{
 const f=widget({loaded:false});const count=f.tokens.length;f.unmount();f.window.turnstile=f.api;f.scripts[0].onload();await f.settle();assert.equal(f.renders.length,0);assert.equal(f.tokens.length,count);assert.equal(f.h.writesAfterUnmount,0);assert.equal(f.clock.timers.size,0);
});
test('provider render failure is recoverable and clears the challenge watchdog',async()=>{
 const f=widget();f.api.render=()=>{throw new Error('render failed');};await f.settle();assert.match(textOf(f.h.view),/render failed/);assert.ok(find(f.h.view,n=>n.type==='button'&&textOf(n)==='Retry verification'));assert.equal(f.clock.timers.size,0);f.unmount();
});
test('configuration errors do not offer an ineffective widget retry',async()=>{
 const f=widget();await f.settle();f.renders[0].options['error-callback']('110200');await f.settle();assert.equal(f.tokens.at(-1),null);assert.match(textOf(f.h.view),/configuration needs attention/);assert.equal(find(f.h.view,n=>n.type==='button'),undefined);f.unmount();
});

for(const failure of ['expired','error','watchdog'])test(`same-render ${failure} then success cannot restore the invalidated token before manual retry`,async()=>{
 const f=widget();await f.settle();const stale=f.renders[0].options;
 if(failure==='expired')stale['expired-callback']();
 else if(failure==='error')stale['error-callback']('300030');
 else{const watchdog=[...f.clock.timers.values()].find(timer=>timer.at===300000);assert.ok(watchdog,'Missing widget watchdog');watchdog.callback();}
 // Both callbacks occur before React can commit the failure UI.
 stale.callback('late-success-token');await f.settle();assert.equal(f.tokens.at(-1),null);assert.doesNotMatch(textOf(f.h.view),/Verification complete\./);
 const retry=find(f.h.view,node=>node.type==='button'&&textOf(node)==='Retry verification');assert.ok(retry);retry.props.onClick();f.h.render();await f.settle();assert.equal(f.renders.length,2);
 stale.callback('still-stale-token');await f.settle();assert.equal(f.tokens.at(-1),null);
 f.renders[1].options.callback('fresh-manual-retry-token');await f.settle();assert.equal(f.tokens.at(-1),'fresh-manual-retry-token');f.unmount();
});

test('actual signup email typing preserves unsolved iframe and resets it once after a solved token',async()=>{
 const parent=accountHarness();
 const requestIndex=name=>parent.requests.findIndex(row=>row.url==='/api/account/'+name);
 await parent.reply(requestIndex('readiness'),{configured:true,signInAvailable:true,captcha:{required:true,provider:'turnstile',siteKey:'public-test-site-key'}});
 await parent.reply(requestIndex('session'),{configured:true,account:null});
 const childProps=()=>{const child=find(parent.view,node=>node.type==='AccountCaptcha');assert.ok(child);return child.props;};
 const child=widget({initialProps:childProps()});await child.settle();parent.render();
 const syncChild=async()=>{Object.assign(child.props,childProps());child.h.render();await child.settle();parent.render();};
 const initialReset=childProps().resetKey;
 for(const value of ['a','al','alex','alex@','alex@example.test']){parent.change(input=>input.type==='email',value);await syncChild();assert.equal(childProps().resetKey,initialReset);assert.equal(child.renders.length,1,'Unsolved challenge iframe was recreated while typing');assert.equal(child.removed.length,0);}
 child.renders[0].options.callback('solved-token');await child.settle();parent.render();
 parent.change(input=>input.type==='email','alexander@example.test');await syncChild();assert.equal(childProps().resetKey,initialReset+1);assert.deepEqual(child.removed,['0']);assert.equal(child.renders.length,2);
 parent.change(input=>input.type==='email','alexander2@example.test');await syncChild();assert.equal(child.renders.length,2,'Typing after token invalidation should not repeatedly reset iframe');child.unmount();parent.unmount();
});
