import {parseDocument} from 'htmlparser2';

export type PublisherOffer={publisher:'DealNews';title:string;url:string;descriptionHtml:string;publishedAt:string;observedAt:string;expiresAt:string|null};
export type PublisherNode={type:'text';text:string}|{type:'element';tag:string;attributes:Record<string,string>;children:PublisherNode[]};
const tags=new Set(['a','b','strong','em','i','u','s','del','p','div','span','ul','ol','li','br','img','h2','h3','h4','blockquote','small','hr','sup','sub']);
const attributes=new Set(['href','src','alt','title','class','style','width','height','target','rel']);
export function publisherUrl(value:unknown):string|null{
 if(typeof value!=='string'||value.length>2500||/[\s\\]/.test(value))return null;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['www.dealnews.com','dealnews.com','d.dlnws.com'].includes(u.hostname)?value:null;}catch{return null;}
}
export function publisherMarkup(html:unknown):PublisherNode[]|null{
 if(typeof html!=='string'||!html||html.length>100000||/<!DOCTYPE|<!ENTITY/i.test(html))return null;
 try{
  let count=0;
  const visit=(node:any,depth:number):PublisherNode|null=>{
   if(++count>2000||depth>24)throw Error('Publisher content exceeds bounds');
   if(node.type==='text')return {type:'text',text:node.data};
   if(node.type==='comment')return null;
   if(node.type!=='tag'||!tags.has(node.name))throw Error('Unsupported publisher markup');
   const result:Record<string,string>={};
   for(const [name,value] of Object.entries(node.attribs||{}) as [string,string][]){
    if(!attributes.has(name))throw Error('Unsupported publisher attribute');
    if(name==='href'||name==='src'){
     if((name==='href'&&node.name!=='a')||(name==='src'&&node.name!=='img')||!publisherUrl(value))throw Error('Unsafe publisher URL');
     result[name]=value;
    }else if(name==='alt'||name==='title')result[name]=value;
    else if(name==='width'||name==='height'){
     if(!/^[1-9]\d{0,3}$/.test(value)||Number(value)>2000)throw Error('Invalid publisher image dimension');
     if(node.name==='img')result[name]=value;
    }
    // Source styling, class names, targets and rel cannot control the surrounding UI.
   }
   if(node.name==='img'&&!result.src)throw Error('Missing publisher image URL');
   return {type:'element',tag:node.name,attributes:result,children:(node.children||[]).map((child:any)=>visit(child,depth+1)).filter((child:PublisherNode|null):child is PublisherNode=>child!==null)};
  };
  return parseDocument(html,{decodeEntities:true}).children.map(node=>visit(node,0)).filter((node):node is PublisherNode=>node!==null);
 }catch{return null;}
}
