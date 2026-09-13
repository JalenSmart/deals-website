type ImageFields={image:string;imageFallbacks:string[]};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function safePhoto(value:unknown,kind:'steam'|'gamerpower'):string|null{
  if(typeof value!=='string'||!value||value.length>2000||/[\\\u0000-\u0020\u007f]/.test(value))return null;
  try{
    const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!/^.*\.(?:jpe?g|png|webp|avif)$/i.test(u.pathname))return null;
    if(kind==='steam'&&!((u.hostname==='steamstatic.com'||u.hostname.endsWith('.steamstatic.com'))&&/^\/(?:store_item_assets\/)?steam\//.test(u.pathname)))return null;
    if(kind==='gamerpower'&&!(u.hostname==='www.gamerpower.com'&&u.pathname.startsWith('/offers/')))return null;
    return u.href;
  }catch{return null;}
}
function fields(urls:(string|null)[]):ImageFields{const unique=[...new Set(urls.filter((s):s is string=>s!==null))].slice(0,5);return {image:unique[0]||'',imageFallbacks:unique.slice(1)};}

/** Call only with the already identity/price-validated rows for ONE Steam listing. */
export function steamImageFields(rows:unknown):ImageFields{
  const source=(Array.isArray(rows)?rows.slice(0,20):[rows]).filter(object);
  return fields(['large_capsule_image','header_image','small_capsule_image'].flatMap(key=>source.map(row=>safePhoto(row[key],'steam'))));
}
/** Uses only URLs supplied on this exact validated giveaway row. */
export function gamerPowerImageFields(row:unknown):ImageFields{
  return object(row)?fields([safePhoto(row.image,'gamerpower'),safePhoto(row.thumbnail,'gamerpower')]):{image:'',imageFallbacks:[]};
}
