import {runFeedModule} from './feed-module-harness.mjs';
import * as feedObject from '../lib/feed-object.ts';
import {feedTiming} from './feed-timing-harness.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

test('a stale pointer read cannot duplicate the completed shared catalog build',{timeout:2000},async()=>{
  const source=await readFile(new URL('../lib/feed.ts',import.meta.url),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
  const started=deferred(),secondRead=deferred(),released=deferred();
  const records=new Map();let owner=null,builds=0,pointerReads=0;const now=Date.now();
  const stubs={
    './scanner':{revision:async()=> 'initial',scan:async()=>{},catalog:async()=>{
      builds++;if(builds===1){started.resolve();await secondRead.promise;}
      return {deals:[{id:'one',validUntil:now+120000}],scanning:true};
    }},
    './storage':{
      claim:async(_key,next)=>{if(owner)return false;owner=next;return true;},
      release:async(_key,previous)=>{assert.equal(owner,previous);owner=null;released.resolve();},
      getRecord:async key=>{const value=records.get(key)||null;if(key.includes(':latest:')){
        pointerReads++;if(pointerReads===3){secondRead.resolve();await released.promise;}
      }return value;},
      putRecord:async(key,_kind,value)=>{records.set(key,value);},
    },
    './security':{digest:async()=> 'abcdef'.repeat(11)},
    './coupons':{bestCouponPlan:()=>null},'./stores':{retailerDirectory:[],nearbyBrands:[]},'./catalog':{categoryIds:[]},
    './feed-query':{cursorSnapshotId:()=>'',createFeedEngine:()=>({
      queryFromParams:()=>({query:{},limit:24,cursor:null}),
      prepareCatalog:(_data,options)=>({rows:[],expiresAt:now+120000,revision:options.revision}),
      createQuerySnapshot:(prepared,_query,{id})=>({prepared,id}),page:value=>({ok:true,id:value.id}),
    })},
    './feed-codec':{encodeSnapshot:async value=>value,decodeSnapshot:async value=>value},
    'next/server':{after:()=>{}},
  };
  const instance=()=>{
    const exported={};
    runFeedModule(compiled,{exports:exported,require:key=>{if(key==='./feed-object')return feedObject;if(key==='./feed-timing'||key==='../../../lib/feed-timing')return feedTiming;if(key==='cloudflare:workers')return {waitUntil:()=>{}};if(!(key in stubs))throw Error(key);return stubs[key];},crypto,AbortController,Date,Map,Set,URLSearchParams,setTimeout,clearTimeout});
    return exported;
  };
  const first=instance(),second=instance();
  const a=first.feed(new URLSearchParams());await started.promise;
  const b=second.feed(new URLSearchParams());const output=await Promise.all([a,b]);
  assert.equal(builds,1);assert.equal(output[0].id,output[1].id);
});
