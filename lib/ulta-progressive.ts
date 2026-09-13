import {load} from 'cheerio';

export const ULTA=Object.freeze({url:'https://www.ulta.com/promotion/sale',intervalMs:180000,ttlMs:1800000,maxPage:4});
type State={v:1;turn:'head'|'depth';next:string|null;headNext:string|null;headFingerprint:string|null;depthFingerprint:string|null};
type Failure=(message:string,retryAfterMs?:number,status?:number,nextCursor?:string)=>Error;
const reset=():State=>({v:1,turn:'head',next:null,headNext:null,headFingerprint:null,depthFingerprint:null});
const record=(x:unknown):x is Record<string,any>=>!!x&&typeof x==='object'&&!Array.isArray(x);
export function ultaPageUrl(value:unknown):{url:string;page:number}|null{
 if(typeof value!=='string'||value.length>200||/\s|\\/.test(value))return null;
 try{const u=new URL(value,ULTA.url);
  if(u.origin!=='https://www.ulta.com'||u.username||u.password||u.hash||u.pathname!=='/promotion/sale')return null;
  if([...u.searchParams.keys()].some(k=>k!=='page')||u.searchParams.getAll('page').length>1)return null;
  const p=u.searchParams.get('page')??'1';if(!/^[1-9]\d{0,3}$/.test(p))return null;
  return {url:u.href,page:Number(p)};
 }catch{return null;}
}
export function readUltaCursor(value?:string):State{
 if(!value||value.length>1100)return reset();
 try{const s=JSON.parse(value);
  if(!record(s)||Object.keys(s).sort().join(',')!=='depthFingerprint,headFingerprint,headNext,next,turn,v'||s.v!==1||!['head','depth'].includes(s.turn))return reset();
  for(const key of ['next','headNext'])if(s[key]!==null){const url=ultaPageUrl(s[key]);if(!url||url.page<2||url.page>ULTA.maxPage||(key==='headNext'&&url.page!==2))return reset();}
  for(const key of ['headFingerprint','depthFingerprint'])if(s[key]!==null&&(typeof s[key]!=='string'||!/^([a-f0-9]{64})$/.test(s[key])))return reset();
  if(s.turn==='depth'&&!s.next||s.next&&!s.headNext)return reset();
  return s as State;
 }catch{return reset();}
}
export function readUltaPage(html:string,expectedUrl:string){
 const expected=ultaPageUrl(expectedUrl);if(!expected||expected.page>ULTA.maxPage)throw Error('Invalid Ulta discovery page');
 const dom=load(html);
 if(/just a moment|access denied|robot check|verify you are human/i.test(dom('title').text()))throw Error('Ulta returned a verification page');
 const match=html.match(/window\.__APOLLO_STATE__\s*=\s*(\{[^\r\n]*\})/);if(!match)throw Error('Ulta returned no listing state');
 const state=JSON.parse(match[1]);if(!record(state.ROOT_QUERY))throw Error('Ulta returned invalid listing state');
 const modules:any[]=[];const explicitPages=new Set<number>();
 for(const [key,page] of Object.entries(state.ROOT_QUERY)){
  if(!key.startsWith('Page(')||!key.endsWith(')')||!record(page))continue;
  let params;try{params=JSON.parse(key.slice(5,-1));}catch{continue;}
  const path=params?.url?.path,parsed=ultaPageUrl(path);
  if(!parsed)continue;
  if(params.moduleParams?.page!==undefined){const raw=params.moduleParams.page;
   if(typeof raw!=='string'||!/^[1-9]\d{0,3}$/.test(raw))throw Error('Ulta returned an invalid page number');
   explicitPages.add(Number(raw));
  }
  // A canonical root path alone is not page-number evidence on a deeper response.
  if(new URL(path,ULTA.url).searchParams.has('page'))explicitPages.add(parsed.page);
  const queue=[page.content];let visited=0;
  while(queue.length){const x=queue.pop();if(!record(x)||++visited>2000)continue;
   if(x.type==='ProductListingResults'||x.moduleName==='ProductListingResults'){modules.push(x);continue;}
   if(Array.isArray(x.modules))queue.push(...x.modules);
  }
 }
 if(modules.length!==1||!Array.isArray(modules[0].items)||modules[0].items.length>200)throw Error('Ulta listing scope was missing or ambiguous');
 const items=modules[0].items.filter((x:any)=>record(x)&&typeof x.productId==='string'&&typeof x.productName==='string');
 if(!items.length&&expected.page===1)throw Error('Ulta returned an empty initial listing');
 const links=dom('a[href]').toArray().filter(e=>/^load more$/i.test(dom(e).text().trim())).map(e=>dom(e).attr('href')!);
 const nexts=[...new Set(links)];if(nexts.length>1)throw Error('Ulta returned conflicting continuation links');
 let next:string|null=null;
 if(nexts.length){const p=ultaPageUrl(nexts[0]);if(!p||p.page!==expected.page+1)throw Error('Ulta did not confirm the requested listing page');next=p.url;explicitPages.add(p.page-1);}
 if(explicitPages.size>1||explicitPages.size&&!explicitPages.has(expected.page)||expected.page>1&&!explicitPages.size)throw Error('Ulta did not confirm the requested listing page');
 const identity=items.map((x:any)=>JSON.stringify([x.productId,x.action?.url||''])).sort().join('\n');
 return {items,next,identity,page:expected.page};
}
async function fingerprint(value:string){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(n=>n.toString(16).padStart(2,'0')).join('');}
function scalarUsd(value:unknown):number|null{
 if(typeof value!=='string'||value.length>30||!/^\$(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d{2})?$/.test(value))return null;
 const amount=Number(value.slice(1).replace(/,/g,''));
 return amount>0&&Number.isSafeInteger(Math.round(amount*100))?amount:null;
}
function listingParserInput(items:Record<string,any>[]):string{
 const unique=new Map<string,{signature:string;item:Record<string,any>}|null>();
 for(const raw of items){
  // Project only the observed card's fields: nested recommendations cannot become offers.
  const item={productId:raw.productId,productName:raw.productName,brandName:raw.brandName,
   salePrice:raw.salePrice,listPrice:raw.listPrice,image:{imageUrl:raw.image?.imageUrl},
   action:{url:raw.action?.url},promoText:raw.promoText};
  const signature=JSON.stringify(item),prior=unique.get(item.productId);
  if(unique.has(item.productId)){if(prior&&prior.signature!==signature)unique.set(item.productId,null);}
  else unique.set(item.productId,{signature,item});
 }
 const accepted=[...unique.values()].flatMap(value=>{
  if(!value)return [];
  const {item}=value,sale=scalarUsd(item.salePrice),reference=scalarUsd(item.listPrice);
  if(sale===null||reference===null||sale>=reference||typeof item.action.url!=='string'||
   (item.brandName!==undefined&&item.brandName!==null&&typeof item.brandName!=='string')||
   (item.image.imageUrl!==undefined&&item.image.imageUrl!==null&&typeof item.image.imageUrl!=='string')||
   (item.promoText!==undefined&&item.promoText!==null&&typeof item.promoText!=='string'))return [];
  return [item];
 });
 return 'window.__APOLLO_STATE__ = '+JSON.stringify({items:accepted});
}
export function createUltaCollector<D extends {id:string}>(options:{request:(url:string)=>Promise<{text:()=>Promise<string>}>;parseDeals:(html:string)=>D[];failure:Failure}){
 return async function collect(cursor?:string){
  const state=readUltaCursor(cursor),head=state.turn==='head'||!state.next,url=head?ULTA.url:state.next!;
  let html:string;
  try{html=await(await options.request(url)).text();}catch(error){
   if(!head&&record(error)&&error.status===404)throw options.failure('Ulta continuation disappeared; restarting discovery',Number(error.retryAfterMs)||0,404,JSON.stringify(reset()));
   throw error;
  }
  let page:ReturnType<typeof readUltaPage>,deals:D[],hash:string;
  try{
   page=readUltaPage(html,url);hash=await fingerprint(page.identity);
   if(!head&&(hash===state.headFingerprint||hash===state.depthFingerprint))throw Error('Ulta repeated an already observed listing page');
   deals=options.parseDeals(listingParserInput(page.items));if(!Array.isArray(deals)||deals.length>200)throw Error('Ulta returned invalid parsed offers');
   const observed=new Set(page.items.map((p:any)=>'ulta-'+p.productId));deals=deals.filter(d=>observed.has(d.id));
  }catch(error){
   throw options.failure(error instanceof Error?error.message:'Ulta listing could not be read',0,undefined,head?undefined:JSON.stringify(reset()));
  }
  if(head){state.headNext=page.next;state.headFingerprint=hash;state.next=page.next?(state.next||page.next):null;state.turn=state.next?'depth':'head';}
  else{const following=ultaPageUrl(page.next),continues=following&&following.page<=ULTA.maxPage;state.depthFingerprint=continues?hash:null;state.next=continues?following.url:state.headNext;state.turn='head';}
  return {deals,snapshot:false as const,cursor:JSON.stringify(state),message:`Sale listing · page ${page.page} · ${page.items.length} products observed · at most ${ULTA.maxPage} published pages; shade, size and checkout availability vary`};
 };
}
