import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccountApi} from '../lib/account-core.js';
import {readBoundedText} from '../lib/security.ts';
import {accountRequest,AccountRequestError,isAccountDisabled} from '../lib/account-request.ts';
import {harness,account,nodes} from './account-ui-harness.mjs';
const disabled={configured:false,signInAvailable:false,account:null,captcha:{required:false,provider:null,siteKey:null},message:'Account sign-in and saved preferences are not enabled yet. Browsing deals is available.'};
const base={ACCOUNTS_ENABLED:'true',SUPABASE_URL:'https://project.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',ABUSE_HMAC_KEY:'mock-only-secret-long-enough-for-tests'};
const cookie='__Host-pd-access=valid-access-token; __Host-pd-refresh=valid-refresh-token';
function fixture(env={},upstreamStatus=503){
  const calls={fetch:0,limit:0,claim:0,work:0};
  const api=createAccountApi({config:()=>env,readBoundedText,allowedStores:['walmart'],clientAddress:()=> '192.0.2.1',consumeLimit:async()=>{calls.limit++;return true;},claim:async()=>{calls.claim++;return true;},release:async()=>{},fetchImpl:async()=>{calls.fetch++;return Response.json({error:'unavailable'}, {status:upstreamStatus});}});
  const protectedRoute=api.protectedAction(async()=>{calls.work++;return {ok:true};});
  return {api,calls,protectedRoute};
}
function request(name,{method='GET',headers={},url='https://deals.example'}={}){return new Request(url+'/api/account/'+name,{method,headers:{Cookie:cookie,...(method==='GET'?{}:{Origin:'https://deals.example','Content-Type':'application/json'}),...headers},...(method==='GET'?{}:{body:'{}'})});}
for(const flag of [undefined,'false'])test('Disabled '+String(flag)+' session/readiness is a200 static state preserving cookies and skipping dependencies',async()=>{
  const f=fixture({ACCOUNTS_ENABLED:flag});
  for(const name of ['session','readiness']){const response=await f.api[name](request(name));assert.equal(response.status,200);assert.deepEqual(await response.json(),disabled);assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal(response.headers.get('pragma'),'no-cache');assert.equal(response.headers.get('vary'),'Cookie');assert.deepEqual(response.headers.getSetCookie(),[]);}
  assert.deepEqual(f.calls,{fetch:0,limit:0,claim:0,work:0});
});
test('Disabled status retains transport and bounded-cookie validation',async()=>{
  for(const options of [{headers:{'sec-fetch-site':'cross-site'}},{headers:{Cookie:cookie+'; __Host-pd-access=other'}},{headers:{Cookie:'x'.repeat(20001)}},{url:'http://deals.example'}]){
    const f=fixture({});const response=await f.api.session(request('session',options));assert.notEqual(response.status,200);assert.deepEqual(response.headers.getSetCookie(),[]);assert.equal(f.calls.fetch,0);
  }
});
test('Disabled state never executes OTP, verification, profiles or protected work',async()=>{
  for(const flag of [undefined,'false']){
    const f=fixture({ACCOUNTS_ENABLED:flag});
    for(const action of [f.api.requestCode,f.api.verifyCode,f.api.saveProfile,f.protectedRoute]){const response=await action(request('action',{method:'POST'}));assert.equal(response.status,503);assert.deepEqual(response.headers.getSetCookie(),[]);}
    assert.equal(f.calls.fetch,0);assert.equal(f.calls.work,0);
  }
});
test('Enabled incomplete configuration and mistyped enable flags remain503',async()=>{
  for(const config of [{ACCOUNTS_ENABLED:'true'},{...base,SUPABASE_URL:'http://project.supabase.co'},{...base,ABUSE_HMAC_KEY:'short'},{...base,SUPABASE_PUBLISHABLE_KEY:undefined},{...base,ACCOUNTS_ENABLED:'TRUE'},{...base,ACCOUNTS_ENABLED:''}]){
    const f=fixture(config);for(const name of ['session','readiness']){const response=await f.api[name](request(name));assert.equal(response.status,503);assert.deepEqual(response.headers.getSetCookie(),[]);}assert.equal(f.calls.fetch,0);
  }
});
test('Enabled upstream outage remains503 and preserves existing cookies',async()=>{
  const f=fixture(base),response=await f.api.session(request('session'));assert.equal(response.status,503);assert.deepEqual(response.headers.getSetCookie(),[]);assert.equal(f.calls.fetch,1);assert.notEqual((await response.json()).configured,false);
});
test('Disabled local logout still clears cookies, while cross-origin logout stays forbidden',async()=>{
  const f=fixture({}),response=await f.api.signOut(request('logout',{method:'POST'}));assert.equal(response.status,200);assert.equal(response.headers.getSetCookie().length,3);assert.equal((await response.json()).serverRevoked,false);
  const denied=await f.api.signOut(request('logout',{method:'POST',headers:{Origin:'https://other.example'}}));assert.equal(denied.status,403);assert.deepEqual(denied.headers.getSetCookie(),[]);
});
const client=(path,data)=>accountRequest(path,{signal:new AbortController().signal,fetcher:async()=>Response.json(data)});
test('Client accepts the disabled200 shape only for session/readiness',async()=>{
  for(const path of ['session','readiness'])assert.deepEqual(await client(path,disabled),disabled);
  for(const path of ['start','verify','profile','logout'])await assert.rejects(client(path,disabled),e=>e instanceof AccountRequestError&&e.code==='INVALID_RESPONSE');
});
test('Client rejects inconsistent disabled identities, capabilities and CAPTCHA metadata',async()=>{
  for(const fields of [{account:account()},{signInAvailable:true},{captcha:{required:true,provider:null,siteKey:null}},{captcha:{required:false,provider:'turnstile',siteKey:'some-key'}},{account:undefined},{signInAvailable:undefined}]){
    const value={...disabled,...fields};assert.equal(isAccountDisabled(value),false);for(const path of ['session','readiness'])await assert.rejects(client(path,value),e=>e instanceof AccountRequestError&&e.code==='INVALID_RESPONSE');
  }
});
const index=(h,name)=>h.requests.findIndex(r=>r.url==='/api/account/'+name);
for(const first of ['session','readiness'])test('Disabled200 '+first+' terminates the modal immediately and ignores a stale successful peer',async()=>{
  const h=harness();try{
    const stale=h.form().props.onSubmit;await h.reply(index(h,first),disabled);
    assert.match(h.words(),/Accounts are being connected/);assert.doesNotMatch(h.words(),/Checking account connection|Account connection unavailable/);assert.equal(h.findButton('Continue with email').props.disabled,true);assert.deepEqual(h.changes,[null]);
    const peer=first==='session'?'readiness':'session';await h.reply(index(h,peer),peer==='session'?{configured:true,account:account()}:{configured:true,signInAvailable:true,captcha:{required:false,provider:null,siteKey:null}});await h.tick(12000);
    stale({preventDefault(){}});h.submit();await h.settle();assert.equal(h.requests.filter(r=>r.options.method==='POST').length,0);assert.doesNotMatch(h.words(),/took too long|Verified/);assert.deepEqual(h.changes,[null]);assert.equal(h.clock.timers.size,0);
  }finally{h.unmount();}
});
test('Disabled readiness cancels a streaming session without clearing browser cookies',async()=>{
  const h=harness(account());try{const pending=await h.bodyPending(index(h,'session'));await h.reply(index(h,'readiness'),disabled);assert.equal(pending.cancelled,true);assert.deepEqual(h.changes,[null]);assert.doesNotMatch(h.words(),/Verified/);}finally{h.unmount();}
});
test('Checking availability after disabled status can restore an enabled session',async()=>{
  const h=harness();try{await h.reply(index(h,'session'),disabled);h.click('Check availability');await h.reply(2,{configured:true,signInAvailable:true,captcha:{required:false,provider:null,siteKey:null}});await h.reply(3,{configured:true,account:account()});assert.equal(h.findButton('Save preferences').props.disabled,false);assert.equal(h.changes.length,2);assert.doesNotMatch(h.words(),/Accounts are being connected/);}finally{h.unmount();}
});

for(const first of ['disabled','enabled'])test('Same-turn '+first+' completion leaves explicit disabled status authoritative',async()=>{
  const h=harness();try{
    const off=()=>h.requests[index(h,'readiness')].resolve(Response.json(disabled)),on=()=>h.requests[index(h,'session')].resolve(Response.json({configured:true,account:account()}));
    if(first==='disabled'){off();on();}else{on();off();}await h.settle();await h.settle();assert.match(h.words(),/Accounts are being connected/);assert.doesNotMatch(h.words(),/Verified/);assert.deepEqual(h.changes,[null]);assert.equal(h.clock.timers.size,0);
  }finally{h.unmount();}
});
test('Favorite stores deduplicate IDs before filtering and preserve retailer directory labels',async()=>{
  const h=harness(account(),{dependencies:{'../lib/stores':{retailerDirectory:[{id:'walmart',name:'Walmart',kind:'retailer'},{id:'sephora',name:'Sephora',kind:'retailer'}],nearbyBrands:[{id:'walmart',name:'Walmart Nearby',kind:'nearby'},{id:'sephora',name:'Sephora Nearby',kind:'nearby'},{id:'aldi',name:'ALDI',kind:'nearby'}]}}});
  try{
    await h.reply(index(h,'readiness'),{configured:true,signInAvailable:true,captcha:{required:false,provider:null,siteKey:null}});await h.reply(index(h,'session'),{configured:true,account:account()});
    const choices=()=>[...nodes(h.view)].filter(n=>n.type==='button'&&Object.hasOwn(n.props,'aria-pressed'));
    assert.deepEqual(choices().map(n=>n.key),['walmart','sephora','aldi']);assert.doesNotMatch(h.words(),/Walmart Nearby|Sephora Nearby/);
    h.change(p=>p.placeholder==='Find a store…','Walmart Nearby');assert.equal(choices().length,0);
  }finally{h.unmount();}
});
