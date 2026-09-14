import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as feedObject from '../lib/feed-object.ts';

const lifecycleCode=ts.transpileModule(readFileSync(new URL('../lib/feed-lifecycle.ts',import.meta.url),'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText;

// Run the actual lifecycle against each existing test's clock and timers.
export function runFeedModule(code,context,options){
  const globals={Date,AbortController,setTimeout,clearTimeout,...context};
  const lifecycle={};
  vm.runInNewContext(lifecycleCode,{...globals,exports:lifecycle});
  const require=key=>{
    if(key.endsWith('/feed-lifecycle'))return lifecycle;
    if(key==='./feed-object'){try{return context.require(key);}catch{return feedObject;}}
    if(key==='cloudflare:workers'){
      try{return context.require(key);}catch{return{waitUntil:promise=>{void promise.catch(()=>{});}};}
    }
    const value=context.require(key);
    if(key==='./storage'&&!value.publishFeedPointer)return{...value,publishFeedPointer:async({pointerKey,id,expiresAt,deadlineAt})=>{
      // Legacy storage stubs model a write acknowledgement. The new SQL gate
      // itself is exercised separately with real SQLite, including delayed admission.
      if(globals.Date.now()>=deadlineAt||globals.Date.now()>=expiresAt)return false;
      await value.putRecord(pointerKey,'feed-pointer',{id,expiresAt},expiresAt);return true;
    }};
    return value;
  };
  return vm.runInNewContext(code,{...globals,require},options);
}
