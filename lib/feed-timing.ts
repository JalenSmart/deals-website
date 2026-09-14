// Only fixed enums and numeric durations enter these events. Never pass request
// objects, errors, queries, query hashes, cache keys, IDs, or catalog rows here.
const stages = ['validate','revision','load','cursor_read','query_hash','rank','page','serialize','etag',
  'pointer_read','snapshot_read','snapshot_decode','claim','shared_wait','catalog','prepare','encode',
  'snapshot_write','pointer_write','release'] as const;
const paths = ['memo','join','new_flight','cursor','shared_pointer','shared_wait','fallback','owner','capacity'] as const;
const failures = ['busy','local_capacity','shared_wait_exhausted','owner_expired','unavailable','operation_timeout','revision_timeout','request_timeout',
  'raw_too_large','encoded_too_large','invalid_gzip','size_mismatch'] as const;
export type FeedStage = typeof stages[number];
export type FeedPath = typeof paths[number];
export type FeedFailure = typeof failures[number];
type Scope = 'request'|'prepare';
type Status = 200|304|400|409|499|503|'ok'|'error';
type Event = 'feed_stage_timing'|'feed_prepare_timing'|'feed_request_failed';
type SnapshotStorage='d1-inline'|'d1-parts'|'r2-object';
type Fields = {v:1;scope:Scope;status:Status;totalMs:number;stageMs:Partial<Record<FeedStage,number>>;
  stageCalls:Partial<Record<FeedStage,number>>;path?:FeedPath;failedStage?:FeedStage;code?:FeedFailure;
  busyReason?:'local_capacity'|'shared_wait_exhausted'|'owner_expired';storage?:SnapshotStorage;encodedBytes?:number;rawBytes?:number};
type Options = {now?:()=>number;sample?:()=>number;write?:(event:Event,fields:Fields)=>void};

export interface FeedTiming {
  sync<T>(stage:FeedStage,run:()=>T):T;
  async<T>(stage:FeedStage,run:()=>Promise<T>):Promise<T>;
  path(value:FeedPath):void;
  failure(value:FeedFailure):void;
  storage(value:SnapshotStorage,encodedBytes:number,rawBytes:number):void;
  finish(status:Status):void;
}

/** Wall-clock timing, not CPU time. Nested/overlapping stages must not be summed. */
export function createFeedTiming(scope:Scope,options:Options={}):FeedTiming {
  const now=options.now??(()=>performance.now()),sample=options.sample??Math.random;
  const write=options.write??((event,fields)=>{
    if(event==='feed_request_failed')console.error(event,fields);else console.info(event,fields);
  });
  const start=now(),draw=sample();
  const stageMs:Fields['stageMs']={},stageCalls:Fields['stageCalls']={};
  const active=new Map<object,{stage:FeedStage;began:number}>();
  let done=false,path:FeedPath|undefined,failedStage:FeedStage|undefined,code:FeedFailure|undefined,busyReason:Fields['busyReason'];
  let storage:SnapshotStorage|undefined,encodedBytes:number|undefined,rawBytes:number|undefined;
  function record(stage:FeedStage,began:number,failed:boolean){
    if(done||!stages.includes(stage))return;
    const elapsed=now()-began;
    if(!Number.isFinite(elapsed)||elapsed<0)return;
    stageMs[stage]=(stageMs[stage]??0)+elapsed;
    stageCalls[stage]=(stageCalls[stage]??0)+1;
    if(failed&&!failedStage)failedStage=stage;
  }
  return {
    sync<T>(stage:FeedStage,run:()=>T):T {
      const began=now();let failed=true;
      try{const value=run();failed=false;return value;}finally{record(stage,began,failed);}
    },
    async async<T>(stage:FeedStage,run:()=>Promise<T>):Promise<T> {
      const began=now(),token={};let failed=true;active.set(token,{stage,began});
      try{const value=await run();failed=false;return value;}finally{active.delete(token);record(stage,began,failed);}
    },
    path(value){if(!done&&paths.includes(value))path=value;},
    storage(value,encoded,raw){
      if(done||!['d1-inline','d1-parts','r2-object'].includes(value)||!Number.isSafeInteger(encoded)||encoded<0||encoded>32_100_000||!Number.isSafeInteger(raw)||raw<1||raw>24_000_000)return;
      storage=value;encodedBytes=encoded;rawBytes=raw;
    },
    failure(value){
      if(done||!failures.includes(value))return;
      if(value==='local_capacity'||value==='shared_wait_exhausted'||value==='owner_expired'){code='busy';busyReason=value;}
      else {code=value;busyReason=undefined;}
    },
    finish(status){
      if(done)return;
      for(const {stage,began} of [...active.values()].reverse())record(stage,began,status===503||status==='error');
      active.clear();done=true;
      const elapsed=now()-start;
      const failed=status===503||status==='error';
      // Retain all failures, 1% of ordinary finishes, and 10% at >=2 seconds.
      if(!failed&&!(draw<(elapsed>=2000?0.10:0.01)))return;
      const fields:Fields={v:1,scope,status,totalMs:Math.max(0,Math.round(Number.isFinite(elapsed)?elapsed:0)),
        stageMs:Object.fromEntries(Object.entries(stageMs).map(([key,value])=>[key,Math.round(value)])),stageCalls:{...stageCalls},
        ...(path?{path}:{}),...(failedStage?{failedStage}:{}),...(code?{code}:{}),...(busyReason?{busyReason}:{}),...(storage?{storage,encodedBytes,rawBytes}:{})};
      const event:Event=scope==='prepare'?'feed_prepare_timing':status===503?'feed_request_failed':'feed_stage_timing';
      // A logging failure must never change the endpoint's response or error.
      try{write(event,fields);}catch{}
    },
  };
}
