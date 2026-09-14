import {historySeriesKey} from './price-history-key.mjs';

export const SAVED_FINDS = Object.freeze({version:1,storageKey:'price-deals:saved-finds:v1',lockName:'price-deals:saved-finds:v1:write',maxItems:50,maxBytes:600_000,maxPriceCents:100_000_000,maxKeyLength:8192,maxReceiptAgeMs:60_000,maxObservationAgeMs:7*86400000} as const);
export const SAVED_FINDS_KEY=SAVED_FINDS.storageKey;
export type SavedTarget=Readonly<{currency:'USD';priceCents:number}>;
export type SavedFind=Readonly<{id:string;identityKey:string;title:string;retailer:string;priceUnit?:string;priceCents:number;currency:'USD';condition:'new'|'used'|'open-box'|'refurbished'|'unknown';observedAt:number;savedAt:number;target:SavedTarget|null}>;
export type SavedState=Readonly<{version:1;revision:number;items:readonly SavedFind[]}>;
export type SavedError=Readonly<{code:string;message:string}>;
export type Result<T>=Readonly<{ok:true;value:T}>|Readonly<{ok:false;error:SavedError}>;
export type SavedAction={type:'save';item:SavedFind}|{type:'remove';identityKey:string}|{type:'target';identityKey:string;target:SavedTarget|null}|{type:'clear'};
export type Action=SavedAction;
export type SavedCheck={status:'loading'|'ok'|'error'|'not-found';deal?:unknown;receivedAt?:number;sourceState?:string};
export type SavedAssessment={status:'unchecked'|'checking'|'error'|'unavailable'|'expired'|'changed'|'current';targetMet:boolean;currentPriceCents:number|null;observedAt:number|null;identityWarnings:string[];message:string};
export type SavedRead={status:'empty'|'restored'|'invalid'|'unavailable';state:SavedState|null;raw:string|null;error?:SavedError};
export type StoragePort=Pick<Storage,'getItem'|'setItem'>;
export type LockPort={request<T>(name:string,options:{mode:'exclusive'},callback:()=>T|Promise<T>):Promise<T>};
type Options={now?:number};
const MAX_TIME=8_640_000_000_000_000-300_000,MIN_TIME=946684800000;
const controls=/[\u0000-\u001f\u007f]/;
const conditions=['new','used','open-box','refurbished','unknown'];
const itemFields=['id','identityKey','title','retailer','priceCents','currency','condition','observedAt','savedAt','target'];
const success=<T>(value:T):Result<T>=>({ok:true,value});
class Invalid extends Error {constructor(readonly code:string,message:string){super(message);}}
function invalid(code:string,message:string):never{throw new Invalid(code,message);}
const failure=(error:unknown):Result<never>=>({ok:false,error:error instanceof Invalid?{code:error.code,message:error.message}:{code:'invalid_data',message:'Saved finds contain unreadable data.'}});
function attempt<T>(fn:()=>T):Result<T>{try{return success(fn());}catch(error){return failure(error);}}
function integer(value:unknown,min:number,max:number,code='invalid_number'):number{if(!Number.isSafeInteger(value)||(value as number)<min||(value as number)>max)invalid(code,'Use a bounded whole-number amount or timestamp.');return value as number;}
function clock(value=Date.now()):number{return integer(value,MIN_TIME,MAX_TIME,'invalid_clock');}
function object(value:unknown,allowed?:readonly string[]):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value))invalid('invalid_object','Expected a plain saved-find object.');
 const proto=Object.getPrototypeOf(value);if(proto!==Object.prototype&&proto!==null)invalid('invalid_object','Custom object prototypes are not accepted.');
 const out:Record<string,unknown>=Object.create(null),descriptors=Object.getOwnPropertyDescriptors(value);
 for(const key of Reflect.ownKeys(descriptors)){if(typeof key!=='string'||(allowed&&!allowed.includes(key)))invalid('unexpected_field','Unsupported saved-find fields are not accepted.');const entry=descriptors[key];if(!('value' in entry))invalid('invalid_object','Computed fields are not accepted.');out[key]=entry.value;}
 return out;
}
function list(value:unknown,max:number):unknown[]{
 if(!Array.isArray(value)||value.length>max||Object.getPrototypeOf(value)!==Array.prototype)invalid('invalid_list',`Keep at most ${max} saved finds.`);
 const descriptors=Object.getOwnPropertyDescriptors(value);for(const key of Reflect.ownKeys(descriptors)){if(key==='length')continue;if(typeof key!=='string'||!/^(?:0|[1-9]\d*)$/.test(key)||Number(key)>=value.length||!('value' in descriptors[key]))invalid('invalid_list','Array properties and computed entries are not accepted.');}
 const out:unknown[]=[];for(let i=0;i<value.length;i++){const entry=descriptors[String(i)];if(!entry||!('value' in entry))invalid('invalid_list','Missing array entries are not accepted.');out.push(entry.value);}return out;
}
function wellFormed(value:string):boolean{for(let i=0;i<value.length;i++){const code=value.charCodeAt(i);if(code>=0xd800&&code<=0xdbff){const next=value.charCodeAt(++i);if(!(next>=0xdc00&&next<=0xdfff))return false;}else if(code>=0xdc00&&code<=0xdfff)return false;}return true;}
function text(value:unknown,max:number):string{if(typeof value!=='string'||!value.trim()||value.length>max||controls.test(value)||!wellFormed(value))invalid('invalid_text','Use bounded valid Unicode text without control characters.');return value.trim();}
function cents(value:unknown):number{return integer(value,0,SAVED_FINDS.maxPriceCents,'invalid_price');}
function dollarCents(value:unknown):number{if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1_000_000||Math.abs(value*100-Math.round(value*100))>0.00001)invalid('invalid_price','An exact USD merchandise price is required.');return cents(Math.round(value*100));}
function timestamp(value:unknown,now:number):number{return integer(value,MIN_TIME,now+300_000,'invalid_time');}
function calendarTime(value:unknown):number{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value))invalid('invalid_time','The source observation time is invalid.');
 const parsed=integer(Date.parse(value),MIN_TIME,253402300799999,'invalid_time'),canonical=value.length===20?value.replace('Z','.000Z'):value;
 if(new Date(parsed).toISOString()!==canonical)invalid('invalid_time','The source observation time is invalid.');return parsed;
}
function sourceTime(value:unknown,now:number):number{return timestamp(calendarTime(value),now);}
function priceTarget(value:unknown):SavedTarget|null{
 if(value===null)return null;const v=object(value,['currency','priceCents']);if(v.currency!=='USD')invalid('unsupported_currency','Saved price targets currently support USD only.');
 return Object.freeze({currency:'USD',priceCents:cents(v.priceCents)});
}
function identityDeal(input:unknown):Record<string,unknown>{
 const d=object(input),product=d.productIdentity==null?{}:object(d.productIdentity),location=d.sourceLocation==null?{}:object(d.sourceLocation);
 const pick=(o:Record<string,unknown>,keys:string[])=>Object.fromEntries(keys.map(k=>[k,o[k]]));
 return {...pick(d,['id','source','retailerId','url','currency','condition','membershipRequired','priceContext']),productIdentity:pick(product,['itemId','sellerId','variantId','offerId']),sourceLocation:pick(location,['storeId','postalCode','city','state','stateOrProvinceCode'])};
}
/** Cheap validation reconstructs only 17 bounded scalar dimensions, never trusts stored key contents as links. */
export function validateSavedIdentity(value:unknown):Result<readonly unknown[]>{return attempt(()=>{
 const key=text(value,SAVED_FINDS.maxKeyLength);if(key!==value)invalid('invalid_identity','The saved offer identity is not canonical.');
 let tuple:unknown;try{tuple=JSON.parse(key);}catch{invalid('invalid_identity','The saved offer identity is not valid JSON.');}
 const t=list(tuple,17);if(t.length!==17||t[0]!==1)invalid('invalid_identity','The saved offer identity version is unsupported.');
 const d={source:t[1],retailerId:t[2],id:t[3],url:t[4],currency:t[5],condition:t[6],membershipRequired:t[7],priceContext:t[8],productIdentity:{itemId:t[9],sellerId:t[10],variantId:t[11],offerId:t[12]},sourceLocation:{storeId:t[13],postalCode:t[14],city:t[15],state:t[16]}};
 if(historySeriesKey(d)!==key)invalid('invalid_identity','The saved offer identity does not match its canonical fields.');
 if(typeof t[4]!=='string'||controls.test(t[4])||t[4].includes('\\'))invalid('invalid_identity','A valid product URL is required.');
 let u:URL;try{u=new URL(t[4]);}catch{invalid('invalid_identity','A valid product URL is required.');}
 if(u.protocol!=='https:'||u.username||u.password||u.port)invalid('invalid_identity','A credential-free HTTPS product URL is required.');
 for(const part of t)if(typeof part==='string'&&(controls.test(part)||!wellFormed(part)))invalid('invalid_identity','Identity must contain valid Unicode without control characters.');
 return Object.freeze(t);
});}
function unbox<T>(result:Result<T>):T{if(!result.ok)invalid(result.error.code,result.error.message);return result.value;}
function savedItem(input:unknown,now:number):SavedFind{
 const v=object(input,[...itemFields,'priceUnit']);for(const key of itemFields)if(!Object.hasOwn(v,key))invalid('missing_field','A saved-find field is missing.');
 const id=text(v.id,200),identityKey=text(v.identityKey,SAVED_FINDS.maxKeyLength),tuple=unbox(validateSavedIdentity(identityKey));
 if(id!==v.id||id!==tuple[3]||v.currency!=='USD'||tuple[5]!==v.currency||tuple[6]!==v.condition||!conditions.includes(String(v.condition)))invalid('identity_mismatch','Saved listing fields do not match its captured offer identity.');
 const savedAt=timestamp(v.savedAt,now),observedAt=timestamp(v.observedAt,now);if(observedAt>savedAt+300_000)invalid('invalid_time','Source observation cannot be later than the saved timestamp.');
 return Object.freeze({id,identityKey,...(v.priceUnit===undefined?{}:{priceUnit:text(v.priceUnit,160)}),title:text(v.title,500),retailer:text(v.retailer,120),priceCents:cents(v.priceCents),currency:'USD',condition:v.condition as SavedFind['condition'],observedAt,savedAt,target:priceTarget(v.target)});
}
export function emptySavedFinds():SavedState{return Object.freeze({version:1,revision:0,items:Object.freeze([])});}
function stateOf(value:unknown,now:number):SavedState{
 const v=object(value,['version','revision','items']);if(v.version!==1)invalid('unsupported_version','This saved-find version is not supported.');
 const revision=integer(v.revision,0,Number.MAX_SAFE_INTEGER-1,'invalid_revision'),items=list(v.items,SAVED_FINDS.maxItems).map(item=>savedItem(item,now));
 if(new Set(items.map(item=>item.identityKey)).size!==items.length)invalid('duplicate_identity','Duplicate saved offer identities need review.');
 const state=Object.freeze({version:1 as const,revision,items:Object.freeze(items)});
 if(new TextEncoder().encode(JSON.stringify(state)).byteLength>SAVED_FINDS.maxBytes)invalid('storage_size','Saved finds exceed the supported storage size.');return state;
}
export function createSavedFind(deal:unknown,options:Options&{target?:SavedTarget|null}={}):Result<SavedFind>{return attempt(()=>{
 const now=clock(options.now),d=object(deal),identityKey=historySeriesKey(identityDeal(d));
 if(d.currency!=='USD')invalid('unsupported_currency','Saved finds and targets currently support USD only.');
 if(!identityKey)invalid('invalid_identity','Open the full offer details before saving this find.');
 const observedAt=sourceTime(d.lastChecked,now);if(observedAt<now-SAVED_FINDS.maxObservationAgeMs)invalid('expired','This source observation is too old to save.');
 if(d.availability==='out-of-stock'||!['in-stock','unknown'].includes(String(d.availability)))invalid('unavailable','This offer is unavailable.');
 if(!Number.isSafeInteger(d.validUntil)||(d.validUntil as number)<=now||(d.validUntil as number)>now+SAVED_FINDS.maxObservationAgeMs)invalid('expired','Refresh this offer before saving it.');
 if(d.endsAt!=null&&calendarTime(d.endsAt)<=now)invalid('expired','This offer has expired.');
 return savedItem({id:d.id,identityKey,...(d.priceUnit===undefined?{}:{priceUnit:d.priceUnit}),title:d.title,retailer:d.retailer,priceCents:dollarCents(d.price),currency:d.currency,condition:d.condition,observedAt,savedAt:now,target:options.target??null},now);
});}
export function restoreSavedFinds(raw:string|null,options:Options={}):Result<SavedState>{return attempt(()=>{
 const now=clock(options.now);if(raw===null)return emptySavedFinds();
 if(typeof raw!=='string'||raw.length>SAVED_FINDS.maxBytes||new TextEncoder().encode(raw).byteLength>SAVED_FINDS.maxBytes)invalid('storage_size','Saved finds exceed the supported storage size.');
 let data:unknown;try{data=JSON.parse(raw);}catch{invalid('invalid_json','Saved finds contain invalid JSON. Existing data has been preserved.');}return stateOf(data,now);
});}
export function reduceSavedFinds(value:unknown,action:SavedAction,options:Options={}):Result<SavedState>{return attempt(()=>{
 const now=clock(options.now),state=stateOf(value,now),a=object(action),items=[...state.items];let changed=false;
 if(a.type==='save'){
  object(a,['type','item']);const item=savedItem(a.item,now);
  if(!items.some(old=>old.identityKey===item.identityKey)){if(items.length>=SAVED_FINDS.maxItems)invalid('item_limit','You can save up to 50 finds. Remove one before adding another.');items.unshift(item);changed=true;}
 }else if(a.type==='remove'||a.type==='target'){
  object(a,a.type==='remove'?['type','identityKey']:['type','identityKey','target']);const key=text(a.identityKey,SAVED_FINDS.maxKeyLength);unbox(validateSavedIdentity(key));
  const index=items.findIndex(item=>item.identityKey===key);if(index<0)invalid('not_saved','This find is no longer saved. Reload the saved list.');
  if(a.type==='remove'){items.splice(index,1);changed=true;}else{const target=priceTarget(a.target);if(JSON.stringify(target)!==JSON.stringify(items[index].target)){items[index]=Object.freeze({...items[index],target});changed=true;}}
 }else if(a.type==='clear'){object(a,['type']);changed=items.length>0;items.length=0;}
 else invalid('invalid_action','Unknown saved-find action.');
 if(!changed)return state;if(state.revision>=Number.MAX_SAFE_INTEGER-1)invalid('revision_limit','Saved-find revision requires an explicit reset.');return stateOf({version:1,revision:state.revision+1,items},now);
});}
function identityWarnings(item:SavedFind):string[]{
 const t=unbox(validateSavedIdentity(item.identityKey)),warnings=['Merchandise price only; coupons, shipping, tax and later rewards are excluded.'];
 if(t[10]===null)warnings.push('Seller identity was not supplied by the source.');if(t[11]===null)warnings.push('Variant identity was not supplied by the source.');if(t[12]===null)warnings.push('Listing offer identity was not supplied by the source.');
 if(t[6]==='unknown')warnings.push('Condition was not supplied by the source.');
 if(t[13]===null&&t[14]===null&&t[15]===null&&t[16]===null)warnings.push('Store location was not supplied; local availability is not verified.');
 if(t[7]===true)warnings.push('This is a membership price.');return warnings;
}
export function assessSavedFind(saved:SavedFind,check:SavedCheck|undefined,now=Date.now()):SavedAssessment{
 let item:SavedFind,warnings:string[];try{clock(now);item=savedItem(saved,now);warnings=identityWarnings(item);}catch{return {status:'error',targetMet:false,currentPriceCents:null,observedAt:null,identityWarnings:[],message:'The saved find could not be validated.'};}
 const result=(status:SavedAssessment['status'],message:string):SavedAssessment=>({status,targetMet:false,currentPriceCents:null,observedAt:null,identityWarnings:warnings,message});
 if(!check)return result('unchecked','Open Saved finds to check the current saved observation.');
 if(check.status==='loading')return result('checking','Checking the saved source observation…');
 if(check.status==='error'||check.sourceState==='error')return result('error','The latest check failed. Your saved find is retained.');
 if(check.status==='not-found')return result('unavailable','This offer is no longer available in the current feed.');
 if(check.status!=='ok')return result('error','The check state is invalid.');
 try{
  const receivedAt=timestamp(check.receivedAt,now);if(receivedAt<now-SAVED_FINDS.maxReceiptAgeMs)return result('unchecked','Refresh to check this saved source observation again.');
  const d=object(check.deal),current=unbox(createSavedFind(d,{now}));
  if(current.id!==item.id||current.identityKey!==item.identityKey)return result('changed','Offer changed—review its current seller, variant, condition and source area.');
  const observedAt=sourceTime(d.lastChecked,now);
  if(observedAt<item.observedAt)return result('unchecked','This response predates the saved observation. Refresh before comparing its price.');
  if(observedAt===item.observedAt&&current.priceCents!==item.priceCents)return result('unchecked','Conflicting prices share this source observation time. Refresh before comparing.');
  if(d.availability==='unknown')warnings.push('Current stock is not confirmed by the source.');
  return {status:'current',targetMet:item.target!==null&&current.priceCents<=item.target.priceCents,currentPriceCents:current.priceCents,observedAt,identityWarnings:warnings,message:item.target!==null?(current.priceCents<=item.target.priceCents?'Observed merchandise price meets your target.':'Observed merchandise price is above your target.'):'Current saved source observation.'};
 }catch(error){return result(error instanceof Invalid&&error.code==='expired'?'expired':error instanceof Invalid&&error.code==='unavailable'?'unavailable':'error',error instanceof Invalid?error.message:'This offer could not be checked.');}
}
export function createSavedFindsStorage(storage:StoragePort|(()=>StoragePort),options:{locks?:LockPort;now?:()=>number}={}){
 const port=()=>typeof storage==='function'?storage():storage,now=()=>clock(options.now?.());
 const read=():SavedRead=>{let raw:string|null;try{raw=port().getItem(SAVED_FINDS.storageKey);}catch{return {status:'unavailable',state:null,raw:null,error:{code:'storage_unavailable',message:'Browser storage is unavailable. Use this tab only.'}};}
  const restored=restoreSavedFinds(raw,{now:now()});return restored.ok?{status:raw===null?'empty':'restored',state:restored.value,raw}:{status:'invalid',state:null,raw,error:restored.error};};
 const locked=async<T>(fn:()=>Result<T>):Promise<Result<T>>=>{
  if(!options.locks)return failure(new Invalid('locking_unavailable','Device saving is unavailable in this browser. Changes can stay in this tab only.'));
  try{return await options.locks.request(SAVED_FINDS.lockName,{mode:'exclusive'},fn);}catch{return failure(new Invalid('storage_unavailable','Device saving failed. Keep this tab open; existing saved data was not intentionally replaced.'));}
 };
 const commit=(state:SavedState):Result<SavedState>=>{try{port().setItem(SAVED_FINDS.storageKey,JSON.stringify(state));return success(state);}catch{return failure(new Invalid('storage_write_failed','This change could not be saved. Your previous saved data is retained.'));}};
 return Object.freeze({read,
  mutate(action:SavedAction,expectedRevision:number):Promise<Result<SavedState>>{return locked(()=>{
   const current=read();if(!current.state)return {ok:false,error:current.error!};
   if(!Number.isSafeInteger(expectedRevision)||current.state.revision!==expectedRevision)return failure(new Invalid('storage_conflict','Saved finds changed in another tab. Reload before applying this change.'));
   const next=reduceSavedFinds(current.state,action,{now:now()});if(!next.ok)return next;if(next.value.revision===current.state.revision)return next;return commit(next.value);
  });},
  reset(expectedRaw:string|null):Promise<Result<SavedState>>{return locked(()=>{
   let raw:string|null;try{raw=port().getItem(SAVED_FINDS.storageKey);}catch{return failure(new Invalid('storage_unavailable','Browser storage is unavailable.'));}
   if(raw!==expectedRaw)return failure(new Invalid('storage_conflict','Saved finds changed in another tab. Reload before resetting them.'));
   const previous=restoreSavedFinds(raw,{now:now()}),revision=Math.max(now(),previous.ok?previous.value.revision+1:0);
   if(revision>=Number.MAX_SAFE_INTEGER-1)return failure(new Invalid('revision_limit','Saved-find revision is outside the supported range.'));
   return commit(Object.freeze({version:1,revision,items:Object.freeze([])}));
  });},
 });
}
