import test from 'node:test';
import assert from 'node:assert/strict';
import {harness,account,find,textOf} from './account-ui-harness.mjs';
const configured=(required=true)=>({configured:true,signInAvailable:true,captcha:{required,provider:required?'turnstile':null,siteKey:required?'public-test-site-key':null}});
const postCount=h=>h.requests.filter(r=>r.options.method==='POST').length;
const req=(h,path)=>{const index=h.requests.findIndex(r=>r.url==='/api/account/'+path);assert.ok(index>=0,'Missing '+path+' request');return index;};
const primary=h=>{const node=find(h.view,n=>n.type==='button'&&n.props.className?.includes('primary-cta'));assert.ok(node,'Missing primary action');return node;};
const captcha=h=>{const node=find(h.view,n=>n.type==='AccountCaptcha');assert.ok(node,'Missing CAPTCHA');return node;};
const solve=(h,token='test-one-use-token')=>{captcha(h).props.onToken(token);h.render();};
async function ready(initial=null,readiness=configured()){
 const h=harness(initial);await h.reply(req(h,'readiness'),readiness);await h.reply(req(h,'session'),{configured:true,account:initial});return h;
}
function start(h){h.change(p=>p.type==='email','a@example.test');solve(h);h.submit();return h.requests.length-1;}

test('required CAPTCHA prevents an OTP request until a fresh token exists',async()=>{
 const h=await ready();h.change(p=>p.type==='email','a@example.test');assert.equal(primary(h).props.disabled,true);h.submit();assert.equal(postCount(h),0);solve(h);assert.equal(primary(h).props.disabled,false);h.submit();assert.equal(postCount(h),1);assert.equal(JSON.parse(h.requests.at(-1).options.body).captchaToken,'test-one-use-token');h.unmount();
});
test('readiness configured true does not enable an unavailable challenge configuration',async()=>{
 const h=await ready(null,{configured:true,signInAvailable:false,captcha:{required:true,provider:null,siteKey:null}});assert.equal(primary(h).props.disabled,true);h.submit();assert.equal(postCount(h),0);h.unmount();
});
test('same-tick OTP submissions consume only one challenge and make one request',async()=>{
 const h=await ready();h.change(p=>p.type==='email','a@example.test');solve(h);const submit=h.form().props.onSubmit;submit({preventDefault(){}});submit({preventDefault(){}});h.render();assert.equal(postCount(h),1);assert.equal(h.input(p=>p.type==='email').props.disabled,true);h.unmount();
});
test('challenge token expires locally when the widget clears it',async()=>{
 const h=await ready();h.change(p=>p.type==='email','a@example.test');solve(h);assert.equal(primary(h).props.disabled,false);solve(h,null);assert.equal(primary(h).props.disabled,true);h.submit();assert.equal(postCount(h),0);h.unmount();
});
test('429 honors Retry-After, resets challenge and keeps Continue disabled',async()=>{
 const h=await ready(),before=captcha(h).props.resetKey,index=start(h);await h.reply(index,{error:'Please wait.'},429,{'Retry-After':'120'});assert.equal(primary(h).props.disabled,true);assert.notEqual(captcha(h).props.resetKey,before);solve(h,'replacement-token');assert.equal(primary(h).props.disabled,true);await h.tick(60000);await h.tick(59000);assert.equal(primary(h).props.disabled,true);await h.tick(1000);assert.equal(primary(h).props.disabled,false);h.unmount();
});
test('changing email does not bypass the successful-delivery cooldown',async()=>{
 const h=await ready(),index=start(h);await h.reply(index,{requested:true,resendAfter:60});h.click('Change email');h.change(p=>p.type==='email','b@example.test');solve(h,'replacement-token');assert.equal(primary(h).props.disabled,true);h.submit();assert.equal(postCount(h),1);h.unmount();
});
test('resend after cooldown requires a new CAPTCHA token',async()=>{
 const h=await ready(),index=start(h);await h.reply(index,{requested:true,resendAfter:60});await h.tick(60000);const resend=find(h.view,n=>n.type==='button'&&textOf(n).includes('Resend code'));assert.ok(resend);assert.equal(resend.props.disabled,true);solve(h,'resend-token');h.click('Resend code');assert.equal(postCount(h),2);assert.equal(JSON.parse(h.requests.at(-1).options.body).captchaToken,'resend-token');h.unmount();
});
test('existing signed-in profiles do not require a CAPTCHA just to save preferences',async()=>{
 const h=await ready(account(),{configured:true,signInAvailable:false,captcha:{required:true,provider:null,siteKey:null}});assert.equal(h.findButton('Save preferences').props.disabled,false);h.submit();assert.equal(h.requests.at(-1).url,'/api/account/profile');h.unmount();
});
test('verification restores optional phone visibility from the saved profile',async()=>{
 const h=await ready(),index=start(h);await h.reply(index,{requested:true,resendAfter:60});h.change(p=>p.autoComplete==='one-time-code','123456');h.submit();await h.reply(h.requests.length-1,{account:account('A','+15555550123')});assert.equal(h.findButton('Remove optional phone').props['aria-expanded'],true);h.unmount();
});
test('closing during profile JSON suppresses both callback and state writes',async()=>{
 const h=await ready(account()),count=h.changes.length;h.submit();const body=await h.bodyPending(h.requests.length-1);h.unmount();body.resolve({account:account()});await h.settle();assert.equal(h.changes.length,count);assert.equal(h.react.writesAfterUnmount,0);assert.equal(h.clock.timers.size,0);
});
test('profile response body shares the request deadline and cannot publish late success',async()=>{
 const h=await ready(account()),count=h.changes.length;h.submit();const index=h.requests.length-1,body=await h.bodyPending(index);await h.tick(20000);assert.ok(h.requests[index].options.signal?.aborted);assert.equal(h.findButton('Save preferences').props.disabled,false);body.resolve({account:account()});await h.settle();assert.equal(h.changes.length,count);h.unmount();
});
test('readiness cannot remain in loading forever and late responses cannot reenable it',async()=>{
 const h=harness(null);await h.tick(20000);assert.doesNotMatch(h.words(),/Checking account connection/);assert.equal(primary(h).props.disabled,true);await h.reply(req(h,'readiness'),configured(false));await h.reply(req(h,'session'),{configured:true,account:null});assert.equal(primary(h).props.disabled,true);h.unmount();
});
