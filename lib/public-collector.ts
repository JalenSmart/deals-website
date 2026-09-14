import {z} from "zod";
import {categoryIds,type Deal,type SourceStatus} from "./catalog";
import {validDeal} from "./retailer-core";
import {validBestBuyPublicCursor} from "./bestbuy-public";
import {promotionSource,publicPromotionFeed,PROMOTION_SOURCES} from './public-promotions';

export const PUBLIC_COLLECTOR_SOURCE="bestbuy";
export const PUBLIC_COLLECTOR_LEASE_MS=90000;
export const publicLeaseKey=(source:string)=>`collector:public:${source}:lease`;
export type PublicLease={lease:string;source:string;claimedAt:number;cursor?:string;mode:"public-v1"|"promotions-v1";consumed?:boolean;completionState?:string};
export function externallyCollected(source:string,settings:Record<string,string|undefined>){
  return (source===PUBLIC_COLLECTOR_SOURCE?!settings.BESTBUY_API_KEY:PROMOTION_SOURCES.some(id=>id===source))&&(settings.EXTERNAL_COLLECTOR_SOURCES||"").split(",").map(s=>s.trim()).includes(source);
}
const text=z.string().max(2000),date=z.string().datetime({offset:true});
const item=z.object({
  id:z.string().regex(/^bestbuy-\d{1,20}$/),source:z.literal("bestbuy"),retailer:z.literal("Best Buy"),retailerId:z.literal("bestbuy"),
  title:z.string().min(3).max(1000),category:z.enum(categoryIds),price:z.number().finite().min(0).max(999999),originalPrice:z.number().finite().positive().max(999999),
  currency:z.literal("USD"),discount:z.number().finite().nullable(),image:text,url:text,
  imageFallbacks:z.array(text).max(4).optional(),condition:z.literal("unknown"),availability:z.literal("unknown"),
  firstSeen:date,lastChecked:date,availableAt:z.null(),endsAt:z.null(),coupon:z.null(),note:text.nullable(),reference:z.string().max(200),
  priceContext:z.literal("source-location"),priceChangedAt:date.optional(),
}).strict();
const batch=z.object({deals:z.array(item).max(500),withdraw:z.array(z.string()).max(0).optional(),snapshot:z.literal(false),cursor:z.string().max(2000),message:z.string().max(1000).optional(),intervalMs:z.number().finite().optional()}).strict();
export const publicCollectorPayload=z.discriminatedUnion("action",[
  z.object({action:z.literal("claim"),source:z.enum(['bestbuy',...PROMOTION_SOURCES])}).strict(),
  z.object({action:z.literal("publish"),source:z.literal(PUBLIC_COLLECTOR_SOURCE),lease:z.string().uuid(),batch}).strict(),
  z.object({action:z.literal('publish-promotions'),source:promotionSource,lease:z.string().uuid(),mode:z.literal('promotions-v1'),complete:z.literal(true),feed:publicPromotionFeed}).strict(),
  z.object({action:z.literal("fail"),source:z.enum(['bestbuy',...PROMOTION_SOURCES]),lease:z.string().uuid(),error:z.object({message:z.string().max(2000),retryAfterMs:z.number().finite().min(0).max(7*86400000),status:z.number().int().min(400).max(599).optional(),nextCursor:z.string().max(2000).optional()}).strict()}).strict(),
]);
export function validatePublicBatch(input:z.infer<typeof batch>,lease:PublicLease,now:number):{deals:Deal[];cursor:string;message:string}{
  const cursor=validBestBuyPublicCursor(input.cursor);if(!cursor)throw new Error("Invalid cursor");
  const ids=new Set<string>();
  const deals=input.deals.map(row=>{
    const at=Date.parse(row.lastChecked),url=new URL(row.url),sku=url.pathname.match(/\/sku\/(\d+)(?:\/|$)/)?.[1]||url.searchParams.get("skuId");
    if(at<lease.claimedAt-5000||at>now+5000||now-at>PUBLIC_COLLECTOR_LEASE_MS||row.originalPrice<=row.price||ids.has(row.id)||row.id!==`bestbuy-${sku}`||url.origin!=="https://www.bestbuy.com"||url.username||url.password)throw new Error("Invalid observation");
    const images=[row.image,...row.imageFallbacks||[]];
    for(const value of images){if(!value)continue;const image=new URL(value);if(image.protocol!=="https:"||image.hostname!=="pisces.bbystatic.com"||image.port||image.username||image.password)throw new Error("Invalid image");}
    ids.add(row.id);
    const checked=new Date(Math.min(at,now)).toISOString();
    const d:Deal={...row,lastChecked:checked,firstSeen:checked,priceChangedAt:checked,discount:Math.round((1-row.price/row.originalPrice)*100)};
    if(!validDeal(d))throw new Error("Invalid deal");return d;
  });
  return {deals,cursor,message:input.message||"Public clearance collected · local availability unverified"};
}
export function publicFailureDelay(failures:number,intervalMs:number,retryAfterMs:number,status?:number){
  return Math.max(retryAfterMs,status===403||status===429?30*60000:0,Math.min(30*60000,intervalMs*2**Math.min(failures,4)));
}
export function collectorPublicStatus<T extends SourceStatus&{lastSuccess?:string;nextCheck?:number}>(status:T,external:boolean,now:number):T{
  const age=now-Date.parse(status.lastSuccess||status.checkedAt||"");
  if(external&&status.state==="live"&&(!Number.isFinite(age)||(age>300000&&now>(status.nextCheck||0)+90000)))return {...status,state:"pending",message:"Collector has not checked in recently · older offers expire automatically"};
  return status;
}
