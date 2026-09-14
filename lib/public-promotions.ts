import {z} from 'zod';
import {currentPromotion,calendarBounds,PROMOTION_TTL_MS,type RetailerPromotionFeed} from './retailer-promotions';
import type {PublicLease} from './public-collector';

export const PROMOTION_SOURCES=['officedepot','jcpenney','kohls'] as const;
export const PROMOTION_PAYLOAD_BYTES=250_000;
export const PROMOTION_RESERVATION_MS=30*60_000;
export const promotionSource=z.enum(PROMOTION_SOURCES);
const label=z.string().min(1).max(500).refine(value=>value.trim().length>0),date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const fields={
  id:label,retailerId:promotionSource,retailer:label,title:label,subtitle:label,
  code:z.string().regex(/^[A-Z0-9_-]{2,40}$/),terms:z.array(z.string().min(1).max(10000).refine(value=>value.trim().length>0)).min(1).max(20),
  sourceUrl:z.string().max(2048),shopUrl:z.string().max(2048),detailsUrl:z.string().max(2048),
  observedAt:z.string().datetime({offset:true}),validUntil:z.number().int().positive(),
  checkoutVerified:z.literal(false),cartCalculationAllowed:z.literal(false),
};
export const publicPromotionFeed=z.object({
  retailerId:promotionSource,retailer:label,observedAt:z.string().datetime({offset:true}),
  entries:z.array(z.union([z.discriminatedUnion('datePrecision',[
    z.object({...fields,datePrecision:z.literal('date-only'),sourceTimezone:z.null(),validFromDate:date,validThroughDate:date}).strict(),
    z.object({...fields,datePrecision:z.literal('minute'),sourceTimezone:z.literal('America/New_York'),validFromDate:z.null(),validThroughDate:date,expiresAt:z.string().datetime()}).strict(),
    z.object({...fields,datePrecision:z.literal('second'),sourceTimezone:z.string().max(12),validFromDate:date,validThroughDate:date,startsAt:z.string().max(40),expiresAt:z.string().max(40)}).strict(),
  ]),z.object({...fields,retailerId:z.literal('jcpenney'),retailer:z.literal('JCPenney'),code:z.null(),channel:z.literal('in-store'),
    inStoreRedemption:z.enum(['teacher-id','original-barcode']),sourceItemId:z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
    datePrecision:z.literal('second'),sourceTimezone:z.string().max(12),validFromDate:date,validThroughDate:date,startsAt:z.string().max(40),expiresAt:z.string().max(40)}).strict()])).max(50),
}).strict();

export function validatePublicPromotions(input:unknown,lease:PublicLease,now:number):RetailerPromotionFeed{
  const feed=publicPromotionFeed.parse(input),source=promotionSource.parse(lease.source);
  if(new TextEncoder().encode(JSON.stringify(feed)).length>PROMOTION_PAYLOAD_BYTES)throw new TypeError('Promotion payload exceeds bound');
  const observed=Date.parse(feed.observedAt);
  if(lease.mode!=='promotions-v1'||lease.consumed||!Number.isSafeInteger(lease.claimedAt)||lease.claimedAt>now+5000||now>=lease.claimedAt+90000||
    observed<lease.claimedAt-5000||observed>now+5000||now-observed>90000)throw new TypeError('Expired promotion observation');
  const retailer=source==='officedepot'?'Office Depot':source==='kohls'?"Kohl's":'JCPenney';
  const url=source==='officedepot'?'https://www.officedepot.com/l/global-coupon':source==='kohls'?'https://www.kohls.com/sale-event/todays-deals.jsp':'https://www.jcpenney.com/m/jcpenney-coupons';
  if(feed.retailerId!==source||feed.retailer!==retailer)throw new TypeError('Cross-source feed');
  const acceptedAt=Math.min(observed,now),observedAt=new Date(acceptedAt).toISOString(),ids=new Set<string>(),codes=new Set<string>();
  const entries=feed.entries.map(row=>{
    const sourceItemId=source==='jcpenney'?(row.code===null?row.sourceItemId:row.id.slice('jcpenney:'.length,-(row.code.length+1))):'';
    if(row.retailerId!==source||row.retailer!==retailer||row.observedAt!==feed.observedAt||row.sourceUrl!==url||(source!=='kohls'&&row.detailsUrl!==url)||
      ids.has(row.id)||row.code!==null&&codes.has(row.code)||!currentPromotion(row,now)||
      (source==='kohls'?row.datePrecision!=='date-only':source==='officedepot'?(row.datePrecision!=='minute'||row.id!==`officedepot:${row.code}:${row.validThroughDate}`||row.shopUrl!==url):
        (row.datePrecision!=='second'||(row.code===null?row.id!==`jcpenney:instore:${sourceItemId}`:!row.id.startsWith('jcpenney:')||!row.id.endsWith(':'+row.code))||sourceItemId.length<1||sourceItemId.length>100||/[\x00-\x1f\x7f]/.test(sourceItemId))))throw new TypeError('Invalid promotion observation');
    ids.add(row.id);if(row.code!==null)codes.add(row.code);
    // The parser may impose an earlier CMS publication deadline. Never extend it.
    const end=row.datePrecision==='date-only'?calendarBounds(row.validFromDate,row.validThroughDate).end:Date.parse(row.expiresAt);
    const normalized={...row,observedAt,validUntil:Math.min(row.validUntil,acceptedAt+PROMOTION_TTL_MS,end)};
    if(!currentPromotion(normalized,now))throw new TypeError('Expired promotion');
    return normalized;
  });
  return {...feed,observedAt,entries};
}
