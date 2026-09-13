import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
export const site=process.env.SITE_DIR||path.resolve(here,'..');
const defaultCandidate=path.join(here,'candidate');
export const candidate=process.env.CANDIDATE_DIR||(fs.existsSync(defaultCandidate)?defaultCandidate:null);
const require=createRequire(path.join(site,'package.json')),ts=require('typescript');
export const read=relative=>fs.readFileSync(candidate&&fs.existsSync(path.join(candidate,relative))?path.join(candidate,relative):path.join(site,relative),'utf8');
export const transpile=(source,fileName='component.tsx')=>ts.transpileModule(source,{fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
export function moduleLoader(overrides={},globals={}){
 const cache=new Map();
 const load=relative=>{
  relative=relative.replaceAll('\\','/');if(!/\.[cm]?[jt]sx?$/.test(relative)){const variants=[relative+'.ts',relative+'.tsx',relative+'.js'];relative=variants.find(f=>(candidate&&fs.existsSync(path.join(candidate,f)))||fs.existsSync(path.join(site,f)))||relative;}
  if(cache.has(relative))return cache.get(relative);const output={};cache.set(relative,output);
  const localRequire=id=>{if(Object.hasOwn(overrides,id))return overrides[id];if(id.endsWith('.css'))return {};if(id.startsWith('.'))return load(path.posix.normalize(path.posix.join(path.posix.dirname(relative),id)));return require(id);};
  Function('require','exports',...Object.keys(globals),transpile(read(relative),relative))(localRequire,output,...Object.values(globals));return output;
 };
 return load;
}
export const load=moduleLoader();

