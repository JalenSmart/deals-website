import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {runFeedModule} from './feed-module-harness.mjs';
import {createRequire} from 'node:module';
export const site=process.env.PRICE_DEALS_SITE||process.cwd();
const require=createRequire(path.join(site,'package.json')),ts=require('typescript');
const shoppingFacets=await import('../lib/shopping-facets.ts'),shoppingFilters=await import('../lib/shopping-filters.ts');
const sharedModules={'./publisher-offer':{default:'PublisherOfferBlock',PublisherAttribution:'PublisherAttribution'},'./publisher-shelf':{default:'PublisherShelf'},'./dealnews-merchants.json':{default:JSON.parse(fs.readFileSync(path.join(site,'lib/dealnews-merchants.json'),'utf8'))},'./shopping-facets':shoppingFacets,'../lib/shopping-facets':shoppingFacets,'./shopping-filters':shoppingFilters,'../lib/shopping-filters':shoppingFilters};
export const jsx=(type,props,key)=>({type,props:props||{},key});
Object.assign(sharedModules,{'./penny-section':{default:'PennySection'},'./use-official-discoveries':{useOfficialDiscoveries:()=>({data:null,error:'',loading:false,retry(){}})},'./official-coupon-shelf':{default:'OfficialCouponShelf'}});
export const jsxRuntime={jsx,jsxs:jsx,Fragment:'Fragment'};
export function compile(relative,dependencies={},globals={}){
  const source=fs.readFileSync(path.join(site,relative),'utf8');
  const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const exports={};
  const normalized=relative.replaceAll('\\','/');
  const execute=normalized==='lib/feed.ts'||normalized==='app/api/feed/route.ts'?runFeedModule:vm.runInNewContext;
  execute(code,{exports,require:key=>{
    if(key==='react/jsx-runtime')return jsxRuntime;
    if(Object.hasOwn(dependencies,key))return dependencies[key];
    if(Object.hasOwn(sharedModules,key))return sharedModules[key];
    throw Error(`Unstubbed import ${relative}: ${key}`);
  },URL,URLSearchParams,AbortController,Error,Date,console,...globals},{filename:relative});
  return exports;
}
export function reactHarness(){
  const slots=[],effects=[];let cursor=0,dirty=true,renderFn,view,unmounted=false,writesAfterUnmount=0;
  const changed=(old,deps)=>!old||!deps||deps.some((value,index)=>!Object.is(value,old.deps[index]));
  const react={
    useState(initial){const at=cursor++;if(!Object.hasOwn(slots,at))slots[at]={value:typeof initial==='function'?initial():initial};return[slots[at].value,next=>{if(unmounted)writesAfterUnmount++;const value=typeof next==='function'?next(slots[at].value):next;if(!Object.is(value,slots[at].value)){slots[at].value=value;dirty=true;}}];},
    useRef(initial){const at=cursor++;if(!slots[at])slots[at]={current:initial};return slots[at];},
    useMemo(fn,deps){const at=cursor++,old=slots[at];if(changed(old,deps))slots[at]={value:fn(),deps};return slots[at].value;},
    useCallback(fn,deps){return react.useMemo(()=>fn,deps);},
    useEffect(fn,deps){const at=cursor++,old=slots[at];if(changed(old,deps))effects.push(()=>{old?.cleanup?.();slots[at]={deps,cleanup:fn()};});},
  };
  react.useLayoutEffect=react.useEffect;
  function render(fn=renderFn){if(unmounted)throw Error('Rendered unmounted harness');renderFn=fn;let loops=0;do{if(++loops>30)throw Error('Effect/render loop');cursor=0;dirty=false;view=renderFn();while(effects.length)effects.shift()();}while(dirty);return view;}
  async function settle(){for(let i=0;i<20;i++)await Promise.resolve();if(!unmounted)render();return view;}
  return{react,render,settle,get view(){return view;},get writesAfterUnmount(){return writesAfterUnmount;},unmount(){unmounted=true;for(const slot of slots)slot?.cleanup?.();}};
}
export function fakeClock(){
  let now=0,id=0;const timers=new Map();
  const schedule=(callback,delay,interval)=>{const key=++id;timers.set(key,{callback,at:now+delay,interval});return key;};
  const globals={setTimeout:(callback,delay=0)=>schedule(callback,delay,0),clearTimeout:key=>timers.delete(key),setInterval:(callback,delay)=>schedule(callback,delay,delay),clearInterval:key=>timers.delete(key)};
  return{globals,timers,get now(){return now;},async advance(ms,settle=async()=>{}){const target=now+ms;let count=0;while(true){const next=[...timers].filter(([,t])=>t.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;if(++count>100)throw Error('Timer loop');const[key,timer]=next;now=timer.at;if(timer.interval)timer.at+=timer.interval;else timers.delete(key);timer.callback();await settle();}now=target;await settle();}};
}
export function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};}
export function response(status=200,body={deal:{id:'amazon:A'}},etag=''){
  return{status,ok:status>=200&&status<300,headers:{get:key=>key.toLowerCase()==='etag'?etag:null},json:()=>Promise.resolve(body)};
}
export function* nodes(value){if(Array.isArray(value)){for(const child of value)yield* nodes(child);}else if(value&&typeof value==='object'){yield value;yield* nodes(value.props?.children);}}
export function textOf(value){if(Array.isArray(value))return value.map(textOf).join('');if(value===null||value===undefined||typeof value==='boolean')return'';if(typeof value==='object')return textOf(value.props?.children);return String(value);}
export const find=(tree,predicate)=>[...nodes(tree)].find(predicate);
export function browser(start='https://example.test/'){
  const listeners=new Map(),writes=[],scrolls=[],location={href:start,get search(){return new URL(this.href).search;}};
  const add=(event,callback)=>{if(!listeners.has(event))listeners.set(event,new Set());listeners.get(event).add(callback);};
  const remove=(event,callback)=>listeners.get(event)?.delete(callback);
  return{location,writes,scrolls,globals:{location,history:{state:{framework:'preserved'},replaceState(state,_title,url){location.href=String(url);writes.push({state,url:String(url)});}},window:{addEventListener:add,removeEventListener:remove,scrollY:0,scrollTo:options=>scrolls.push(options),scrollBy(){}},document:{hidden:false,documentElement:{dataset:{}},addEventListener:add,removeEventListener:remove,querySelectorAll:()=>[]},localStorage:{getItem:()=>null,setItem(){}},innerHeight:800}};
}
