import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL,fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {load,read,transpile} from './plain-cart-harness.mjs';
const parser=load('lib/shopping-list-import.ts');
const compiled=transpile(read('app/cart-import.tsx'))+'\nexports.__Form=ShoppingListForm;';
const gate=()=>{let resolve;const promise=new Promise(yes=>resolve=yes);return {promise,resolve};};
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const bytes=text=>new TextEncoder().encode(text).buffer;
const text='Name,Unit price,Qty\nApple,1.25,2';
const find=(node,predicate)=>{if(!node||typeof node!=='object')return null;if(predicate(node))return node;const children=node.props?.children;for(const child of Array.isArray(children)?children:[children]){if(Array.isArray(child)){for(const entry of child){const result=find(entry,predicate);if(result)return result;}}else {const result=find(child,predicate);if(result)return result;}}return null;};
function harness(){
 const slots=[],refs=[],cleanups=[];let si=0,ri=0,ei=0;const mountedEffects=new Set();let changed=0,closed=0;
 const calls=[],props={existingLines:0,existingUnits:0,onImport:(...args)=>calls.push(args),onClose:()=>closed++};
 const react={useState(initial){const index=si++;if(!(index in slots))slots[index]=initial;return [slots[index],value=>{slots[index]=typeof value==='function'?value(slots[index]):value;changed++;}];},useRef(value){const index=ri++;return refs[index]??(refs[index]={current:value});},useMemo:fn=>fn(),useEffect:fn=>{const index=ei++;if(!mountedEffects.has(index)){mountedEffects.add(index);cleanups.push(fn());}}};
 const exports={};vm.runInNewContext(compiled,{exports,require:key=>key==='react'?react:key==='react/jsx-runtime'?{jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})}:key==='lucide-react'?new Proxy({},{get:(_,name)=>name}):key==='../lib/shopping-list-import'?parser:key==='./cart-import.css'?{}:(()=>{throw Error(key);})(),TextDecoder,TextEncoder,Intl,Error,requestAnimationFrame:fn=>{fn();return 1;}});
 const render=()=>{si=0;ri=0;ei=0;return exports.__Form(props);};
 const control=predicate=>find(render(),predicate);
 return {props,calls,get closed(){return closed;},get changed(){return changed;},render,control,
  read(file){control(n=>n.type==='input'&&n.props.type==='file').props.onChange({target:{files:[file],value:'filename'}});},
  type(value){control(n=>n.type==='textarea').props.onChange({target:{value}});},
  preview(){render().props.onSubmit({preventDefault(){}});},
  unmount(){for(const cleanup of cleanups)cleanup?.();}};
}

test('uploaded Name-only CSV and Name/Qty TSV preview and commit without price fields',async()=>{
 for(const [name,body,delimiter] of [['list.csv','Name\nMilk\nEggs','auto'],['list.tsv','Name\tQty\nMilk\t3','\t']]){
  const h=harness();h.read({name,size:body.length,arrayBuffer:()=>Promise.resolve(bytes(body))});await settle();h.preview();
  assert.equal(h.control(n=>n.type==='h3'&&n.props.id==='wcp-import-preview-title').props.children,'Ready to review');
  const add=h.control(n=>n.type==='button'&&n.props.onClick&&n.props.children?.some?.(c=>typeof c==='string'&&c.includes('Add ')));assert(add);add.props.onClick();
  assert.equal(h.calls.length,1);assert.equal(h.calls[0][0],body);assert.equal(h.calls[0][1],delimiter);assert.equal(h.closed,1);h.unmount();
 }
});

test('manual edits supersede a pending file read without old text overwriting them',async()=>{
 const h=harness(),pending=gate();h.read({name:'a.csv',size:100,arrayBuffer:()=>pending.promise});h.type(text);pending.resolve(bytes('Name,Unit price,Qty\nOld file,9,1'));await settle();
 assert.equal(h.control(n=>n.type==='textarea').props.value,text);h.unmount();
});

test('replacement file read wins even when the older file resolves later',async()=>{
 const h=harness(),first=gate(),second=gate();h.read({name:'a.csv',size:100,arrayBuffer:()=>first.promise});h.read({name:'b.csv',size:100,arrayBuffer:()=>second.promise});
 second.resolve(bytes(text));await settle();first.resolve(bytes('Name,Unit price,Qty\nOld file,9,1'));await settle();assert.equal(h.control(n=>n.type==='textarea').props.value,text);h.unmount();
});

test('unmount invalidates late file resolution without state updates',async()=>{
 const h=harness(),pending=gate();h.read({name:'a.csv',size:100,arrayBuffer:()=>pending.promise});h.unmount();const before=h.changed;pending.resolve(bytes(text));await settle();assert.equal(h.changed,before);
});

test('preview is invalidated by edits and rechecks changed basket capacity',()=>{
 const h=harness();h.type(text);h.preview();assert(h.control(n=>n.type==='button'&&n.props.onClick&&n.props.children?.some?.(c=>typeof c==='string'&&c.includes('Add '))));
 h.props.existingUnits=500;assert.equal(h.control(n=>n.type==='h3'&&n.props.id==='wcp-import-preview-title').props.children,'Fix the list before adding');
 h.type('Name,Unit price,Qty\nBanana,1,1');assert.equal(h.control(n=>n.type==='section'&&n.props.className==='wcp-import-preview'),null);h.unmount();
});

test('invalid file clears earlier valid text and does not read or import it',()=>{
 const h=harness();h.type(text);h.preview();let reads=0;h.read({name:'too-big.csv',size:128001,arrayBuffer:()=>{reads++;return Promise.resolve(bytes(text));}});
 assert.equal(reads,0);assert.equal(h.control(n=>n.type==='textarea').props.value,'');assert(h.control(n=>n.props?.role==='alert'));assert.equal(h.calls.length,0);h.unmount();
});

test('parent commit error stays visible without closing the import form',()=>{
 const h=harness();h.props.onImport=()=>{throw Error('Basket filled before commit');};h.type(text);h.preview();const add=h.control(n=>n.type==='button'&&n.props.onClick&&n.props.children?.some?.(c=>typeof c==='string'&&c.includes('Add ')));assert(add);add.props.onClick();
 assert.equal(h.closed,0);assert.equal(h.control(n=>n.props?.role==='alert').props.children,'Basket filled before commit');h.unmount();
});

test('oversized ASCII paste clears an earlier valid preview rather than importing its truncated prefix',()=>{
 const h=harness();h.type(text);h.preview();assert(h.control(n=>n.props?.className==='wcp-import-preview'));
 const tooLarge=text+'\n'+' '.repeat(parser.IMPORT_LIMITS.maxBytes-text.length)+'Additional item,9,1';
 assert(tooLarge.length>parser.IMPORT_LIMITS.maxBytes);
 h.type(tooLarge);
 assert.equal(h.control(n=>n.type==='textarea').props.value,'');assert.equal(h.control(n=>n.props?.className==='wcp-import-preview'),null);
 assert.match(h.control(n=>n.props?.role==='alert').props.children,/Nothing was kept or added/);assert.equal(h.calls.length,0);
 assert.equal(h.control(n=>n.type==='button'&&n.props.type==='submit').props.disabled,true);h.unmount();
});

test('oversized Unicode paste is rejected by UTF-8 bytes even below the UTF-16 character limit',()=>{
 for(const tooLarge of ['é'.repeat(64001),'界'.repeat(42667),'🙂'.repeat(32001)]){
  const h=harness();h.type(text);h.preview();assert(tooLarge.length<parser.IMPORT_LIMITS.maxBytes);assert(new TextEncoder().encode(tooLarge).byteLength>parser.IMPORT_LIMITS.maxBytes);
  h.type(tooLarge);assert.equal(h.control(n=>n.type==='textarea').props.value,'');assert.equal(h.control(n=>n.props?.className==='wcp-import-preview'),null);
  assert.match(h.control(n=>n.props?.role==='alert').props.children,/exceeds/);assert.equal(h.calls.length,0);h.unmount();
 }
});

test('exact byte-limit ASCII and Unicode values are retained without character truncation',()=>{
 for(const atLimit of ['A'.repeat(128000),'é'.repeat(64000),'🙂'.repeat(32000)]){
  const h=harness();assert.equal(new TextEncoder().encode(atLimit).byteLength,parser.IMPORT_LIMITS.maxBytes);
  h.type(atLimit);assert.equal(h.control(n=>n.type==='textarea').props.value,atLimit);assert.equal(h.control(n=>n.props?.role==='alert'),null);
  assert.equal(h.control(n=>n.type==='textarea').props.maxLength,undefined);assert.equal(h.calls.length,0);h.unmount();
 }
});

test('oversize paste invalidates a pending file read and later smaller input restores normal preview',async()=>{
 const h=harness(),pending=gate();h.read({name:'pending.csv',size:100,arrayBuffer:()=>pending.promise});h.type('é'.repeat(64001));
 pending.resolve(bytes('Name,Unit price,Qty\nOld file,9,1'));await settle();assert.equal(h.control(n=>n.type==='textarea').props.value,'');assert(h.control(n=>n.props?.role==='alert'));
 h.type(text);assert.equal(h.control(n=>n.props?.role==='alert'),null);h.preview();assert.equal(h.control(n=>n.type==='h3'&&n.props.id==='wcp-import-preview-title').props.children,'Ready to review');assert.equal(h.calls.length,0);h.unmount();
});

test('plain text is the default and its preview and commit require no headers or prices',()=>{
 const h=harness();assert.equal(h.control(n=>n.type==='select').props.value,'lines');h.type('Milk\nEggs\nBread');h.preview();const heading=h.control(n=>n.props?.id==='wcp-import-preview-title');assert.equal(heading.props.children,'Ready to review');const add=h.control(n=>n.type==='button'&&n.props.onClick&&n.props.children?.some?.(c=>typeof c==='string'&&c.includes('Add ')));assert(add);add.props.onClick();assert.deepEqual(h.calls,[['Milk\nEggs\nBread','lines']]);assert.equal(h.closed,1);h.unmount();
});
test('plain TXT upload can preview immediately while CSV and TSV preserve structured import',async()=>{
 for(const [name,body,format,count] of [['groceries.txt','Milk\nEggs','lines',2],['groceries.csv','Name,Unit price,Qty\nMilk,,2','auto',1],['groceries.tsv','Name\tUnit price\tQty\nMilk\t\t2','\t',1]]){
  const h=harness();h.read({name,size:100,arrayBuffer:async()=>bytes(body)});await settle();assert.equal(h.control(n=>n.type==='select').props.value,format);h.preview();const add=h.control(n=>n.type==='button'&&n.props.onClick&&n.props.children?.some?.(c=>typeof c==='string'&&c.includes('Add ')));assert(add,name);add.props.onClick();assert.equal(h.calls[0][1],format);assert.equal(parser.parseShoppingList(h.calls[0][0],{delimiter:format}).rows.length,count);h.unmount();
 }
});
test('manual text editing invalidates a pending CSV read before it can change the selected format',async()=>{
 const h=harness(),pending=gate();h.read({name:'prices.csv',size:100,arrayBuffer:()=>pending.promise});h.type('Milk\nEggs');pending.resolve(bytes(text));await settle();assert.equal(h.control(n=>n.type==='select').props.value,'lines');assert.equal(h.control(n=>n.type==='textarea').props.value,'Milk\nEggs');h.unmount();
});

test('uploading TXT after CSV resets format to a plain list and previews without headers',async()=>{
 const h=harness();h.read({name:'before.csv',size:100,arrayBuffer:async()=>bytes(text)});await settle();assert.equal(h.control(n=>n.type==='select').props.value,'auto');h.read({name:'after.txt',size:100,arrayBuffer:async()=>bytes('Milk\nEggs')});await settle();assert.equal(h.control(n=>n.type==='select').props.value,'lines');h.preview();assert.equal(h.control(n=>n.props?.id==='wcp-import-preview-title').props.children,'Ready to review');h.unmount();
});
