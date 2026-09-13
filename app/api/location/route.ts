import {z} from "zod";
import {filterCategoryIds} from "../../../lib/catalog";
import {geocodeUs,lookupNearby} from "../../../lib/location.js";
import {config,consumeLimit} from "../../../lib/storage";
import {hmac,readBoundedText,BodyError} from "../../../lib/security";
const kinds=filterCategoryIds;
const schema=z.discriminatedUnion("action",[
  z.object({action:z.literal("zip"),zip:z.string().regex(/^\d{5}(?:-\d{4})?$/)}).strict(),
  z.object({action:z.literal("city"),city:z.string().min(2).max(80),state:z.string().regex(/^[a-zA-Z]{2}$/)}).strict(),
  z.object({action:z.literal("nearby"),lat:z.number().min(-90).max(90),lon:z.number().min(-180).max(180),radiusMeters:z.number().int().min(250).max(10000),category:z.enum(kinds)}).strict(),
]);
const reply=(body:unknown,status=200,retryAt?:number)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store",...(Number.isSafeInteger(retryAt)?{"Retry-After":String(Math.max(1,Math.ceil((retryAt!-Date.now())/1000)))}:status===429?{"Retry-After":"60"}:{})}});
export async function POST(request:Request){
  if(request.headers.get("origin")!==new URL(request.url).origin||request.headers.get("sec-fetch-site")==="cross-site")return reply({error:"Request origin not allowed."},403);
  if(request.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({error:"Expected JSON."},415);
  try{
    const secret=config().ABUSE_HMAC_KEY;if(!secret)return reply({error:"Location lookup is temporarily unavailable."},503);
    const key=await hmac(request.headers.get("cf-connecting-ip")||"local",secret);
    if(!await consumeLimit("location:ip:"+key,20,600000)||!await consumeLimit("location:global",120,60000))return reply({error:"Too many location lookups. Try again shortly."},429);
    const parsed=schema.safeParse(JSON.parse(await readBoundedText(request.body,2048)));
    if(!parsed.success)return reply({error:"Enter a valid US location and search radius."},400);
    const data=parsed.data;
    return reply(data.action==="nearby"?await lookupNearby(data):await geocodeUs(data));
  }catch(error){
    if(error instanceof BodyError)return reply({error:error.message},error.status);
    const {status,retryAt}=(error as {status?:number;retryAt?:number});
    return reply({error:status===404?"That location was not found. Try a nearby ZIP code.":status===429?"Nearby lookup is busy. Please try again later.":"Location lookup could not finish. Please try again."},status===404?404:status===429?429:503,retryAt);
  }
}
