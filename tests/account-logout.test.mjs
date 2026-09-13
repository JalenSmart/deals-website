// Portable tests for tests/ in the Site. Actual module, mocked storage/provider only.
import test from 'node:test';import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.ACCOUNT_TEST_SITE||fileURLToPath(new URL('../',import.meta.url));
const {createAccountApi}=await import(pathToFileURL(process.env.ACCOUNT_CORE_MODULE||site+'/lib/account-core.js'));
const {readBoundedText}=await import(pathToFileURL(site+'/lib/security.ts'));
const user={id:'e287582c-e5b9-4e23-91f2-85fbd8838587',email:'buyer@example.test',email_confirmed_at:'2026-09-13T00:00:00Z',is_anonymous:false};
const cookie='__Host-pd-access=access-token-valid; __Host-pd-refresh=refresh-token-valid; __Host-pd-challenge=old-challenge';
function fixture(options={}){
 const calls=[];const api=createAccountApi({
  config:()=>({ACCOUNTS_ENABLED:'true',SUPABASE_URL:'https://project.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',ABUSE_HMAC_KEY:'test-only-secret-at-least-thirty-two-characters',...options.config}),
  allowedStores:[],readBoundedText,clientAddress:()=> '192.0.2.1',consumeLimit:async()=>!options.rateLimited,claim:async()=>!options.locked,release:async()=>{},
  fetchImpl:async(url,init)=>{const path=new URL(url).pathname;calls.push({path,url});
   if(options.outage)throw Error('mock upstream unavailable');
   if(path==='/auth/v1/user')return init.headers.get('authorization').includes('expired')?Response.json({}, {status:401}):Response.json(user);
   if(path==='/auth/v1/logout')return options.logoutStatus?Response.json({}, {status:options.logoutStatus}):new Response(null,{status:204});
   throw Error('Unexpected provider request');
  }
 });return {api,calls};
}
function request(options={}){return new Request((options.originUrl||'https://deals.example')+'/api/account/logout',{method:'POST',headers:{...(options.origin===null?{}:{Origin:options.origin||'https://deals.example'}),'Content-Type':options.contentType||'application/json',Cookie:options.cookie||cookie,...options.headers},body:options.rawBody??JSON.stringify(options.body??{})});}
function assertCleared(response){assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/private, no-store/);const cookies=response.headers.getSetCookie();assert.equal(cookies.length,3);for(const name of ['access','refresh','challenge'])assert.ok(cookies.some(value=>value.startsWith('__Host-pd-'+name+'=;')&&value.includes('Max-Age=0')&&value.includes('HttpOnly')&&value.includes('SameSite=Lax')&&value.includes('Secure')));}

for(const [label,config]of [['disabled accounts',{ACCOUNTS_ENABLED:'false'}],['missing service URL',{SUPABASE_URL:undefined}],['missing public key',{SUPABASE_PUBLISHABLE_KEY:undefined}],['missing abuse key',{ABUSE_HMAC_KEY:undefined}]])test(`same-origin logout clears browser cookies with ${label} without upstream traffic`,async()=>{
 const f=fixture({config});const response=await f.api.signOut(request());assertCleared(response);const body=await response.json();assert.equal(body.signedOut,true);assert.equal(body.account,null);assert.equal(body.serverRevoked,false);assert.equal(f.calls.length,0);assert.doesNotMatch(JSON.stringify(body),/token-valid|old-challenge|sb_publishable|test-only-secret/);
});
test('exhausted ingress budget permits local cleanup without bypassing provider rate limit',async()=>{
 const f=fixture({rateLimited:true}),response=await f.api.signOut(request());assertCleared(response);assert.equal((await response.json()).serverRevoked,false);assert.equal(f.calls.length,0);
});
test('valid same-origin logout preserves honest local cleanup during provider outage',async()=>{
 const f=fixture({outage:true}),response=await f.api.signOut(request());assertCleared(response);assert.equal((await response.json()).serverRevoked,false);
});
test('normal successful logout revokes local scope and clears all browser auth cookies',async()=>{
 const f=fixture(),response=await f.api.signOut(request());assertCleared(response);assert.equal((await response.json()).serverRevoked,true);assert.ok(f.calls.some(call=>call.url.endsWith('/auth/v1/logout?scope=local')));
});
test('malformed local credentials cannot claim a remote revocation without any provider call',async()=>{
 const f=fixture(),response=await f.api.signOut(request({cookie:'__Host-pd-access=bad; __Host-pd-refresh=refresh-token-valid'}));assertCleared(response);assert.equal((await response.json()).serverRevoked,false);assert.equal(f.calls.length,0);
});
test('rejected or missing revoke endpoint does not report confirmed remote revocation',async()=>{
 for(const status of [401,403,404]){const f=fixture({logoutStatus:status}),response=await f.api.signOut(request());assertCleared(response);assert.equal((await response.json()).serverRevoked,false,'revoke HTTP '+status);}
});
test('SESSION_REFRESHING stays retryable and does not race deletion cookies',async()=>{
 const f=fixture({locked:true}),response=await f.api.signOut(request({cookie:'__Host-pd-access=access-token-expired; __Host-pd-refresh=refresh-token-valid'}));assert.equal(response.status,409);assert.equal((await response.json()).code,'SESSION_REFRESHING');assert.equal(response.headers.getSetCookie().length,0);assert.equal(response.headers.get('retry-after'),'1');assert.equal(f.calls.filter(call=>call.path==='/auth/v1/logout').length,0);
});
test('local-only cleanup retains origin validation when accounts are disabled',async()=>{
 for(const options of [{origin:null},{origin:'https://attacker.example'},{headers:{'Sec-Fetch-Site':'cross-site'}}]){const f=fixture({config:{ACCOUNTS_ENABLED:'false'}}),response=await f.api.signOut(request(options));assert.equal(response.status,403);assert.equal(response.headers.getSetCookie().length,0);assert.equal(f.calls.length,0);}
});
test('local-only cleanup rejects non-JSON, unknown keys and overlarge bodies',async()=>{
 for(const [options,status]of [[{contentType:'text/plain'},415],[{body:{scope:'global'}},400],[{rawBody:'x'.repeat(5000)},413]]){const f=fixture({config:{ACCOUNTS_ENABLED:'false'}}),response=await f.api.signOut(request(options));assert.equal(response.status,status);assert.equal(response.headers.getSetCookie().length,0);assert.equal(f.calls.length,0);}
});

test('local cleanup honors configured APP_ORIGIN even with unavailable account setup',async()=>{
 const config={ACCOUNTS_ENABLED:'false',APP_ORIGIN:'https://canonical.example'};
 const rejected=fixture({config}),bad=await rejected.api.signOut(request());
 assert.equal(bad.status,403);assert.equal(bad.headers.getSetCookie().length,0);assert.equal(rejected.calls.length,0);
 const accepted=fixture({config}),good=await accepted.api.signOut(request({origin:'https://canonical.example'}));
 assertCleared(good);assert.equal((await good.json()).serverRevoked,false);assert.equal(accepted.calls.length,0);
});

test('local cleanup still requires HTTPS outside localhost and deletes the correct local cookie names',async()=>{
 const remote=fixture({config:{ACCOUNTS_ENABLED:'false'}}),blocked=await remote.api.signOut(request({originUrl:'http://deals.example',origin:'http://deals.example'}));
 assert.equal(blocked.status,503);assert.equal(blocked.headers.getSetCookie().length,0);assert.equal(remote.calls.length,0);
 for(const origin of ['http://localhost:5173','http://127.0.0.1:5173','http://[::1]:5173']){
  const f=fixture({config:{ACCOUNTS_ENABLED:'false'}}),response=await f.api.signOut(request({originUrl:origin,origin,cookie:'pd-local-access=access-token-valid; pd-local-refresh=refresh-token-valid'}));
  assert.equal(response.status,200);assert.equal((await response.json()).serverRevoked,false);
  const rows=response.headers.getSetCookie();assert.equal(rows.length,3);
  for(const name of ['access','refresh','challenge'])assert.ok(rows.some(value=>value.startsWith('pd-local-'+name+'=;')&&value.includes('Max-Age=0')&&value.includes('HttpOnly')&&!value.includes('Secure')));
  assert.equal(f.calls.length,0);
 }
});
