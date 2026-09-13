export const CHEAPSHARK = Object.freeze({intervalMs:600000,ttlMs:7200000,pageSize:60,maxDepth:3,storesTtlMs:86400000,maxCursorBytes:24000});
type Store={id:string;name:string;active:boolean};
type Phase='head'|'recent'|'depth';
type State={v:1;phase:Phase;depthPage:number;maxDepth:number;storesAt:number;stores:Store[]};
export type CheapSharkDraft={
  id:string;source:'cheapshark';retailer:string;retailerId:string;title:string;category:'gaming';currency:'USD';
  price:number;originalPrice:number;image:string;imageFallbacks:string[];url:string;
  availableAt:string|null;lastChecked:string;condition:'new';availability:'unknown';note:string;reference:string;
};
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const clean=(value:unknown,max:number):value is string=>typeof value==='string'&&value.length>0&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value);
const id=(value:unknown):value is string=>typeof value==='string'&&/^[1-9]\d{0,5}$/.test(value);
const flag=(value:unknown)=>value===1||value==='1'||value===true?true:value===0||value==='0'||value===false?false:null;
export function cheapSharkCents(value:unknown):number|null{
  if(typeof value!=='string'||!/^(?:0|[1-9]\d{0,5})(?:\.\d{1,2})?$/.test(value))return null;
  const [whole,fraction='']=value.split('.');return Number(whole)*100+Number(fraction.padEnd(2,'0'));
}
export function cheapSharkToken(value:unknown):string|null{
  if(!clean(value,280)||/%(?!2[bB]|2[fF]|3[dD])/.test(value))return null;
  let decoded:string;try{decoded=decodeURIComponent(value);}catch{return null;}
  return decoded.length>=12&&decoded.length<=256&&/^[A-Za-z0-9+/]+={0,2}$/.test(decoded)&&encodeURIComponent(decoded).length<=280?decoded:null;
}
export function cheapSharkRedirect(raw:string):string{
  const token=cheapSharkToken(raw);if(!token)throw new TypeError('Invalid CheapShark deal ID');
  const url=new URL('https://www.cheapshark.com/redirect');url.searchParams.set('dealID',token);return url.href;
}
export function cheapSharkIdentity(raw:string):string{
  const token=cheapSharkToken(raw);if(!token)throw new TypeError('Invalid CheapShark deal ID');
  return 'cheapshark-'+encodeURIComponent(token);
}
function legacyAliases(raw:string):string[]{
  const token=cheapSharkToken(raw)!;
  return [...new Set([raw,token,encodeURIComponent(token),encodeURIComponent(token).replace(/%[A-Fa-f\d]{2}/g,s=>s.toLowerCase())])].map(value=>'cheapshark-'+value);
}
export function parseCheapSharkStores(value:unknown):Store[]{
  if(!Array.isArray(value)||value.length===0||value.length>100)throw new TypeError('CheapShark store registry was not a bounded nonempty array');
  const stores:Store[]=[],seen=new Set<string>();
  for(const row of value){
    if(!record(row)||!id(row.storeID)||!clean(row.storeName,100)||!row.storeName.trim()||flag(row.isActive)===null||seen.has(row.storeID))throw new TypeError('CheapShark store registry contained invalid or repeated identities');
    seen.add(row.storeID);stores.push({id:row.storeID,name:row.storeName.trim(),active:flag(row.isActive)!});
  }
  return stores;
}
function safeImage(value:unknown):string{
  if(!clean(value,2048)||/\s|\\/.test(value))return '';
  try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname.includes('.')&&!/^\d+(?:\.\d+){3}$/.test(u.hostname)?u.href:'';}catch{return '';}
}
function sourceTime(value:unknown,now:number):string|null{
  const seconds=typeof value==='number'?value:typeof value==='string'&&/^\d+$/.test(value)?Number(value):NaN;
  return Number.isSafeInteger(seconds)&&seconds>0&&seconds*1000<=now+300000?new Date(seconds*1000).toISOString():null;
}
type Observation={rawId:string;token:string;fingerprint:string;draft:CheapSharkDraft|null;retire:boolean};
export function parseCheapSharkPage(value:unknown,stores:readonly Store[],now:number){
  if(!Array.isArray(value)||value.length>CHEAPSHARK.pageSize)throw new TypeError('CheapShark deals response was not one bounded page');
  const registry=new Map(stores.map(store=>[store.id,store])),groups=new Map<string,Observation[]>();
  let rejected=0;
  for(const raw of value){
    if(!record(raw)){rejected++;continue;}
    const token=cheapSharkToken(raw.dealID);
    if(!token){rejected++;continue;}
    const rawId=raw.dealID as string,store=typeof raw.storeID==='string'?registry.get(raw.storeID):undefined;
    const sale=cheapSharkCents(raw.salePrice),regular=cheapSharkCents(raw.normalPrice),onSale=flag(raw.isOnSale);
    const usable=store?.active===true&&clean(raw.title,1000)&&raw.title.trim().length>2&&typeof raw.gameID==='string'&&/^[1-9]\d{0,19}$/.test(raw.gameID)&&sale!==null&&regular!==null&&onSale!==null;
    const conflictFingerprint=JSON.stringify([raw.storeID,raw.gameID,raw.title,raw.salePrice,raw.normalPrice,raw.isOnSale,raw.steamAppID]);
    let draft:CheapSharkDraft|null=null,retire=false;
    if(usable&&store&&sale!==null&&regular!==null){
      if(onSale&&sale<regular){
        const thumb=safeImage(raw.thumb),steam=typeof raw.steamAppID==='string'&&/^[1-9]\d{0,11}$/.test(raw.steamAppID)?raw.steamAppID:null;
        draft={id:cheapSharkIdentity(rawId),source:'cheapshark',retailer:store.name,retailerId:store.id==='1'?'steam':'cs-'+store.id,title:(raw.title as string).trim(),category:'gaming',currency:'USD',price:sale/100,originalPrice:regular/100,
          image:steam?`https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${steam}/capsule_616x353.jpg`:thumb,imageFallbacks:thumb?[thumb]:[],url:cheapSharkRedirect(rawId),availableAt:sourceTime(raw.lastChange,now),lastChecked:new Date(now).toISOString(),condition:'new',availability:'unknown',reference:'Normal price supplied by CheapShark',note:'USD listing price supplied by CheapShark. Confirm the edition, activation platform, region and current store price at checkout.'};
      }else if(!onSale&&sale>=regular)retire=true;
      else rejected++;
    }else rejected++;
    const group=groups.get(token)||[];group.push({rawId,token,fingerprint:conflictFingerprint,draft,retire});groups.set(token,group);
  }
  const drafts:CheapSharkDraft[]=[],withdraw:string[]=[];let conflicts=0;
  for(const observations of groups.values()){
    if(new Set(observations.map(o=>o.fingerprint)).size>1){conflicts++;continue;}
    const observation=observations[0];
    const aliases=[...new Set(observations.flatMap(o=>legacyAliases(o.rawId)))];
    if(observation.draft){drafts.push(observation.draft);withdraw.push(...aliases.filter(alias=>alias!==observation.draft!.id));}
    else if(observation.retire)withdraw.push(...aliases);
  }
  return {drafts,withdraw,observed:value.length,rejected,conflicts};
}
function freshState():State{return {v:1,phase:'head',depthPage:1,maxDepth:CHEAPSHARK.maxDepth,storesAt:0,stores:[]};}
export function readCheapSharkCursor(cursor:string|undefined,now:number):State{
  if(!cursor||new TextEncoder().encode(cursor).byteLength>CHEAPSHARK.maxCursorBytes)return freshState();
  try{
    const s:unknown=JSON.parse(cursor);
    if(!record(s)||Object.keys(s).sort().join(',')!=='depthPage,maxDepth,phase,stores,storesAt,v'||s.v!==1||!['head','recent','depth'].includes(s.phase as string)
      ||!Number.isInteger(s.depthPage)||(s.depthPage as number)<1||(s.depthPage as number)>CHEAPSHARK.maxDepth
      ||!Number.isInteger(s.maxDepth)||(s.maxDepth as number)<0||(s.maxDepth as number)>CHEAPSHARK.maxDepth
      ||!Number.isSafeInteger(s.storesAt)||(s.storesAt as number)<0||(s.storesAt as number)>now+300000||!Array.isArray(s.stores)||s.stores.length>100)return freshState();
    const stores=s.stores.length?parseCheapSharkStores(s.stores.map(store=>record(store)?{storeID:store.id,storeName:store.name,isActive:store.active}:null)):[];
    return {...s,stores} as State;
  }catch{return freshState();}
}
export function cheapSharkRequest(state:State){
  const mode:Phase=state.phase==='depth'&&state.maxDepth===0?'head':state.phase;
  const page=mode==='depth'?Math.min(state.depthPage,state.maxDepth):0;
  const params=new URLSearchParams({pageSize:String(CHEAPSHARK.pageSize),pageNumber:String(page),sortBy:mode==='recent'?'Recent':'DealRating',onSale:mode==='recent'?'0':'1'});
  // The source's default direction is retained. desc=1 returned oldest-first in the saved sample.
  return {mode,page,url:'https://www.cheapshark.com/api/1.0/deals?'+params};
}
function pageMaximum(value:string|null):number|null{return value!==null&&/^(?:0|[1-9]\d{0,5})$/.test(value)?Math.min(CHEAPSHARK.maxDepth,Number(value)):null;}
export function nextCheapSharkState(state:State,request:ReturnType<typeof cheapSharkRequest>,count:number,header:string|null):State{
  const next={...state,phase:(state.phase==='head'?'recent':state.phase==='recent'?'depth':'head') as Phase};
  if(request.mode!=='recent')next.maxDepth=pageMaximum(header)??state.maxDepth;
  if(request.mode==='depth')next.depthPage=count===0||request.page>=next.maxDepth?1:request.page+1;
  if(next.depthPage>Math.max(1,next.maxDepth))next.depthPage=1;
  return next;
}
type Dependencies<T>={request:(url:string)=>Promise<Response>;normalize:(draft:CheapSharkDraft)=>T;now?:()=>number};
export function createCheapSharkCollector<T>({request,normalize,now:clock=Date.now}:Dependencies<T>){
  return async(cursor?:string)=>{
    const now=clock(),state=readCheapSharkCursor(cursor,now);
    // Registry refresh is sequential: one registry failure must not launch a deals request.
    if(!state.stores.length||now-state.storesAt>=CHEAPSHARK.storesTtlMs){
      const response=await request('https://www.cheapshark.com/api/1.0/stores');
      if(!response.ok)throw new TypeError('request() must reject non-success source responses');
      state.stores=parseCheapSharkStores(await response.json());state.storesAt=now;
    }
    const planned=cheapSharkRequest(state),response=await request(planned.url);
    if(!response.ok)throw new TypeError('request() must reject non-success source responses');
    const parsed=parseCheapSharkPage(await response.json(),state.stores,now),next=nextCheapSharkState(state,planned,parsed.observed,response.headers.get('x-total-page-count'));
    const nextCursor=JSON.stringify(next);
    if(new TextEncoder().encode(nextCursor).byteLength>CHEAPSHARK.maxCursorBytes)throw new TypeError('CheapShark store registry exceeded the cursor size budget');
    return {deals:parsed.drafts.map(normalize),withdraw:parsed.withdraw,snapshot:false,cursor:nextCursor,intervalMs:CHEAPSHARK.intervalMs,
      message:`${planned.mode==='recent'?'Recent price observations':planned.mode==='head'?'Featured sale head':'Sale discovery page '+(planned.page+1)} · ${parsed.observed} observed, ${parsed.drafts.length} sales · capped at ${CHEAPSHARK.maxDepth+1} sale pages; not exhaustive${parsed.rejected||parsed.conflicts?` · ${parsed.rejected} unsupported rows, ${parsed.conflicts} conflicting identities omitted`:''}`};
  };
}
