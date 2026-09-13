import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.ACCOUNT_TEST_SITE||fileURLToPath(new URL('../',import.meta.url));
const {harness,account}=await import(pathToFileURL(site+'/tests/account-ui-harness.mjs'));
// Copy unchanged to Site/tests; ACCOUNT_TEST_SITE supports an external audit run.
const disabled={error:'Accounts are not connected yet. Email sign-in and saved preferences will be available after setup.',code:'ACCOUNTS_NOT_CONFIGURED',configured:false,account:null};
const req=(h,path)=>{const index=h.requests.findIndex(r=>r.url==='/api/account/'+path);assert.notEqual(index,-1);return index;};

for(const first of ['readiness','session'])test('Known disabled account configuration is shown without waiting for '+(first==='readiness'?'session':'readiness'),async()=>{
  const h=harness();try{
    await h.reply(req(h,first),disabled,503);
    assert.match(h.words(),/Accounts are not connected yet/);
    assert.doesNotMatch(h.words(),/Checking account connection/);
    await h.tick(12000);
    assert.match(h.words(),/Accounts are not connected yet/);
    assert.doesNotMatch(h.words(),/took too long/);
    const peer=first==='readiness'?'session':'readiness';
    await h.reply(req(h,peer),peer==='session'?{configured:true,account:null}:{configured:true,signInAvailable:true,captcha:{required:false,provider:null,siteKey:null}});
    assert.match(h.words(),/Accounts are not connected yet/);
    assert.equal(h.changes.length,0);
  }finally{h.unmount();}
});

test('A terminal readiness error cancels a session whose body has already started',async()=>{
  const h=harness();try{
    const body=await h.bodyPending(req(h,'session'));
    await h.reply(req(h,'readiness'),disabled,503);
    assert.match(h.words(),/Accounts are not connected yet/);assert.doesNotMatch(h.words(),/Checking account connection/);
    assert.equal(body.cancelled,true);
    body.resolve({configured:true,account:account()});await h.settle();await h.tick(12000);
    assert.equal(h.changes.length,0);assert.doesNotMatch(h.words(),/took too long|Verified/);
  }finally{h.unmount();}
});

test('A nonterminal readiness failure still allows a successful authenticated profile session',async()=>{
  const h=harness();try{
    await h.reply(req(h,'readiness'),{error:'Temporary readiness problem.',code:'ACCOUNT_UNAVAILABLE'},503);
    assert.equal(h.requests[req(h,'session')].options.signal.aborted,false);
    await h.reply(req(h,'session'),{configured:true,account:account()});
    assert.equal(h.findButton('Save preferences').props.disabled,false);
    assert.equal(h.changes.length,1);assert.match(h.words(),/Temporary readiness problem/);
  }finally{h.unmount();}
});

test('CAPTCHA configuration unavailable remains a200 readiness result and does not block an existing profile',async()=>{
  const h=harness();try{
    await h.reply(req(h,'readiness'),{configured:true,signInAvailable:false,captcha:{required:true,provider:null,siteKey:null}});
    await h.reply(req(h,'session'),{configured:true,account:account()});
    assert.equal(h.findButton('Save preferences').props.disabled,false);assert.equal(h.changes.length,1);
  }finally{h.unmount();}
});

for(const order of ['terminal-first','success-first'])test('Same-turn '+order+' completion preserves terminal configuration failure',async()=>{
  const h=harness();try{
    const terminal=()=>h.requests[req(h,'readiness')].resolve(Response.json(disabled,{status:503}));
    const success=()=>h.requests[req(h,'session')].resolve(Response.json({configured:true,account:account()}));
    if(order==='terminal-first'){terminal();success();}else{success();terminal();}
    await h.settle();await h.settle();
    assert.match(h.words(),/Accounts are not connected yet/);assert.doesNotMatch(h.words(),/Checking account connection|Verified/);
    assert.equal(h.changes.length,0);assert.equal(h.clock.timers.size,0);
  }finally{h.unmount();}
});

test('Two terminal replies in the same turn leave a precise error and no pending timers',async()=>{
  const h=harness();try{
    for(const name of ['readiness','session'])h.requests[req(h,name)].resolve(Response.json(disabled,{status:503}));
    await h.settle();await h.settle();
    assert.match(h.words(),/Accounts are not connected yet/);assert.doesNotMatch(h.words(),/Checking account connection|cancelled|took too long/);
    assert.equal(h.clock.timers.size,0);assert.equal(h.changes.length,0);
  }finally{h.unmount();}
});

test('Retry after terminal error can restore a fresh profile without stale-peer overwrite',async()=>{
  const h=harness();try{
    const oldSession=req(h,'session');await h.reply(req(h,'readiness'),disabled,503);
    h.click('Retry connection');assert.equal(h.requests.length,4);
    assert.match(h.words(),/Checking account connection/);assert.doesNotMatch(h.words(),/Accounts are not connected yet/);
    await h.reply(oldSession,disabled,503);
    assert.match(h.words(),/Checking account connection/);assert.doesNotMatch(h.words(),/Accounts are not connected yet/);
    await h.reply(2,{configured:true,signInAvailable:true,captcha:{required:false,provider:null,siteKey:null}});
    await h.reply(3,{configured:true,account:account()});
    assert.equal(h.findButton('Save preferences').props.disabled,false);assert.deepEqual(JSON.parse(JSON.stringify(h.changes)),[account()]);
    assert.doesNotMatch(h.words(),/Accounts are not connected yet|took too long/);assert.equal(h.clock.timers.size,0);
  }finally{h.unmount();}
});

test('A new attempt can independently fail after cancelling the preceding bootstrap',async()=>{
  const h=harness();try{
    await h.reply(req(h,'session'),disabled,503);h.click('Retry connection');
    await h.reply(2,disabled,503);
    assert.match(h.words(),/Accounts are not connected yet/);assert.doesNotMatch(h.words(),/Checking account connection/);
    await h.reply(3,{configured:true,account:account()});await h.tick(12000);
    assert.equal(h.changes.length,0);assert.match(h.words(),/Accounts are not connected yet/);assert.doesNotMatch(h.words(),/Verified|took too long/);
  }finally{h.unmount();}
});

test('Closing before a queued terminal reply suppresses modal state and account callbacks',async()=>{
  const h=harness();
  h.requests[req(h,'readiness')].resolve(Response.json(disabled,{status:503}));h.unmount();
  await h.settle();await h.tick(12000);
  assert.equal(h.react.writesAfterUnmount,0);assert.equal(h.changes.length,0);assert.equal(h.clock.timers.size,0);
});

test('A failed connection stays unable to issue a code through a stale submit handler',async()=>{
  const h=harness();try{
    const stale=h.form().props.onSubmit;await h.reply(req(h,'session'),disabled,503);
    stale({preventDefault(){}});h.submit();await h.settle();
    assert.equal(h.requests.filter(r=>r.options.method==='POST').length,0);
    assert.match(h.words(),/Accounts are not connected yet/);
  }finally{h.unmount();}
});
