const ZIP_BASE='https://api.zippopotam.us';
const OVERPASS='https://overpass.private.coffee/api/interpreter';
const UA='PriceDeals/1.0 (bounded public store lookup)';
const cache=new Map(),pending=new Map();
let overpassBusy=false,nextOverpass=0,nextPostal=0,cacheBytes=0;
export const limits={maxRadiusMeters:10000,maxResults:100,maxElements:2001,maxBodyBytes:2000000,timeoutMs:25000};
function remember(key,value,ttl){const bytes=JSON.stringify(value).length*2;const previous=cache.get(key);if(previous){cacheBytes-=previous.bytes;cache.delete(key);}while(cache.size&&(cache.size>=100||cacheBytes+bytes>8000000)){const oldest=cache.keys().next().value;cacheBytes-=cache.get(oldest).bytes;cache.delete(oldest);}if(bytes<=8000000){cache.set(key,{value,until:Date.now()+ttl,bytes});cacheBytes+=bytes;}return value;}
async function cached(key,ttl,fn){const hit=cache.get(key);if(hit&&hit.until>Date.now())return hit.value;if(pending.has(key))return pending.get(key);if(pending.size>=8)throw new Error('Location service busy');const task=fn().then(value=>remember(key,value,ttl)).finally(()=>pending.delete(key));pending.set(key,task);return task;}
export function locationRetryAt(value,now=Date.now()){
 if(typeof value!=='string'||!Number.isSafeInteger(now))return null;value=value.trim();
 if(/^\d+$/.test(value)){const target=now+Number(value)*1000;return Number.isSafeInteger(target)?Math.max(now,target):Number.MAX_SAFE_INTEGER;}
 const target=Date.parse(value);return Number.isFinite(target)&&new Date(target).toUTCString()===value?Math.max(now,target):null;
}
async function jsonRequest(url,options={},maxBytes=limits.maxBodyBytes){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),limits.timeoutMs);
 try{const response=await fetch(url,{...options,headers:{'User-Agent':UA,Accept:'application/json',...options.headers},signal:controller.signal,redirect:'manual'});
 if(!response.ok){await response.body?.cancel();const error=new Error(`Location provider returned HTTP ${response.status}`);error.status=response.status;const retryAt=locationRetryAt(response.headers.get("Retry-After"));if(retryAt!==null)error.retryAt=retryAt;throw error;}
 if(Number(response.headers.get('content-length'))>maxBytes){await response.body?.cancel();throw new Error('Location response too large');}
 const reader=response.body?.getReader();if(!reader)throw new Error('Location response is empty');let size=0;const chunks=[];
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){await reader.cancel();throw new Error('Location response too large');}chunks.push(value);}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}return JSON.parse(new TextDecoder().decode(bytes));
 }finally{clearTimeout(timer);}
}
const clean=v=>typeof v==='string'?v.replace(/[\u0000-\u001f]/g,' ').trim().slice(0,200):'';
function number(v){return typeof v==='number'||typeof v==='string'&&v.trim()!==''?Number(v):NaN;}
function coordinate(v,max){const n=number(v);if(!Number.isFinite(n)||Math.abs(n)>max)throw new Error('Invalid coordinates');return n;}
export function parseGeocode(data){
 if(data?.['country abbreviation']!=='US'||!Array.isArray(data.places))throw new Error('US location not found');
 const places=data.places.flatMap(p=>{const lat=number(p.latitude),lon=number(p.longitude),zip=clean(p['post code']||data['post code']);if(!Number.isFinite(lat)||Math.abs(lat)>90||!Number.isFinite(lon)||Math.abs(lon)>180||!/^\d{5}$/.test(zip))return [];
 const city=clean(p['place name']||data['place name']),state=clean(p['state abbreviation']||data['state abbreviation']);return [{zip,city,state,lat,lon,label:`${city}, ${state} ${zip}`,precision:'postal-area',source:'Zippopotamus / GeoNames'}];});
 const unique=[...new Map(places.map(p=>[p.zip,p])).values()];if(!unique.length)throw new Error('US location not found');return {locations:unique.slice(0,200),requiresSelection:unique.length>1,truncated:unique.length>200,attribution:'Postal data: Zippopotamus / GeoNames',attributionUrl:'https://api.zippopotam.us/'};
}
export async function geocodeUs({zip,city,state}={}){
 let path;if(zip!==undefined){const value=String(zip).trim();if(!/^\d{5}(?:-\d{4})?$/.test(value))throw new Error('Enter a five-digit US ZIP code');path=`/us/${value.slice(0,5)}`;}
 else{const town=clean(city).replace(/\s+/g,' '),region=clean(state).toLowerCase();if(!/^[a-z]{2}$/.test(region)||town.length<2||town.length>80||!/[a-z]/i.test(town)||! /^[\p{L}\p{M} .'-]+$/u.test(town))throw new Error('Enter city and two-letter state');path=`/us/${region}/${encodeURIComponent(town.toLowerCase())}`;}
 return cached(`geo:${path}`,30*86400000,async()=>{if(Date.now()<nextPostal){const error=new Error("Postal lookup is busy; retry later");error.status=429;error.retryAt=nextPostal;throw error;}try{return parseGeocode(await jsonRequest(ZIP_BASE+path,{},250000));}catch(error){if(error.status===429||error.status===406||Number.isSafeInteger(error.retryAt)){nextPostal=Math.max(nextPostal,Date.now()+30000,error.retryAt||0);error.retryAt=nextPostal;}throw error;}});
}
export function haversineMeters(a,b){const rad=Math.PI/180,dlat=(b.lat-a.lat)*rad,dlon=(b.lon-a.lon)*rad;const h=Math.sin(dlat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dlon/2)**2;return 6371000*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));}
const categories={
 grocery:['supermarket','convenience','grocery','greengrocer','butcher','bakery','deli','seafood','frozen_food','food','beverages','tea','coffee','health_food'],
 clothing:['clothes','fashion_accessories','leather','boutique','tailor'],shoes:['shoes'],
 beauty:['cosmetics','perfumery','beauty'],
 electronics:['electronics','hifi'],computers:['computer'],phones:['mobile_phone'],cameras:['photo'],appliances:['appliance'],
 home:['furniture','houseware','interior_decoration','lighting','bed','kitchen','carpet','curtain','second_hand'],
 tools:['doityourself','hardware','paint'],garden:['garden_centre','agrarian'],sports:['sports','outdoor','bicycle','fishing','hunting'],
 kids:['baby_goods'],toys:['toys'],collectibles:['collector','games','model'],jewelry:['jewelry','watches'],office:['stationery','copyshop'],arts:['art','craft','fabric','wool','sewing'],books:['books','newsagent','music','video'],music:['musical_instrument'],luggage:['bag'],software:['software'],travel:['travel_agency','ticket'],industrial:['wholesale','trade','industrial_equipment'],gaming:['video_games'],pets:['pet','pet_grooming'],automotive:['car_parts','tyres','car','car_repair'],
};
const foodAmenities=['restaurant','fast_food','cafe','food_court','ice_cream'];
const amenityFilter='restaurant|fast_food|cafe|food_court|ice_cream|pharmacy|fuel';
function categoryFor(tags){if(foodAmenities.includes(tags.amenity))return 'food';if(tags.amenity==='fuel')return 'automotive';if(tags.amenity==='pharmacy'||tags.shop==='chemist')return 'health';for(const [category,values] of Object.entries(categories))if(values.includes(tags.shop))return category;return 'other';}
const norm=v=>clean(v).toLowerCase().replace(/[^a-z0-9]/g,'');
const retailerAliases={ikea:['ikea'],microcenter:['microcenter'],dsw:['dsw','dswdesignershoewarehouse'],bathbodyworks:['bathbodyworks'],walmart:['walmart','walmartsupercenter','walmartneighborhoodmarket'],target:['target'],bestbuy:['bestbuy'],homedepot:['thehomedepot','homedepot'],lowes:['lowes','loweshomeimprovement'],nike:['nike','nikestore','nikefactorystore'],oldnavy:['oldnavy'],ulta:['ultabeauty','ulta'],carters:['carters'],rei:['rei','recreationalequipmentinc'],sephora:['sephora'],adidas:['adidas'],footlocker:['footlocker'],dicks:['dickssportinggoods'],costco:['costco','costcowholesale'],samsclub:['samsclub'],kroger:['kroger'],aldi:['aldi'],lidl:['lidl'],wholefoods:['wholefoods','wholefoodsmarket'],traderjoes:['traderjoes'],publix:['publix'],safeway:['safeway'],cvs:['cvs','cvspharmacy'],walgreens:['walgreens','duanereade'],mcdonalds:['mcdonalds'],starbucks:['starbucks'],dunkin:['dunkin','dunkindonuts'],chipotle:['chipotle','chipotlemexicangrill'],subway:['subway'],tacobell:['tacobell'],wendys:['wendys'],petco:['petco'],petsmart:['petsmart'],kohls:['kohls'],macys:['macys'],tjmaxx:['tjmaxx'],marshalls:['marshalls']};
function knownRetailer(tags){for(const value of [tags.brand,tags.name]){const normalized=norm(value);for(const [id,aliases]of Object.entries(retailerAliases))if(aliases.includes(normalized))return id;}return null;}
function website(value){try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}}
export function buildQuery({lat,lon,radiusMeters=3000,category='all'}){
 lat=coordinate(lat,90);lon=coordinate(lon,180);radiusMeters=number(radiusMeters);if(!Number.isFinite(radiusMeters)||radiusMeters<250||radiusMeters>limits.maxRadiusMeters)throw new Error('Radius must be250–10000 meters');
 const around=`around:${Math.round(radiusMeters)},${lat.toFixed(3)},${lon.toFixed(3)}`;let filters;
 if(category==='all')filters=[`[shop][shop!~"^(vacant|no|closed)$"]`,`[amenity~"^(${amenityFilter})$"]`];
 else if(category==='food')filters=[`[amenity~"^(${foodAmenities.join('|')})$"]`];
 else if(category==='health')filters=['[amenity=pharmacy]','[shop=chemist]'];
 else if(category==='other')filters=[`[shop][shop!~"^(${Object.values(categories).flat().concat(['chemist','vacant','no','closed']).join('|')})$"]`];
 else if(categories[category]){filters=[`[shop~"^(${categories[category].join('|')})$"]`];if(category==='automotive')filters.push('[amenity=fuel]');}
 else throw new Error('Unsupported store category');
 return `[out:json][timeout:18][maxsize:16777216];(${filters.map(f=>`nwr(${around})${f};`).join('')});out center tags ${limits.maxElements};`;
}
export function parseStores(data,{lat,lon,radiusMeters=3000,limit=100,category='all'},now=Date.now()){
 const origin={lat:coordinate(lat,90),lon:coordinate(lon,180)};if(!Array.isArray(data?.elements))throw new Error('Map provider returned incomplete data');if(data.remark)throw new Error('Map provider reported a partial or failed query');
 const max=Math.max(1,Math.min(limits.maxResults,Number.isInteger(limit)?limit:100)),seen=new Set();const stores=[];
 for(const element of data.elements){if(!['node','way','relation'].includes(element.type)||!Number.isSafeInteger(element.id)||element.id<1)continue;const tags=element.tags||{},name=clean(tags.name||tags.brand);if(!name||tags.disused==='yes'||tags.abandoned==='yes'||['vacant','closed','no'].includes(tags.shop))continue;
 const position={lat:number(element.lat??element.center?.lat),lon:number(element.lon??element.center?.lon)};if(!Number.isFinite(position.lat)||Math.abs(position.lat)>90||!Number.isFinite(position.lon)||Math.abs(position.lon)>180)continue;
 const distanceMeters=Math.round(haversineMeters(origin,position));if(distanceMeters>radiusMeters)continue;const id=`osm-${element.type}-${element.id}`;if(seen.has(id))continue;seen.add(id);
 const storeCategory=categoryFor(tags);if(category!=='all'&&storeCategory!==category)continue;
 const street=[clean(tags['addr:housenumber']),clean(tags['addr:street'])].filter(Boolean).join(' '),locality=[clean(tags['addr:city']),clean(tags['addr:state']),clean(tags['addr:postcode'])].filter(Boolean).join(', ');
 stores.push({id,name,brand:clean(tags.brand)||null,type:clean(tags.shop||tags.amenity),category:storeCategory,address:clean(tags['addr:full'])||[street,locality].filter(Boolean).join(', ')||null,lat:position.lat,lon:position.lon,distanceMeters,distanceMiles:Math.round(distanceMeters/1609.344*100)/100,distanceKind:'straight-line',knownRetailerId:knownRetailer(tags),website:website(tags.website||tags['contact:website']),mapUrl:`https://www.openstreetmap.org/${element.type}/${element.id}`,openingHours:clean(tags.opening_hours)||null,localPrice:null,stock:'unverified'});
 }
 stores.sort((a,b)=>a.distanceMeters-b.distanceMeters||a.name.localeCompare(b.name));const timestamp=data.osm3s?.timestamp_osm_base,validTimestamp=typeof timestamp==='string'&&Number.isFinite(Date.parse(timestamp))?timestamp:null;
 return {stores:stores.slice(0,max),origin,radiusMeters,matchedCount:stores.length,returnedCount:Math.min(max,stores.length),truncated:data.elements.length>=limits.maxElements||stores.length>max,queryCapped:data.elements.length>=limits.maxElements,coverage:'Mapped locations only; store coverage, hours, prices and stock are not verified.',fetchedAt:new Date(now).toISOString(),mapDataAt:validTimestamp,mapDataAgeDays:validTimestamp?Math.floor((now-Date.parse(validTimestamp))/86400000):null,attribution:'© OpenStreetMap contributors',attributionUrl:'https://www.openstreetmap.org/copyright'};
}
export async function lookupNearby(input){
 const lat=Math.round(coordinate(input.lat,90)*1000)/1000,lon=Math.round(coordinate(input.lon,180)*1000)/1000;const options={...input,lat,lon,radiusMeters:input.radiusMeters??3000,category:input.category??'all'};const query=buildQuery(options);
 const data=await cached(`stores:${query}`,86400000,async()=>{if(overpassBusy||Date.now()<nextOverpass){const error=new Error('Nearby lookup is busy; retry shortly');error.status=429;error.retryAt=Math.max(nextOverpass,Date.now()+1000);throw error;}overpassBusy=true;try{const data=await jsonRequest(OVERPASS,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({data:query})});return {data,fetchedAt:Date.now()};}catch(error){if(error.status===429||error.status===406||Number.isSafeInteger(error.retryAt)){nextOverpass=Math.max(nextOverpass,Date.now()+30000,error.retryAt||0);error.retryAt=nextOverpass;}throw error;}finally{overpassBusy=false;nextOverpass=Math.max(nextOverpass,Date.now()+1000);}});
 return parseStores(data.data,options,data.fetchedAt);
}
