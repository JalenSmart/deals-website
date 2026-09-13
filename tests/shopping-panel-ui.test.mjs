import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const site=process.env.SITE_DIR||path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const require=createRequire(path.join(site,'package.json')),ts=require('typescript');
const load=p=>import(pathToFileURL(path.join(site,p)));
const facets=await load('lib/shopping-facets.ts'),filters=await load('lib/shopping-filters.ts');
const {jsxRuntime,textOf,nodes,find}=await load('tests/v25-ux-harness.mjs');
const exports={},code=ts.transpileModule(fs.readFileSync(path.join(site,'app/shopping-filter-panel.tsx'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
new Function('exports','require',code)(exports,key=>{
  if(key==='react/jsx-runtime')return jsxRuntime;
  if(key==='lucide-react')return{ChevronDown:'svg'};
  if(key==='../lib/shopping-facets')return facets;
  if(key==='../lib/shopping-filters')return filters;
  throw Error(`Unstubbed module: ${key}`);
});
const {ShoppingFilterPanel,ProductShoppingDetails}=exports;
const panel=(category='all',chosen={},onChange=()=>{})=>ShoppingFilterPanel({category,filters:chosen,onChange});
const group=(tree,name)=>find(tree,n=>n.type==='details'&&find(n,x=>x.type==='legend'&&textOf(x)===name));
const choice=(tree,label)=>find(tree,n=>n.type==='label'&&textOf(n)===label);

test('Groups use native disclosures, labelled fieldsets and associated checkboxes',()=>{
  const tree=panel();const groups=[...nodes(tree)].filter(n=>n.type==='details');assert.equal(groups.length,4);
  for(const g of groups){assert.ok(find(g,n=>n.type==='summary'));assert.ok(find(g,n=>n.type==='legend'&&textOf(n)));
    const labels=[...nodes(g)].filter(n=>n.type==='label');assert.ok(labels.length);
    for(const label of labels){assert.ok(textOf(label));assert.equal(find(label,n=>n.type==='input')?.props.type,'checkbox');}
  }
});
test('Native disclosure name keeps only one shopping group open',()=>{
  const groups=[...nodes(panel())].filter(n=>n.type==='details'),names=groups.map(g=>g.props.name);
  assert.ok(names.every(name=>typeof name==='string'&&name.length>0));assert.equal(new Set(names).size,1);
});
test('Escape closes an open group and restores its summary focus without clearing choices',()=>{
  const calls=[],tree=panel('clothing',{clothingSize:['m']},(...args)=>calls.push(args)),size=group(tree,'Clothing size');
  assert.equal(typeof size.props.onKeyDown,'function');
  let focused=0,prevented=0,stopped=0;
  const details={open:true,querySelector:selector=>{assert.equal(selector,'summary');return{focus:()=>focused++};}};
  size.props.onKeyDown({key:'Escape',currentTarget:details,preventDefault:()=>prevented++,stopPropagation:()=>stopped++});
  assert.equal(details.open,false);assert.equal(focused,1);assert.equal(prevented,1);assert.equal(stopped,1);assert.deepEqual(calls,[]);
});
test('Escape on a closed group leaves page-level dismissal available',()=>{
  const size=group(panel('clothing'),'Clothing size');assert.equal(typeof size.props.onKeyDown,'function');let intercepted=0;
  size.props.onKeyDown({key:'Escape',currentTarget:{open:false,querySelector:()=>({focus:()=>intercepted++})},preventDefault:()=>intercepted++,stopPropagation:()=>intercepted++});assert.equal(intercepted,0);
});
test('Other keyboard events retain native disclosure and checkbox behavior',()=>{
  const size=group(panel('clothing'),'Clothing size');assert.equal(typeof size.props.onKeyDown,'function');let intercepted=0;
  for(const key of ['Enter',' ','Tab','ArrowDown'])size.props.onKeyDown({key,currentTarget:{open:true,querySelector:()=>({focus:()=>intercepted++})},preventDefault:()=>intercepted++,stopPropagation:()=>intercepted++});assert.equal(intercepted,0);
});
test('Changing one choice retains the other choices without mutating frozen input',()=>{
  const chosen=Object.freeze({clothingSize:Object.freeze(['s','m']),audience:Object.freeze(['women'])}),calls=[];
  let tree=panel('clothing',chosen,(...args)=>calls.push(args));
  find(choice(group(tree,'Clothing size'),'S'),n=>n.type==='input').props.onChange({target:{checked:false}});
  assert.deepEqual(calls[0],['clothingSize',['m']]);assert.deepEqual(chosen.clothingSize,['s','m']);
  find(choice(group(tree,'Clothing size'),'XL'),n=>n.type==='input').props.onChange({target:{checked:true}});
  assert.deepEqual(calls[1],['clothingSize',['s','m','xl']]);assert.deepEqual(chosen.audience,['women']);
});
test('Clear control targets only its group and is not a form submit',()=>{
  const calls=[],tree=panel('clothing',{clothingSize:['m'],audience:['men']},(...args)=>calls.push(args));
  const clear=find(group(tree,'Clothing size'),n=>n.type==='button');assert.equal(clear.props.type,'button');clear.props.onClick();assert.deepEqual(calls,[['clothingSize',[]]]);
});
test('Selected age remains removable even outside the default age categories',()=>{
  const tree=panel('clothing',{ageRange:['2-4y']});const age=group(tree,'Age range');assert.ok(age);assert.equal(find(choice(age,'2–4 years'),n=>n.type==='input').props.checked,true);assert.ok(find(age,n=>n.type==='button'));
});
test('A selected type outside suggested category choices remains visible',()=>{
  const tree=panel('clothing',{productType:['diapers']});const diaper=choice(group(tree,'Product type'),'Diapers & changing');assert.ok(diaper);assert.equal(find(diaper,n=>n.type==='input').props.checked,true);
});
test('One selected choice has its readable label and several choices have a count',()=>{
  const one=group(panel('clothing',{clothingSize:['xs']}),'Clothing size'),multiple=group(panel('clothing',{clothingSize:['s','m']}),'Clothing size');
  assert.match(textOf(find(one,n=>n.type==='summary')),/XS/);assert.match(textOf(find(multiple,n=>n.type==='summary')),/2 selected/);
});
test('Actual age evidence is preserved without widening the claimed range',()=>{
  const tree=ProductShoppingDetails({deal:{title:'Building Blocks Toy for Ages 4-12 years',category:'toys'}}),text=textOf(tree);
  assert.match(text,/4[–-]12 years/i);assert.ok(!text.includes('2–4 years'),text);assert.ok(!text.includes('5–7 years'),text);
});
test('One source age range repeated across filter buckets displays once',()=>{
  const text=textOf(ProductShoppingDetails({deal:{title:'Building Blocks Toy for Ages 4-12 years',category:'toys'}}));
  assert.equal((text.match(/4[–-]12 years/gi)||[]).length,1);
});
test('Unknown size and age produce no inferred detail block',()=>{assert.equal(ProductShoppingDetails({deal:{title:'Cotton T-Shirt',category:'clothing'}}),null);});
test('Exact adult XS and baby month evidence remain useful detail text',()=>{
  assert.match(textOf(ProductShoppingDetails({deal:{title:"Women's Cotton Shirt (XS)",category:'clothing'}})),/XS/);
  const text=textOf(ProductShoppingDetails({deal:{title:'Baby Pajamas 18-24 Months',category:'kids'}}));assert.match(text,/18[–-]24 Months/i);assert.ok(!text.includes('12–24 months'),text);
});
test('Return and warranty durations do not create shopper age details',()=>{
  assert.equal(ProductShoppingDetails({deal:{title:'Baby Monitor',category:'kids',note:'Covered for 3 years by warranty.'}}),null);
  assert.equal(ProductShoppingDetails({deal:{title:'Infant sleeper',category:'kids',note:'Used for 6 months. Returned in good condition.'}}),null);
});
