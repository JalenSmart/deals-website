import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.ACCOUNT_TEST_SITE||fileURLToPath(new URL('../',import.meta.url));
const {createAccountApi}=await import(pathToFileURL(process.env.ACCOUNT_CORE_MODULE||site+'/lib/account-core.js'));
const {readBoundedText}=await import(pathToFileURL(site+'/lib/security.ts'));
const secret='test-only-secret-key-at-least-thirty-two-characters',instant=Date.parse('2026-09-13T12:00:00Z');
const encode=bytes=>Buffer.from(bytes).toString('base64url');
const decode=text=>Buffer.from(text,'base64url');
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const user={id:'e287582c-e5b9-4e23-91f2-85fbd8838587',email:'buyer@example.test',email_confirmed_at:'2026-09-13T00:00:00Z',is_anonymous:false};
const input=(cookie)=>new Request('https://deals.example/api/account/verify-code',{method:'POST',headers:{Origin:'https://deals.example','Content-Type':'application/json',Cookie:'__Host-pd-challenge='+cookie},body:JSON.stringify({token:'123456'})});
function fixture(expectedEmail=user.email){
 const calls=[],verifiedUser={...user,email:expectedEmail};
 const api=createAccountApi({config:()=>({ACCOUNTS_ENABLED:'true',SUPABASE_URL:'https://project.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',ABUSE_HMAC_KEY:secret}),readBoundedText,allowedStores:['amazon'],now:()=>instant,clientAddress:()=> '192.0.2.1',consumeLimit:async()=>true,claim:async()=>true,release:async()=>{},fetchImpl:async(url,options)=>{
  const path=new URL(url).pathname;calls.push(path);
  if(path==='/auth/v1/verify')return Response.json({access_token:'test-access-token',refresh_token:'test-refresh-token',expires_in:3600,user:verifiedUser});
  if(path==='/auth/v1/user')return Response.json(verifiedUser);
  if(path==='/rest/v1/price_profiles')return Response.json([]);
  throw Error('Unexpected local mock call');
 }});
 return {calls,verify:value=>api.verifyCode(input(value))};
}
const encoder=new TextEncoder();
const key=await crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',encoder.encode(secret+':pd-auth-challenge:v1')),'AES-GCM',false,['encrypt']);
async function seal(email='buyer@example.test',counter=0,expires=instant+600000){
 const iv=new Uint8Array(12);new DataView(iv.buffer).setUint32(8,counter);
 const body={email,nonce:encode(new Uint8Array(16)),expires};
 const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode('pd-auth-challenge:v1')},key,encoder.encode(JSON.stringify(body))));
 return encode(iv)+'.'+encode(ciphertext);
}
const canonical=await seal();
const withExtraByte=await seal('buyers@example.test');
const aliases=token=>{const [iv,cipher]=token.split('.'),unused=cipher.length%4===2?4:cipher.length%4===3?2:0,last=alphabet.indexOf(cipher.at(-1));assert.ok(unused>0);return Array.from({length:(1<<unused)-1},(_,n)=>iv+'.'+cipher.slice(0,-1)+alphabet[last+n+1]);};
test('Canonical sealed challenge remains accepted through provider verification',async()=>{const f=fixture();assert.equal((await f.verify(canonical)).status,200);assert.deepEqual(f.calls,['/auth/v1/verify','/auth/v1/user','/rest/v1/price_profiles']);});
test('All fifteen alternate spellings of four unused pad bits reject before provider',async()=>{
 for(const alias of aliases(canonical)){assert.notEqual(alias,canonical);assert.deepEqual(decode(alias.split('.')[1]),decode(canonical.split('.')[1]));const f=fixture();assert.equal((await f.verify(alias)).status,401);assert.deepEqual(f.calls,[]);}
});
test('All three alternate spellings of two unused pad bits reject before provider',async()=>{
 assert.equal(withExtraByte.split('.')[1].length%4,3);
 for(const alias of aliases(withExtraByte)){assert.deepEqual(decode(alias.split('.')[1]),decode(withExtraByte.split('.')[1]));const f=fixture('buyers@example.test');assert.equal((await f.verify(alias)).status,401);assert.deepEqual(f.calls,[]);}
});
test('Exact original suffix-xx failure is deterministic and rejects without provider',async()=>{
 let token;
 for(let counter=0;counter<4096;counter++){const candidate=await seal('buyer@example.test',counter);if(candidate.endsWith('xw')){token=candidate;break;}}
 assert.ok(token,'Fixed local inputs must include the observed c7 final-byte case');const changed=token.slice(0,-2)+'xx';assert.notEqual(token,changed);assert.deepEqual(decode(token.split('.')[1]),decode(changed.split('.')[1]));
 const f=fixture();assert.equal((await f.verify(changed)).status,401);assert.deepEqual(f.calls,[]);
});
for(const part of [0,1])test(`Changing authenticated ${part===0?'IV':'ciphertext'} bytes with canonical encoding rejects before provider`,async()=>{
 const parts=canonical.split('.'),bytes=decode(parts[part]);bytes[0]^=1;parts[part]=encode(bytes);assert.notDeepEqual(decode(parts[part]),decode(canonical.split('.')[part]));const f=fixture();assert.equal((await f.verify(parts.join('.'))).status,401);assert.deepEqual(f.calls,[]);
});
test('Changing final authenticated byte rejects even when encoding remains canonical',async()=>{
 const parts=canonical.split('.'),bytes=decode(parts[1]);bytes[bytes.length-1]^=1;parts[1]=encode(bytes);const f=fixture();assert.equal((await f.verify(parts.join('.'))).status,401);assert.deepEqual(f.calls,[]);
});
test('Invalid alphabet, padding, missing parts and expired challenge still reject before provider',async()=>{
 const parts=canonical.split('.');for(const token of ['',canonical+'=',parts[0]+'.'+parts[1].slice(0,-1)+'!',parts[0]+'.A',canonical+'.A',await seal('buyer@example.test',0,instant)]){const f=fixture();assert.equal((await f.verify(token)).status,401);assert.deepEqual(f.calls,[]);}
});
