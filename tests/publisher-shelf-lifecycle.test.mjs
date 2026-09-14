import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import{createRequire}from'node:module';import{fileURLToPath}from'node:url';
const site=process.env.PRICE_DEALS_SITE||fileURLToPath(new URL('..',import.meta.url)),require=createRequire(site+'/package.json'),ts=require('typescript');
const source=fs.readFileSync(site+'/app/publisher-shelf.tsx','utf8'),compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const start=Date.parse('2026-09-13T23:55:00Z'),stamp=ms=>new Date(ms).toISOString();
const row={id:'one',publisher:'DealNews',title:'Current report',url:'https://www.dealnews.com/1.html?iref=rss',retailer:'Target',retailerId:'target',descriptionHtml:'<p>Original conditions</p>',descriptionText:'Original conditions',publishedAt:stamp(start-1000),observedAt:stamp(start),expiresAt:null,validUntil:stamp(start+30000),reportedPriceCents:1200,couponCodes:[],imageUrl:null,category:'Other'};
const data=(patch={})=>({publisher:'DealNews',rows:[row],total:1,totalPages:1,page:1,nextPage:null,stores:[{id:'target',name:'Target',count:1},{id:'rei',name:'REI',count:1}],checkedAt:stamp(start),...patch});
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
function nodes(node){if(!node||typeof node!=='object')return[];return[node,...[node.props?.children].flat(Infinity).flatMap(nodes)];}
function words(node){if(node===null||node===undefined||typeof node==='boolean')return'';if(typeof node!=='object')return String(node);return[node.props?.children].flat(Infinity).map(words).join('');}
function harness(url='https://example.test/coupons',initialProps={}){
 let props=initialProps;
 const slots=[],effects=[],requests=[],timers=new Map(),listeners=new Map();let position=0,dirty=false,tree,mounted=true,nextTimer=0,now=start;
 const react={useState(initial){const key=position++;if(!Object.hasOwn(slots,key))slots[key]=typeof initial==='function'?initial():initial;return[slots[key],value=>{slots[key]=typeof value==='function'?value(slots[key]):value;dirty=true;}];},useEffect(effect,deps){const key=position++,old=slots[key];if(!old||deps.some((v,i)=>v!==old.deps[i])){slots[key]={deps,cleanup:old?.cleanup};effects.push(()=>{old?.cleanup?.();slots[key].cleanup=effect();});}}};
 const jsx=(type,props,key)=>({type,props,key}),document={hidden:false,addEventListener:(key,fn)=>listeners.set(key,fn),removeEventListener:(key,fn)=>{if(listeners.get(key)===fn)listeners.delete(key);}};
 class Clock extends Date{static now(){return now;}}
 const exports={};vm.runInNewContext(compiled,{exports,require:name=>name==='react'?react:name==='react/jsx-runtime'?{jsx,jsxs:jsx,Fragment:'fragment'}:name==='./publisher-offer'?{default:'source-report'}:name==='../lib/publisher-markup'?{publisherUrl:v=>{try{const u=new URL(v);return u.protocol==='https:'&&u.hostname==='www.dealnews.com'&&!u.port&&!u.username&&!u.password?v:null;}catch{return null;}}}:{},URL,URLSearchParams,Date:Clock,Intl,Error,Map,Set,AbortController,document,location:{href:url},
  fetch:(url,options)=>{const result=deferred();requests.push({url,options,...result});return result.promise;},
  setTimeout:(fn,delay)=>{timers.set(++nextTimer,{fn,delay,repeat:false});return nextTimer;},clearTimeout:id=>timers.delete(id),setInterval:(fn,delay)=>{timers.set(++nextTimer,{fn,delay,repeat:true});return nextTimer;},clearInterval:id=>timers.delete(id)});
 function render(){if(!mounted)return tree;let safety=0;do{if(++safety>20)throw Error('Render loop');dirty=false;position=0;tree=exports.default(props);while(effects.length)effects.shift()();}while(dirty);return tree;}
 async function flush(){for(let i=0;i<10;i++)await Promise.resolve();render();}
 function tick(delay){for(const [id,timer]of [...timers])if(timer.delay===delay){if(!timer.repeat)timers.delete(id);timer.fn();}render();}
 render();return{requests,render,flush,setProps(next){props=next;render();},tree:()=>render(),words:()=>words(render()),select:()=>nodes(render()).find(n=>n.type==='select'),options:()=>nodes(render()).filter(n=>n.type==='option').map(n=>({value:n.props.value,text:words(n)})),tick,
  changeStore(value){nodes(render()).find(n=>n.type==='select').props.onChange({target:{value}});render();},changeQuery(value){nodes(render()).find(n=>n.type==='input'&&n.props.placeholder).props.onChange({target:{value}});render();},
  async resolve(index,value){requests[index].resolve({ok:true,json:async()=>value});await flush();},async reject(index){requests[index].reject(Error('offline'));await flush();},
  setNow(value){now=value;tick(1000);},hide(){document.hidden=true;listeners.get('visibilitychange')?.();},show(){document.hidden=false;listeners.get('visibilitychange')?.();render();},unmount(){mounted=false;for(const slot of slots)slot?.cleanup?.();},
 };
}
test('selected store options survive a filter request and its failure',async()=>{
 const h=harness();h.tick(250);await h.resolve(0,data());h.changeStore('target');
 assert.equal(h.select().props.value,'target');assert.ok(h.options().some(o=>o.value==='target'&&o.text.includes('Target')));
 h.tick(250);await h.reject(1);assert.ok(h.options().some(o=>o.value==='target'&&o.text.includes('Target')));assert.match(h.words(),/could not refresh/);
});
test('selected store remains explicit after disappearing from the newest source directory',async()=>{
 const h=harness();h.tick(250);await h.resolve(0,data());h.changeStore('target');h.tick(250);await h.resolve(1,data({rows:[],total:0,stores:[]}));
 assert.equal(h.select().props.value,'target');assert.ok(h.options().some(o=>o.value==='target'&&o.text.includes('Target — no current reports')));
});
test('hyphenated deep-linked store IDs stay selected before data arrives',()=>{
 const h=harness('https://example.test/coupons?store=store-with-hyphen');assert.equal(h.select().props.value,'store-with-hyphen');assert.ok(h.options().some(o=>o.value==='store-with-hyphen'));h.tick(250);assert.match(h.requests[0].url,/store=store-with-hyphen/);
});
test('older response JSON cannot overwrite a newer filter result',async()=>{
 const h=harness();h.tick(250);const late=deferred();h.requests[0].resolve({ok:true,json:()=>late.promise});await h.flush();h.changeQuery('new');h.tick(250);
 await h.resolve(1,data({rows:[{...row,title:'New result'}]}));late.resolve(data({rows:[{...row,title:'Stale result'}]}));await h.flush();assert.match(h.words(),/New result/);assert.doesNotMatch(h.words(),/Stale result/);
});
test('expired reports disappear even when no refresh succeeds',async()=>{
 const h=harness();h.tick(250);await h.resolve(0,data());assert.match(h.words(),/Current report/);h.setNow(start+31000);assert.doesNotMatch(h.words(),/Current report/);assert.match(h.words(),/No current reports/);
});
test('hidden pages do not start polling requests and visibility resumes one request',()=>{
 const h=harness();h.hide();h.tick(250);h.tick(30000);assert.equal(h.requests.length,0);h.show();assert.equal(h.requests.length,1);h.show();assert.equal(h.requests.length,1);
});
test('cleanup aborts pending work and ignores late results',async()=>{
 const h=harness();h.tick(250);h.unmount();assert.equal(h.requests[0].options.signal.aborted,true);await h.resolve(0,data());assert.doesNotMatch(h.words(),/Current report/);
});
test('malformed or unsafe-source payloads become retryable errors instead of rendered reports',async()=>{
 for(const payload of [{},data({rows:[{...row,url:'javascript:alert(1)'}]}),data({stores:[null]}),data({rows:[{...row,retailer:{bad:true}}]}),data({total:{bad:true}}),data({rows:[{...row,couponCodes:[{bad:true}]}]})]){
  const h=harness();h.tick(250);await h.resolve(0,payload);assert.match(h.words(),/could not refresh/);assert.doesNotMatch(h.words(),/Current report/);
 }
});

const request=(id='handoff-1',query='oat milk')=>({id,store:'walmart',query});
const control=(h,predicate)=>nodes(h.tree()).find(predicate);
const params=h=>new URL(h.requests.at(-1).url,'https://example.test').searchParams;
const walmartData=(patch={})=>data({rows:[{...row,retailer:'Walmart',retailerId:'walmart',title:'Walmart milk report'}],stores:[{id:'walmart',name:'Walmart',count:1}],...patch});

test('report handoff resets prior store, code-only filter, page and expanded detail',async()=>{
 const h=harness('https://example.test/coupons?store=target');h.tick(250);await h.resolve(0,data({totalPages:2,nextPage:2}));
 control(h,n=>n.type==='input'&&n.props.type==='checkbox').props.onChange({target:{checked:true}});h.render();h.tick(250);await h.resolve(1,data({totalPages:2,nextPage:2}));
 control(h,n=>n.type==='button'&&words(n)==='Next').props.onClick();h.render();h.tick(250);await h.resolve(2,data({totalPages:2,page:2}));
 control(h,n=>n.type==='button'&&n.props.className==='publisher-expand').props.onClick();h.render();assert(control(h,n=>n.type==='source-report'));
 h.setProps({searchRequest:request()});assert.equal(h.select().props.value,'walmart');assert.equal(control(h,n=>n.type==='input'&&n.props.placeholder).props.value,'oat milk');assert.equal(control(h,n=>n.type==='input'&&n.props.type==='checkbox').props.checked,false);assert.equal(control(h,n=>n.type==='source-report'),undefined);
 h.tick(250);assert.equal(params(h).get('store'),'walmart');assert.equal(params(h).get('q'),'oat milk');assert.equal(params(h).get('codes'),'all');assert.equal(params(h).get('page'),'1');h.unmount();
});

test('initial handoff takes precedence over an unrelated store deep link',()=>{
 const h=harness('https://example.test/coupons?store=target',{searchRequest:request()});h.tick(250);assert.equal(h.select().props.value,'walmart');assert.equal(params(h).get('store'),'walmart');assert.equal(params(h).get('q'),'oat milk');h.unmount();
});

test('report handoff aborts and ignores an older response body after the Walmart results arrive',async()=>{
 const h=harness();h.tick(250);const late=deferred();h.requests[0].resolve({ok:true,json:()=>late.promise});await h.flush();h.setProps({searchRequest:request()});assert.equal(h.requests[0].options.signal.aborted,true);h.tick(250);
 await h.resolve(1,walmartData());late.resolve(data({rows:[{...row,title:'Stale Target report'}]}));await h.flush();assert.match(h.words(),/Walmart milk report/);assert.doesNotMatch(h.words(),/Stale Target report/);assert.equal(h.select().props.value,'walmart');h.unmount();
});

test('shopper filter edits survive parent rerenders after handoff and a new handoff can reset them',()=>{
 const same=request(),h=harness(undefined,{searchRequest:same});h.changeQuery('shoes');h.changeStore('target');control(h,n=>n.type==='input'&&n.props.type==='checkbox').props.onChange({target:{checked:true}});h.render();
 h.setProps({searchRequest:same});h.tick(250);assert.equal(params(h).get('store'),'target');assert.equal(params(h).get('q'),'shoes');assert.equal(params(h).get('codes'),'yes');
 h.setProps({searchRequest:request('handoff-2','coffee')});h.tick(250);assert.equal(params(h).get('store'),'walmart');assert.equal(params(h).get('q'),'coffee');assert.equal(params(h).get('codes'),'all');assert.equal(params(h).get('page'),'1');h.unmount();
});

test('a newer handoff wins when an earlier handoff response arrives last',async()=>{
 const h=harness(undefined,{searchRequest:request('first','milk')});h.tick(250);h.setProps({searchRequest:request('second','eggs')});h.tick(250);
 await h.resolve(1,walmartData({rows:[{...row,retailer:'Walmart',retailerId:'walmart',title:'New egg report'}]}));await h.resolve(0,walmartData({rows:[{...row,retailer:'Walmart',retailerId:'walmart',title:'Old milk report'}]}));
 assert.match(h.words(),/New egg report/);assert.doesNotMatch(h.words(),/Old milk report/);assert.equal(control(h,n=>n.type==='input'&&n.props.placeholder).props.value,'eggs');h.unmount();
});
