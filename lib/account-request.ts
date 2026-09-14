import type {Account,AccountDisabled,AccountReadiness,AccountResponse} from './account-types';

export const ACCOUNT_REQUEST_TIMEOUT=12000;
export class AccountRequestError extends Error{
  constructor(message:string,public status=0,public code='ACCOUNT_UNAVAILABLE',public retryAt:number|null=null){super(message);}
}
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const string=(value:unknown,max:number):value is string=>typeof value==='string'&&value.length<=max;
export function isAccount(value:unknown):value is Account{
  if(!object(value)||!string(value.id,36)||!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value.id)||!string(value.email,254)||!/^\S+@\S+\.\S+$/.test(value.email)||value.emailVerified!==true||value.needsProfile!==(value.profile===null))return false;
  const p=value.profile;
  return p===null||object(p)&&string(p.username,24)&&/^[a-z0-9_]{3,24}$/.test(p.username)&&Array.isArray(p.favoriteStores)&&p.favoriteStores.length<=30&&new Set(p.favoriteStores).size===p.favoriteStores.length&&p.favoriteStores.every(x=>string(x,64)&&/^[a-z][a-z0-9-]*$/.test(x))&&(p.phone===null||string(p.phone,16)&&/^\+[1-9]\d{7,14}$/.test(p.phone))&&typeof p.phoneVerified==='boolean';
}
export function isAccountDisabled(value:unknown):value is AccountDisabled{
  return object(value)&&value.configured===false&&value.signInAvailable===false&&value.account===null&&object(value.captcha)&&value.captcha.required===false&&value.captcha.provider===null&&value.captcha.siteKey===null;
}
export function isAccountReadiness(value:unknown):value is AccountReadiness{
  if(isAccountDisabled(value))return true;
  if(!object(value)||value.configured!==true||typeof value.signInAvailable!=='boolean'||!object(value.captcha))return false;
  const c=value.captcha;
  if(c.required===false)return value.signInAvailable===true&&c.provider===null&&c.siteKey===null;
  if(c.required!==true)return false;
  return value.signInAvailable===true?c.provider==='turnstile'&&string(c.siteKey,100)&&/^[A-Za-z0-9_-]{10,100}$/.test(c.siteKey):c.provider===null&&c.siteKey===null;
}
export function accountRetryAt(headers:Headers,now=Date.now()):number|null{
  const value=headers.get('Retry-After')?.trim();if(!value)return null;
  if(/^\d+$/.test(value)){const at=now+Number(value)*1000;return Number.isSafeInteger(at)?at:Number.MAX_SAFE_INTEGER;}
  const at=Date.parse(value);return Number.isFinite(at)&&new Date(at).toUTCString()===value?Math.max(now,at):null;
}
export async function accountRequest(path:'readiness'|'session'|'start'|'verify'|'profile'|'logout',options:{signal:AbortSignal;body?:unknown;fetcher?:typeof fetch;timeoutMs?:number}):Promise<AccountResponse&Partial<AccountReadiness>>{
  const controller=new AbortController(),fetcher=options.fetcher??fetch;
  let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
  let status=0,retryAt:number|null=null;
  const invalid=()=>new AccountRequestError('The account response could not be read. Please try again.',status,'INVALID_RESPONSE',retryAt);
  const aborted=()=>new DOMException('Account request cancelled.','AbortError');
  let stop!:(reason:unknown)=>void;
  const stopped=new Promise<never>((_,reject)=>{stop=reject;});
  const cancel=(reason:unknown)=>{controller.abort();void reader?.cancel().catch(()=>{});stop(reason);};
  const close=()=>cancel(aborted());
  if(options.signal.aborted)throw aborted();
  options.signal.addEventListener('abort',close,{once:true});
  const timer=setTimeout(()=>cancel(new AccountRequestError('The request took too long. Please check your connection and try again.',status,'REQUEST_TIMEOUT',retryAt)),options.timeoutMs??ACCOUNT_REQUEST_TIMEOUT);
  try{
    const response=await Promise.race([fetcher('/api/account/'+path,{signal:controller.signal,cache:'no-store',credentials:'same-origin',...(options.body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(options.body)})}).then(r=>{if(controller.signal.aborted){void r.body?.cancel().catch(()=>{});throw aborted();}return r;}),stopped]);
    status=response.status;retryAt=accountRetryAt(response.headers);
    if(response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw invalid();
    if(!response.body)throw invalid();
    reader=response.body.getReader();
    const read=async()=>{let bytes=0,text='',decoder=new TextDecoder('utf-8',{fatal:true});for(;;){const part=await reader!.read();if(part.done)break;bytes+=part.value.byteLength;if(bytes>128*1024)throw invalid();text+=decoder.decode(part.value,{stream:true});}return JSON.parse(text+decoder.decode()) as unknown;};
    const data=await Promise.race([read(),stopped]);
    if(!object(data))throw invalid();
    if(!response.ok)throw new AccountRequestError(string(data.error,500)?data.error:'Account connection unavailable. Please try again.',response.status,string(data.code,100)?data.code:'ACCOUNT_UNAVAILABLE',accountRetryAt(response.headers));
    const optionalValid=(data.message===undefined||string(data.message,500))&&(data.configured===undefined||typeof data.configured==='boolean')&&(data.serverRevoked===undefined||typeof data.serverRevoked==='boolean')&&(data.expiresIn===undefined||Number.isInteger(data.expiresIn)&&Number(data.expiresIn)>0&&Number(data.expiresIn)<=2592000);
    const valid=path==='readiness'?isAccountReadiness(data):path==='session'?(isAccountDisabled(data)||data.configured===true&&(data.account===null||isAccount(data.account))):path==='start'?data.requested===true&&Number.isInteger(data.resendAfter)&&Number(data.resendAfter)>0&&Number(data.resendAfter)<=86400:path==='logout'?data.signedOut===true&&data.account===null: isAccount(data.account);
    if(!optionalValid||!valid)throw invalid();
    options.signal.throwIfAborted();return data as AccountResponse&Partial<AccountReadiness>;
  }catch(error){
    if(options.signal.aborted)throw aborted();
    if(error instanceof AccountRequestError)throw error;
    if(status)throw invalid();
    throw new AccountRequestError('Could not reach the account service. Please try again.');
  }finally{clearTimeout(timer);options.signal.removeEventListener('abort',close);controller.abort();void reader?.cancel().catch(()=>{});}
}
