import type {FeedQuery, ListingRow, PageResult} from './feed-query';
import {canonicalPreferredStores,preferenceEligible} from './feed-query';
import {writeShoppingFilters} from './shopping-filters';

export type FeedPage = Extract<PageResult, {ok:true}>;
export type FeedState = {
  query:FeedQuery|null;queryKey:string;data:FeedPage|null;results:ListingRow[];
  pending:boolean;loading:boolean;refreshing:boolean;loadingMore:boolean;
  error:string|null;loadedPages:number;desiredPages:number;
};
export type FeedTransport = (input:string, init:RequestInit)=>Promise<Response>;
type CachedPage = {body:FeedPage;etag:string|null;cursor:string|null};
type Operation = {generation:number;controller:AbortController;promise:Promise<void>;kind:'refresh'|'more'};
type Options = {fetch?:FeedTransport;pageSize?:number;timeoutMs?:number;maxResponseBytes?:number;now?:()=>number};
const initialState=():FeedState=>({query:null,queryKey:'',data:null,results:[],pending:false,loading:false,refreshing:false,loadingMore:false,error:null,loadedPages:0,desiredPages:1});
class ResetRequired extends Error {}

export function feedRetryAt(response:Pick<Response,'headers'|'status'>,now:number):number|null {
  if(response.status!==429&&response.status!==503)return null;
  const value=response.headers.get('Retry-After')?.trim();
  if(value&&/^\d+$/.test(value)){
    const at=now+Number(value)*1000;
    return Number.isSafeInteger(at)?Math.max(now+200,at):Number.MAX_SAFE_INTEGER;
  }
  const at=value?Date.parse(value):NaN;
  return Number.isFinite(at)&&new Date(at).toUTCString()===value?Math.max(now+200,at):now+3000;
}

/** Canonical wire query; never persisted to storage or sent to a third-party origin. */
export function feedQueryParams(query:FeedQuery, pageSize=24):URLSearchParams {
  const params=new URLSearchParams({q:query.query,category:query.category,retailer:query.retailer,
    condition:query.condition,minDiscount:String(query.minDiscount),sort:query.sort,
    includeCoupons:String(query.includeCoupons),limit:String(pageSize)});
  if(query.sourceZip)params.set('sourceZip',query.sourceZip);
  if(query.priceContext&&query.priceContext!=='all')params.set('priceContext',query.priceContext);
  if(query.maxPrice!==null)params.set('maxPrice',String(query.maxPrice));
  writeShoppingFilters(params,query);
  const preferredStores=canonicalPreferredStores(query.preferredStores);
  if(preferredStores.length&&preferenceEligible(query))params.set('preferredStores',preferredStores.join(','));
  return params;
}
export const feedQueryKey=(query:FeedQuery,pageSize=24)=>feedQueryParams(query,pageSize).toString();

function validatePage(value:unknown,pageSize:number):FeedPage {
  const p=value as FeedPage;
  if(!p||p.ok!==true||!p.snapshot||typeof p.snapshot.id!=='string'||!p.snapshot.id||typeof p.snapshot.revision!=='string'
    ||!Number.isFinite(p.snapshot.asOf)||!Number.isFinite(p.snapshot.expiresAt)||p.snapshot.expiresAt<=p.snapshot.asOf
    ||!Number.isInteger(p.offset)||p.offset<0||!Number.isInteger(p.totalMatching)||p.totalMatching<0
    ||!Array.isArray(p.results)||p.results.length>pageSize||!Array.isArray(p.highlights)||p.highlights.length>24
    ||!p.summary||!Array.isArray(p.summary.sources)||!Array.isArray(p.summary.retailers)
    ||(p.nextCursor!==null&&(typeof p.nextCursor!=='string'||!p.nextCursor||p.nextCursor.length>1024))
    ||p.results.some(row=>!row||typeof row.id!=='string'||!row.id)||new Set(p.results.map(row=>row.id)).size!==p.results.length)
    throw new Error('The feed returned an invalid page. Please refresh.');
  return p;
}

export class FeedCoordinator {
  private state:FeedState=initialState();
  private pages:CachedPage[]=[];
  private listeners=new Set<()=>void>();
  private generation=0;
  private active:Operation|null=null;
  private queuedMore:Promise<void>|null=null;
  private transport:FeedTransport;
  private now:()=>number;
  readonly pageSize:number;
  private timeoutMs:number;
  private maxBytes:number;
  private retryAt=0;
  private retryMessage='The deal feed is busy. It will retry shortly.';

  constructor(options:Options={}) {
    this.transport=options.fetch??((input,init)=>fetch(input,init));
    this.pageSize=options.pageSize??24;
    this.timeoutMs=options.timeoutMs??15000;
    this.maxBytes=options.maxResponseBytes??2*1024*1024;
    this.now=options.now??Date.now;
    if(!Number.isInteger(this.pageSize)||this.pageSize<1||this.pageSize>48)throw new Error('Page size must be 1–48.');
    if(!Number.isFinite(this.timeoutMs)||this.timeoutMs<1||!Number.isFinite(this.maxBytes)||this.maxBytes<1)throw new Error('Invalid transport bounds.');
  }

  getState=():FeedState=>this.state;
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};};
  private emit(patch:Partial<FeedState>) {this.state={...this.state,...patch};for(const listener of this.listeners)listener();}
  private owns(op:Operation){return this.active===op&&this.generation===op.generation&&!op.controller.signal.aborted;}

  /** Also safe during React Strict Mode's effect cleanup/restart. */
  cancel=()=>{this.generation++;const old=this.active;this.active=null;this.queuedMore=null;old?.controller.abort();this.emit({pending:false,loading:false,refreshing:false,loadingMore:false});};

  setQuery=(query:FeedQuery):Promise<void>=>{
    const preferences=canonicalPreferredStores(query.preferredStores),copy={...query,...(query.preferredStores?{preferredStores:preferences}:{})},key=feedQueryKey(copy,this.pageSize);
    if(key===this.state.queryKey){if(this.active)return this.active.promise;if(this.state.data)return Promise.resolve();return this.refresh();}
    this.cancel();this.pages=[];
    this.emit({query:copy,queryKey:key,data:null,results:[],error:null,loadedPages:0,desiredPages:1,pending:true,loading:true});
    return this.start('refresh',1);
  };

  refresh=():Promise<void>=>this.active?.promise??(this.state.query?this.start('refresh',Math.max(1,this.pages.length)):Promise.resolve());
  loadMore=():Promise<void>=>{
    if(this.queuedMore)return this.queuedMore;
    if(this.active){
      if(this.active.kind==='more')return this.active.promise;
      const generation=this.generation;
      const queued=this.active.promise.then(()=>{
        if(this.queuedMore===queued)this.queuedMore=null;
        if(this.generation===generation)return this.loadMore();
      }).finally(()=>{if(this.queuedMore===queued)this.queuedMore=null;});
      this.queuedMore=queued;this.emit({loadingMore:true});return queued;
    }
    if(!this.state.query||!this.pages.length||!this.pages.at(-1)!.body.nextCursor)return Promise.resolve();
    return this.start('more',this.pages.length+1);
  };

  private start(kind:'refresh'|'more',desired:number):Promise<void> {
    if(this.active)return this.active.promise;
    if(this.retryAt>this.now()){
      this.emit({error:this.retryMessage,pending:false,loading:false,refreshing:false,loadingMore:false,desiredPages:Math.max(1,this.pages.length)});
      return Promise.resolve();
    }
    const op:Operation={generation:this.generation,controller:new AbortController(),promise:Promise.resolve(),kind};
    this.active=op;
    this.emit({error:null,pending:true,loading:!this.state.data,refreshing:kind==='refresh'&&!!this.state.data,loadingMore:kind==='more',desiredPages:desired});
    op.promise=this.run(op,kind,desired).catch(error=>{
      if(this.owns(op))this.emit({error:error instanceof Error?error.message:'The deal feed could not be refreshed.'});
    }).finally(()=>{
      if(this.owns(op)){this.active=null;this.emit({pending:false,loading:false,refreshing:false,loadingMore:false,desiredPages:Math.max(1,this.pages.length)});}
    });
    return op.promise;
  }

  private async request(op:Operation,cursor:string|null,cached?:CachedPage):Promise<CachedPage> {
    if(this.retryAt>this.now())throw new Error(this.retryMessage);
    const params=feedQueryParams(this.state.query!,this.pageSize);if(cursor)params.set('cursor',cursor);
    const controller=new AbortController();
    const abort=()=>controller.abort();op.controller.signal.addEventListener('abort',abort,{once:true});
    if(op.controller.signal.aborted)controller.abort();
    let timer:ReturnType<typeof setTimeout>|undefined;
    const timedOut=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error('The feed request timed out. Please try again.'));},this.timeoutMs);});
    const headers:Record<string,string>={Accept:'application/json'};
    if(cached?.etag&&cached.body.snapshot.expiresAt>this.now())headers['If-None-Match']=cached.etag;
    try {
      return await Promise.race([timedOut,(async()=>{
        const response=await this.transport(`/api/feed?${params}`,{method:'GET',signal:controller.signal,headers,cache:'no-store',redirect:'error',credentials:'same-origin'});
        // Endpoint cooldowns also apply when an older query returns late.
        const retryAt=feedRetryAt(response,this.now());
        if(retryAt!==null){
          this.retryAt=Math.max(this.retryAt,retryAt);
          this.retryMessage=`The deal feed is temporarily unavailable (HTTP ${response.status}). It will retry shortly.`;
          void response.body?.cancel().catch(()=>{});
          throw new Error(this.retryMessage);
        }
        if(response.status===304){
          if(!cached||!headers['If-None-Match']||cached.body.snapshot.expiresAt<=this.now())throw new ResetRequired('The cached feed expired.');
          return cached;
        }
        const length=Number(response.headers.get('content-length'));
        if(length>this.maxBytes){await response.body?.cancel();throw new Error('The feed response was too large.');}
        const reader=response.body?.getReader();let bytes=0,text='';const decoder=new TextDecoder();
        if(reader){try{for(;;){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;if(bytes>this.maxBytes){await reader.cancel();throw new Error('The feed response was too large.');}text+=decoder.decode(part.value,{stream:true});}text+=decoder.decode();}finally{reader.releaseLock();}}
        let body:unknown;try{body=JSON.parse(text);}catch{throw new Error(`The feed could not be read (HTTP ${response.status}).`);}
        if(response.status===409&&(body as {code?:string})?.code==='RESET_REQUIRED')throw new ResetRequired('The feed snapshot changed.');
        if(!response.ok)throw new Error(`The deal feed is temporarily unavailable (HTTP ${response.status}). Please try again.`);
        if((body as {ok?:boolean;code?:string})?.ok===false&&(body as {code?:string}).code==='RESET_REQUIRED')throw new ResetRequired('The feed snapshot changed.');
        return {body:validatePage(body,this.pageSize),etag:response.headers.get('etag'),cursor};
      })()]);
    }finally{if(timer)clearTimeout(timer);op.controller.signal.removeEventListener('abort',abort);}
  }

  private verifyContinuation(first:CachedPage,previous:CachedPage,next:CachedPage) {
    const a=first.body.snapshot,b=next.body.snapshot;
    if(a.id!==b.id||a.revision!==b.revision||a.asOf!==b.asOf||a.expiresAt!==b.expiresAt)throw new ResetRequired('The feed returned a different snapshot.');
    if(next.body.offset<=previous.body.offset)throw new Error('The feed returned an invalid page order.');
    if(next.body.nextCursor&&next.body.nextCursor===previous.body.nextCursor)throw new Error('The feed cursor did not advance.');
  }

  private async rebuild(op:Operation,desired:number,conditional:boolean):Promise<CachedPage[]> {
    const cached=conditional?this.pages[0]:undefined;
    const first=await this.request(op,null,cached);
    if(!this.owns(op))return [];
    if(first.body.offset!==0)throw new Error('The feed did not start at page one.');
    // A true conditional hit retains the existing complete page chain.
    if(first===cached)return this.pages;
    const buffer=[first];
    while(buffer.length<desired&&buffer.at(-1)!.body.nextCursor){
      const previous=buffer.at(-1)!;
      const next=await this.request(op,previous.body.nextCursor);
      if(!this.owns(op))return [];
      this.verifyContinuation(first,previous,next);buffer.push(next);
    }
    return buffer;
  }

  private async run(op:Operation,kind:'refresh'|'more',desired:number) {
    let buffer:CachedPage[]=[];
    for(let reset=0;reset<2;reset++){
      try{
        if(kind==='more'&&reset===0){
          const previous=this.pages.at(-1)!;
          const next=await this.request(op,previous.body.nextCursor);
          if(!this.owns(op))return;
          this.verifyContinuation(this.pages[0],previous,next);buffer=[...this.pages,next];
        }else buffer=await this.rebuild(op,desired,reset===0);
        break;
      }catch(error){
        if(!this.owns(op))return;
        if(error instanceof ResetRequired&&reset===0)continue;
        if(error instanceof ResetRequired)throw new Error('The feed changed again while loading. Please refresh.');
        throw error;
      }
    }
    if(!this.owns(op)||!buffer.length||buffer===this.pages)return;
    const seen=new Set<string>(),results:ListingRow[]=[];
    for(const page of buffer)for(const row of page.body.results){if(!seen.has(row.id)){seen.add(row.id);results.push(row);}}
    const first=buffer[0].body,last=buffer.at(-1)!.body;
    // The final response contains the freshest summary for this same snapshot.
    const data:FeedPage={...first,snapshot:{...first.snapshot,hasNewerRevision:buffer.some(p=>p.body.snapshot.hasNewerRevision)},summary:last.summary,totalMatching:last.totalMatching,highlights:last.highlights,results,nextCursor:last.nextCursor};
    this.pages=buffer;this.emit({data,results,loadedPages:buffer.length,error:null});
  }
}

/** Called synchronously by render/tool reads; old-query rows never get new labels. */
export function readFeedState(state:FeedState,requested:FeedQuery,pageSize=24):FeedState {
  const key=feedQueryKey(requested,pageSize);
  return state.queryKey===key?state:{...initialState(),query:{...requested},queryKey:key,pending:true,loading:true};
}
