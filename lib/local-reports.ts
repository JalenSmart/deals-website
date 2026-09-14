import {z} from 'zod';
import {nearbyBrands,retailerDirectory} from './stores';
import {digest} from './security';

export const LOCAL_REPORT_LIFETIME_MS=6*3600000;
const stores=new Map([...retailerDirectory,...nearbyBrands].map(s=>[s.id,s]));
const clean=(max:number)=>z.string().trim().min(1).max(max).refine(s=>!/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(s),'Control characters are not allowed');
const uuid=z.string().uuid().transform(s=>s.toLowerCase());
const timestamp=z.string().datetime({offset:true}).transform(s=>new Date(s).toISOString());
const cents=z.number().int().min(0).max(100000000);
export const observationSchema=z.object({
  retailerId:clean(40).refine(id=>stores.has(id),'Unsupported retailer'),productId:clean(100),title:clean(240),
  productUrl:clean(1000).nullable(),condition:z.enum(['new','open-box','used','refurbished']),
  branchId:clean(100),branchName:clean(120),address:clean(240),zip:z.string().regex(/^\d{5}$/),
  outcome:z.enum(['found','not-found']),priceCents:cents.nullable(),referencePriceCents:cents.nullable(),currency:z.literal('USD'),priceTerms:z.array(clean(200)).max(8),
  observedAt:timestamp,expiresAt:timestamp,aisle:clean(80).nullable(),evidenceNote:clean(2000),
}).strict().superRefine((o,ctx)=>{
  const issue=(message:string)=>ctx.addIssue({code:'custom',message});
  if(o.outcome==='found'&&o.priceCents===null)issue('A found observation requires an exact price');
  if(o.outcome==='not-found'&&(o.priceCents!==null||o.referencePriceCents!==null))issue('A not-found observation cannot advertise a price');
  if(o.referencePriceCents!==null&&(o.priceCents===null||o.referencePriceCents<=o.priceCents))issue('Reference price must exceed the reported price');
  const observed=Date.parse(o.observedAt),expires=Date.parse(o.expiresAt);
  if(!(expires>observed&&expires<=observed+LOCAL_REPORT_LIFETIME_MS))issue('An observation expires within six hours of being seen');
  if(o.productUrl!==null){
    try{const url=new URL(o.productUrl),store=retailerDirectory.find(s=>s.id===o.retailerId),host=store?new URL(store.url).hostname.replace(/^www\./,''):'';
      let pathname=decodeURIComponent(url.pathname);
      for(let pass=0;pass<3&&/%[0-9a-f]{2}/i.test(pathname);pass++)pathname=decodeURIComponent(pathname);
      const invalidPath=/%[0-9a-f]{2}/i.test(pathname)||/[\u0000-\u001f\u007f-\u009f]/u.test(pathname)||/(?:^|[\/\\])(?:account|checkout|cart|orders?|login|signin)(?:[\/\\]|$)/i.test(pathname);
      if(!host||url.protocol!=='https:'||url.username||url.password||url.port||url.hash||!(url.hostname===host||url.hostname.endsWith('.'+host))||invalidPath)issue('Product URL must belong to a product page at the selected retailer');
    }catch{issue('Invalid product URL');}
  }
}).transform(o=>{
  if(o.productUrl!==null){const url=new URL(o.productUrl),pid=url.hostname==='oldnavy.gap.com'?url.searchParams.get('pid'):null;url.search='';if(pid&&/^\d{1,30}$/.test(pid))url.searchParams.set('pid',pid);return {...o,productUrl:url.href};}
  return o;
});
export const localCommandSchema=z.discriminatedUnion('action',[
  z.object({action:z.literal('submit'),requestId:uuid,observation:observationSchema}).strict(),
  z.object({action:z.literal('review'),requestId:uuid,reportId:uuid,expectedRevision:z.number().int().min(1).max(1000000),expectedHeadRevision:z.number().int().min(0).max(100000000),decision:z.enum(['approve','reject','withdraw']),reason:clean(1000)}).strict(),
]);
export type LocalCommand=z.infer<typeof localCommandSchema>;
export type LocalObservation=z.infer<typeof observationSchema>;
export type LocalReportPublic=Omit<LocalObservation,'evidenceNote'>&{id:string;retailerName:string;reviewedAt:string};
export type LocalReportPage={reports:LocalReportPublic[];zip:string;asOf:string;hasMore:boolean;submissionMode:'operator-only'};
export class LocalReportError extends Error{constructor(message:string,public status=400){super(message);}}
export function freshObservation(o:LocalObservation,now:number){
  if(Date.parse(o.observedAt)>now||Date.parse(o.expiresAt)<=now)throw new LocalReportError('Observation is future-dated or expired');
}
export function publicObservation(o:LocalObservation):Omit<LocalReportPublic,'id'|'reviewedAt'>{
  return {retailerId:o.retailerId,retailerName:stores.get(o.retailerId)!.name,productId:o.productId,title:o.title,productUrl:o.productUrl,condition:o.condition,branchId:o.branchId,branchName:o.branchName,address:o.address,zip:o.zip,outcome:o.outcome,priceCents:o.priceCents,referencePriceCents:o.referencePriceCents,currency:o.currency,priceTerms:o.priceTerms,observedAt:o.observedAt,expiresAt:o.expiresAt,aisle:o.aisle};
}
export async function observationKey(o:LocalObservation){return digest(JSON.stringify([o.retailerId,o.productId,o.condition,o.branchId]));}
export function localReportQuery(params:URLSearchParams){
  for(const key of params.keys())if(!['zip','retailer','limit'].includes(key)||params.getAll(key).length!==1)throw new LocalReportError('Unsupported or duplicate filter');
  const zip=params.get('zip')??'',retailer=params.get('retailer'),rawLimit=params.get('limit')??'10';
  if(!/^\d{5}$/.test(zip)||!/^([1-9]|1\d|20)$/.test(rawLimit)||retailer!==null&&!stores.has(retailer))throw new LocalReportError('Use a five-digit ZIP and a limit between 1 and 20');
  return {zip,retailer,limit:Number(rawLimit)};
}
