// Reads retailer data literals only; no JavaScript evaluation or additional requests.
const SCRIPT_PREFIX='(window[Symbol.for("ApolloSSRDataTransport")] ??= []).push({"rehydrate":';
const LIMITS={scripts:32,characters:6_000_000,payloadCharacters:2_000_000,nodes:100_000,depth:128};
function payloadAt(script,start){
 let quoted=false,escaped=false,depth=0;
 for(let i=start;i<script.length&&i-start<LIMITS.payloadCharacters;i++){
  const c=script[i];
  if(quoted){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')quoted=false;continue;}
  if(c==='"')quoted=true;
  else if(c==='{'){if(++depth>LIMITS.depth)return null;}
  else if(c==='}'&&--depth===0)return script.slice(start,i+1);
 }
 return null;
}
function parseLiteral(payload){
 // Apollo emits bare undefined values. Replace that token only outside strings;
 // reject anything else through JSON.parse instead of running the script.
 let quoted=false,escaped=false,result='',lastNonSpace='';
 for(let i=0;i<payload.length;i++){
  const c=payload[i];
  if(!quoted&&payload.startsWith('undefined',i)){
   const next=payload.slice(i+9).match(/^\s*(.)/)?.[1];
   if(![':',',','['].includes(lastNonSpace)||![',',']','}'].includes(next))throw Error('Invalid data literal');
   result+='null';i+=8;lastNonSpace='l';continue;
  }
  result+=c;
  if(quoted){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')quoted=false;}
  else if(c==='"')quoted=true;
  if(!/\s/.test(c))lastNonSpace=c;
 }
 return JSON.parse(result);
}
function sourceImage(value){
 if(typeof value!=='string'||value.length>2048)return null;
 try{const url=new URL(value);return url.origin==='https://pisces.bbystatic.com'&&!url.username&&!url.password&&url.pathname.startsWith('/image2/BestBuy_US/images/products/')?url.href:null;}catch{return null;}
}
export function bestBuyPrimaryImages($,pricedSkuIds){
 const wanted=new Set([...pricedSkuIds].filter(s=>typeof s==='string'&&/^\d+$/.test(s)).slice(0,500));
 const images=new Map(),conflicts=new Set();let scripts=0,characters=0,visited=0;
 if(!wanted.size)return images;
 for(const element of $('script:not([src])').toArray()){
  const script=$(element).text().trimStart();if(!script.startsWith(SCRIPT_PREFIX))continue;
  characters+=script.length;if(++scripts>LIMITS.scripts||characters>LIMITS.characters)return new Map();
  const start=SCRIPT_PREFIX.length;if(script[start]!=='{')continue;
  const payload=payloadAt(script,start);if(!payload)return new Map();
  let data;try{data=parseLiteral(payload);}catch{return new Map();}
  const stack=[[data,0]];
  while(stack.length){
   const [node,depth]=stack.pop();if(++visited>LIMITS.nodes)return new Map();
   if(depth>LIMITS.depth)return new Map();
   if(!node||typeof node!=='object')continue;
   if(node.__typename==='Product'&&wanted.has(node.skuId)){
    const url=sourceImage(node.primaryImage?.href);
    if(url&&!conflicts.has(node.skuId)){
     if(images.has(node.skuId)&&images.get(node.skuId)!==url){images.delete(node.skuId);conflicts.add(node.skuId);}
     else images.set(node.skuId,url);
    }
   }
   for(const child of Object.values(node))if(child&&typeof child==='object')stack.push([child,depth+1]);
  }
 }
 return images;
}
