import {accountApi} from "../../../../lib/account";
import {z} from "zod";
import {categories} from "../../../../lib/catalog";
import {validateDestination,hmac,readBoundedText,BodyError} from "../../../../lib/security";
import {config,consumeLimit} from "../../../../lib/storage";
const schema=z.object({channel:z.enum(["email","sms","discord"]),destination:z.string().min(3).max(500),categories:z.array(z.string()).min(1).max(categories.length-1),minDiscount:z.number().min(0).max(100),maxPrice:z.number().min(0).max(100000).nullable(),consent:z.literal(true),website:z.string().max(0)}).strict();
const reply=(body:unknown,status=200,headers:Record<string,string>={})=>Response.json(body,{status,headers:{"Cache-Control":"no-store",...headers}});
export const POST=accountApi.protectedAction(async ({request,user,profile}: {request:Request;user:{email:string};profile:{phone:string|null;phoneVerified:boolean}})=>{
  const origin=request.headers.get("origin");
  if(origin&&origin!==new URL(request.url).origin)return reply({error:"Request origin not allowed"},403);
  if(request.headers.get("sec-fetch-site")==="cross-site")return reply({error:"Request origin not allowed"},403);
  if(request.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({error:"Expected JSON"},415);
  const secret=config().ABUSE_HMAC_KEY;
  if(!secret)return reply({error:"Alert setup is temporarily unavailable."},503);
  try {
    const address=request.headers.get("cf-connecting-ip")||"local";
    const key=await hmac(address,secret);
    if(!await consumeLimit(`alert-preview:${key}`,20,600000)||!await consumeLimit("alert-preview:global",600,60000))
      return reply({error:"Too many attempts. Please try again in a few minutes."},429,{"Retry-After":"600"});
  } catch { return reply({error:"Alert setup is temporarily unavailable."},503); }
  if(Number(request.headers.get("content-length")||0)>4096)return reply({error:"Request too large"},413);
  try {
    const text=await readBoundedText(request.body);
    const data=schema.safeParse(JSON.parse(text));
    if(!data.success)return reply({error:"Check your destination, categories and consent."},400);
    const p=data.data;
    const destination=validateDestination(p.channel,p.channel==="sms"?p.destination.replace(/[\s()-]/g,""):p.destination.trim());
    if(!destination||new Set(p.categories).size!==p.categories.length||p.categories.some(c=>!categories.some(v=>v.id===c&&c!=="all")))
      return reply({error:"Enter a valid destination and at least one supported category."},400);
    if(p.channel==="email"&&destination!==user.email)return reply({error:"Use your verified account email for alerts."},400);
    if(p.channel==="sms"&&(!profile.phoneVerified||destination!==profile.phone))return reply({error:"Verify your account phone number before enabling SMS alerts. SMS verification is not connected yet."},400);
    return reply({ready:false,message:`Preferences look good: ${p.categories.length} ${p.categories.length===1?"category":"categories"}, ${p.minDiscount}% minimum discount, via ${p.channel==="sms"?"SMS":p.channel}. Delivery is not connected yet. No new alert destination was saved. Existing account details are separate.`});
  } catch(error) { return reply({error:error instanceof BodyError?error.message:"Check your destination, categories and consent."},error instanceof BodyError?error.status:400); }
});
