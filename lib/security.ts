export async function digest(value:string){const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,"0")).join("");}
export async function authorize(request:Request,secret:string|undefined){if(!secret||secret.length<24)return false;const supplied=request.headers.get("authorization")?.replace(/^Bearer /,"")||"";const a=await digest(supplied),b=await digest(secret);let difference=0;for(let i=0;i<a.length;i++)difference|=a.charCodeAt(i)^b.charCodeAt(i);return difference===0;}
export function safeWebUrl(value:string){try{const url=new URL(value);if(url.protocol!=="https:"||url.username||url.password)return null;return url;}catch{return null;}}
export function safeDiscordWebhook(value:string){const url=safeWebUrl(value);if(!url||url.hostname!=="discord.com"||url.port||!/^\/api\/webhooks\/\d{15,22}\/[A-Za-z0-9_-]{40,150}$/.test(url.pathname)||url.search||url.hash)return null;return url.href;}
export function validateDestination(channel:string,value:string){if(channel==="discord")return safeDiscordWebhook(value);if(channel==="email"&&value.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))return value.trim().toLowerCase();if(channel==="sms"&&/^\+[1-9]\d{7,14}$/.test(value))return value;return null;}
export async function hmac(value:string,secret:string){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return [...new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(value)))].map(b=>b.toString(16).padStart(2,"0")).join("");}
export class BodyError extends Error { constructor(message:string,public status:number){super(message);} }
export async function readBoundedText(body:ReadableStream<Uint8Array>|null,limit=4096,timeoutMs=5000):Promise<string>{
  if(!body)return "";
  const reader=body.getReader();const chunks:Uint8Array[]=[];let size=0;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{reject(new BodyError("Request timed out",408));void reader.cancel().catch(()=>{});},timeoutMs);});
  try{while(true){const part=await Promise.race([reader.read(),deadline]);if(part.done)break;size+=part.value.byteLength;if(size>limit){void reader.cancel().catch(()=>{});throw new BodyError("Request too large",413);}chunks.push(part.value);}const data=new Uint8Array(size);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.byteLength;}return new TextDecoder().decode(data);}
  finally{clearTimeout(timer);reader.releaseLock();}
}
