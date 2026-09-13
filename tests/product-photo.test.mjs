import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const site=process.env.SITE_DIR||process.cwd();
const require=createRequire(path.join(site,'package.json'));
const ts=require('typescript');
const {reactHarness,jsxRuntime}=await import(pathToFileURL(path.join(site,'tests/v25-ux-harness.mjs')));
const raw=fs.readFileSync(path.join(site,'app/product-photo.tsx'),'utf8');
const code=ts.transpileModule(raw+'\nexport {PhotoAttempt};',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
function fixture(patch={}){
  const h=reactHarness(),exports={};
  new Function('exports','require',code)(exports,key=>{if(key==='react/jsx-runtime')return jsxRuntime;if(key==='react')return h.react;throw Error(key);});
  const props={title:'Synthetic observed item',candidates:['https://example.test/a.jpg','https://example.test/b.jpg'],children:'No photo',eager:false,...patch};
  const render=()=>h.render(()=>exports.PhotoAttempt(props));
  return {h,render,exports,props};
}
test('photo failures recover without stale events skipping valid fallbacks',()=>{
const a=fixture();
const first=a.render();first.props.onError();
const second=a.render();first.props.onError();
const afterStale=a.render();
assert.equal(second.props.src,'https://example.test/b.jpg');
assert.equal(afterStale.props.src,second.props.src);
second.props.onError();assert.equal(a.render().props.children,'No photo');
const b=fixture();const initial=b.render();initial.props.onLoad({currentTarget:{naturalWidth:1,naturalHeight:1}});assert.equal(b.render().props.src,'https://example.test/b.jpg');
const c=fixture();const photo=c.render();photo.props.onLoad({currentTarget:{naturalWidth:1600,naturalHeight:900}});assert.equal(c.render().props.src,'https://example.test/a.jpg');
assert.equal(photo.props.loading,'lazy');assert.equal(fixture({eager:true}).render().props.loading,'eager');
const wrapper=c.exports.ProductPhoto(c.props),replacement=c.exports.ProductPhoto({...c.props,candidates:['https://example.test/new.jpg']});assert.notEqual(wrapper.key,replacement.key);
assert.equal(fixture({candidates:[]}).render().props.children,'No photo');
});
