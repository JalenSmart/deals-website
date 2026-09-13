import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

// Portable: copy to Site/tests or set ACCOUNT_TEST_SITE to the Site root.
const site=process.env.ACCOUNT_TEST_SITE||fileURLToPath(new URL('../',import.meta.url));
const {accountRequest,AccountRequestError,accountRetryAt,isAccount,isAccountReadiness}=await import(pathToFileURL(site+'/lib/account-request.ts'));
const session={configured:true,account:null};
const account={id:'e287582c-e5b9-4e23-91f2-85fbd8838587',email:'buyer@example.test',emailVerified:true,needsProfile:true,profile:null};
const ready={configured:true,signInAvailable:true,captcha:{required:false,provider:null,siteKey:null}};
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const run=(path,response,extra={})=>accountRequest(path,{signal:new AbortController().signal,timeoutMs:1000,fetcher:async()=>response,...extra});
const isError=(code,status)=>error=>error instanceof AccountRequestError&&error.code===code&&(status===undefined||error.status===status);
const isAbort=error=>error instanceof DOMException&&error.name==='AbortError';
const jsonResponse=(body,status=200,headers={})=>Response.json(body,{status,headers});
const rawResponse=(body,status=200,headers={})=>new Response(body,{status,headers:{'content-type':'application/json',...headers}});

test('Every supported success shape is usable, including account profiles and CAPTCHA readiness',async()=>{
  const values={readiness:ready,session,start:{requested:true,resendAfter:60,message:'Code requested.'},verify:{account},profile:{account:{...account,needsProfile:false,profile:{username:'buyer_1',favoriteStores:['walmart'],phone:null,phoneVerified:false}}},logout:{signedOut:true,account:null,serverRevoked:true}};
  for(const [path,value] of Object.entries(values))assert.deepEqual(await run(path,jsonResponse(value)),value);
  assert.equal(isAccountReadiness({...ready,captcha:{required:true,provider:'turnstile',siteKey:'1x00000000000000000000AA'}}),true);
  assert.equal(isAccountReadiness({...ready,signInAvailable:false,captcha:{required:true,provider:null,siteKey:null}}),true);
});

test('Requests stay same-origin, uncached and serialize only an explicit request body',async()=>{
  const calls=[];
  await accountRequest('start',{signal:new AbortController().signal,body:{email:'buyer@example.test'},fetcher:async(url,options)=>{calls.push({url,options});return jsonResponse({requested:true,resendAfter:60});}});
  const {url,options}=calls[0];
  assert.equal(url,'/api/account/start');assert.equal(options.cache,'no-store');assert.equal(options.credentials,'same-origin');
  assert.equal(options.method,'POST');assert.equal(options.headers['Content-Type'],'application/json');assert.deepEqual(JSON.parse(options.body),{email:'buyer@example.test'});
});

test('Already-aborted callers issue no fetch',async()=>{
  const controller=new AbortController();controller.abort();let calls=0;
  await assert.rejects(accountRequest('session',{signal:controller.signal,fetcher:async()=>{calls++;return jsonResponse(session);}}),isAbort);
  assert.equal(calls,0);
});

test('A fetch that ignores AbortSignal still has a bounded timeout',{timeout:3000},async()=>{
  let signal;
  await assert.rejects(accountRequest('session',{signal:new AbortController().signal,timeoutMs:20,fetcher:(_url,options)=>{signal=options.signal;return new Promise(()=>{});}}),isError('REQUEST_TIMEOUT'));
  assert.equal(signal.aborted,true);
});

test('Timeout includes a body that never supplies its next chunk',{timeout:3000},async()=>{
  const cancelled=deferred();
  const body=new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('{'));},cancel(){cancelled.resolve();}});
  await assert.rejects(run('session',rawResponse(body),{timeoutMs:20}),isError('REQUEST_TIMEOUT'));
  await cancelled.promise;
});

test('A body cancel operation that hangs does not hold up the timeout',{timeout:3000},async()=>{
  let didCancel=false;
  const body=new ReadableStream({cancel(){didCancel=true;return new Promise(()=>{});}});
  await assert.rejects(run('session',rawResponse(body),{timeoutMs:20}),isError('REQUEST_TIMEOUT'));
  assert.equal(didCancel,true);
});

test('Caller abort cancels a pending fetch independently of its timeout',{timeout:3000},async()=>{
  const controller=new AbortController(),started=deferred();let transport;
  const pending=accountRequest('session',{signal:controller.signal,timeoutMs:1000,fetcher:(_url,options)=>{transport=options.signal;started.resolve();return new Promise(()=>{});}});
  await started.promise;controller.abort();await assert.rejects(pending,isAbort);assert.equal(transport.aborted,true);
});

test('Caller abort cancels a pending body and rejects rather than returning partial JSON',{timeout:3000},async()=>{
  const controller=new AbortController(),reading=deferred(),cancelled=deferred();
  const body=new ReadableStream({pull(){reading.resolve();return new Promise(()=>{});},cancel(){cancelled.resolve();}});
  const pending=run('session',rawResponse(body),{signal:controller.signal});
  await reading.promise;controller.abort();await assert.rejects(pending,isAbort);await cancelled.promise;
});

test('An abort fired synchronously inside fetch cannot race into a successful result',async()=>{
  const controller=new AbortController();
  await assert.rejects(accountRequest('session',{signal:controller.signal,fetcher:async()=>{controller.abort();return jsonResponse(session);}}),isAbort);
});

test('A late response after timeout is cancelled and cannot revive the request',{timeout:3000},async()=>{
  const late=deferred(),cancelled=deferred();
  const pending=accountRequest('session',{signal:new AbortController().signal,timeoutMs:20,fetcher:()=>late.promise});
  await assert.rejects(pending,isError('REQUEST_TIMEOUT'));
  late.resolve(rawResponse(new ReadableStream({cancel(){cancelled.resolve();}})));
  await cancelled.promise;
});

test('Successful requests release the abort listener and their timer',{timeout:3000},async()=>{
  const controller=new AbortController(),add=controller.signal.addEventListener.bind(controller.signal),remove=controller.signal.removeEventListener.bind(controller.signal);
  let adds=0,removes=0;
  controller.signal.addEventListener=(...args)=>{adds++;return add(...args);};controller.signal.removeEventListener=(...args)=>{removes++;return remove(...args);};
  assert.deepEqual(await run('session',jsonResponse(session),{signal:controller.signal,timeoutMs:20}),session);
  assert.equal(adds,1);assert.equal(removes,1);await delay(30);controller.abort();
});

test('Network rejection has a stable non-HTML error',async()=>{
  await assert.rejects(accountRequest('session',{signal:new AbortController().signal,fetcher:async()=>{throw Error('<script>transport detail</script>');}}),error=>isError('ACCOUNT_UNAVAILABLE',0)(error)&&!error.message.includes('script'));
});

test('Body size is bounded in bytes across chunks and cancels the remainder',async()=>{
  const cancelled=deferred();let sent=0;
  const body=new ReadableStream({pull(controller){sent++;controller.enqueue(new Uint8Array(65537).fill(32));},cancel(){cancelled.resolve();}});
  await assert.rejects(run('session',rawResponse(body)),isError('INVALID_RESPONSE',200));await cancelled.promise;
  assert.ok(sent<=4,'Bounded reader must stop requesting chunks near its limit');
});

test('Split UTF-8 codepoints remain valid JSON without mojibake',async()=>{
  const value={...session,message:'Café'},bytes=new TextEncoder().encode(JSON.stringify(value)),split=bytes.indexOf(0xc3)+1;
  const body=new ReadableStream({start(controller){controller.enqueue(bytes.slice(0,split));controller.enqueue(bytes.slice(split));controller.close();}});
  assert.deepEqual(await run('session',rawResponse(body)),value);
});

test('Wrong JSON schema and JSON primitives are invalid responses',async()=>{
  for(const value of [null,[],true,'hello',{configured:true,account:{}},{configured:true,account:{...account,emailVerified:false}}])await assert.rejects(run('session',jsonResponse(value)),isError('INVALID_RESPONSE',200));
});

test('Account and readiness validators reject inconsistent core identities',()=>{
  for(const value of [{...account,id:'not-a-uuid'},{...account,needsProfile:false},{...account,email:'missing-at'},{...account,profile:{username:'AB',favoriteStores:[],phone:null,phoneVerified:false}}])assert.equal(isAccount(value),false);
  for(const value of [{...ready,signInAvailable:false},{...ready,captcha:{required:true,provider:'turnstile',siteKey:'bad!'}},{...ready,captcha:{required:false,provider:'turnstile',siteKey:null}}])assert.equal(isAccountReadiness(value),false);
});

test('Invalid OTP cooldowns are rejected before the UI can use them',async()=>{
  for(const resendAfter of [0,-1,0.5,86401,'60',null])await assert.rejects(run('start',jsonResponse({requested:true,resendAfter})),isError('INVALID_RESPONSE',200));
});

test('Retry-After supports seconds, future HTTP dates, zero and past clamping',()=>{
  const now=Date.parse('2026-09-13T16:00:00Z');
  for(const [header,expected] of [['60',now+60000],['0',now],['Sun, 13 Sep 2026 16:01:00 GMT',now+60000],['Sun, 13 Sep 2026 15:59:00 GMT',now],['1.5',null],['garbage',null]])assert.equal(accountRetryAt(new Headers({'Retry-After':header}),now),expected);
});

test('Readable service errors preserve status, code and server retry deadline',async()=>{
  const before=Date.now();
  await assert.rejects(run('start',jsonResponse({error:'Wait before requesting another code.',code:'RATE_LIMITED'},429,{'Retry-After':'60'})),error=>isError('RATE_LIMITED',429)(error)&&error.retryAt>=before+60000&&error.retryAt<=Date.now()+60000);
});

test('HTML errors are rejected and preserve Retry-After',async()=>{
  const before=Date.now();
  await assert.rejects(run('session',new Response('<html>busy</html>',{status:503,headers:{'Content-Type':'text/html','Retry-After':'60'}})),error=>isError('INVALID_RESPONSE',503)(error)&&error.retryAt>=before+60000);
});

test('An empty 304 response cannot masquerade as a current account session',async()=>{
  await assert.rejects(run('session',rawResponse(null,304)),isError('INVALID_RESPONSE',304));
});

// Regression cases: malformed service payloads must not become trusted UI values.
test('Success responses reject a non-string display message',async()=>{
  for(const [path,value] of Object.entries({start:{requested:true,resendAfter:60},logout:{signedOut:true,account:null},readiness:ready,session,verify:{account},profile:{account}})){
    await assert.rejects(run(path,jsonResponse({...value,message:{nested:'not renderable'}})),isError('INVALID_RESPONSE',200),path+' must not return an object to a React message state');
  }
});

test('Success responses reject oversized messages and wrong optional value types',async()=>{
  for(const fields of [{message:'x'.repeat(501)},{serverRevoked:'yes'},{expiresIn:'3600'},{expiresIn:-1},{configured:'true'}])await assert.rejects(run('start',jsonResponse({requested:true,resendAfter:60,...fields})),isError('INVALID_RESPONSE',200));
});

test('Malformed JSON is an invalid response with its real status and Retry-After',async()=>{
  const before=Date.now();
  await assert.rejects(run('start',rawResponse('{invalid',429,{'Retry-After':'60'})),error=>isError('INVALID_RESPONSE',429)(error)&&error.retryAt>=before+60000);
});

test('Malformed UTF-8 is rejected without silently changing an account email',async()=>{
  const raw=Buffer.from(JSON.stringify({account:{...account,email:'buyerX@example.test'}})),i=raw.indexOf('buyerX')+5;raw[i]=0xff;
  await assert.rejects(run('verify',rawResponse(raw)),isError('INVALID_RESPONSE',200));
});

test('Unreadable 429 bodies retain the server cooldown for size, empty and shape failures',async()=>{
  for(const body of [new Uint8Array(128*1024+1),null,'[]']){
    const before=Date.now();
    await assert.rejects(run('start',rawResponse(body,429,{'Retry-After':'60'})),error=>isError('INVALID_RESPONSE',429)(error)&&error.retryAt>=before+60000);
  }
});

test('A 429 body read failure retains known status and Retry-After',async()=>{
  const body=new ReadableStream({start(controller){controller.error(new Error('broken body'));}}),before=Date.now();
  await assert.rejects(run('start',rawResponse(body,429,{'Retry-After':'60'})),error=>error instanceof AccountRequestError&&error.status===429&&error.retryAt>=before+60000);
});

test('A timed-out 429 body still retains its already-received retry deadline',{timeout:3000},async()=>{
  const before=Date.now();
  await assert.rejects(run('start',rawResponse(new ReadableStream(),429,{'Retry-After':'60'}),{timeoutMs:20}),error=>isError('REQUEST_TIMEOUT')(error)&&error.retryAt>=before+60000);
});
