import {z} from 'zod';
import {authorize,BodyError,hmac,readBoundedText} from './security';
import {localCommandSchema,LocalReportError,localReportQuery} from './local-reports';
import type {LocalReportRepository} from './local-report-repository';

const headers={'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'};
type Dependencies={config:()=>Record<string,string|undefined>;repository:()=>LocalReportRepository;consumeLimit:(key:string,max:number,windowMs:number)=>Promise<boolean>};
export function createLocalReportApi(deps:Dependencies){
  const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{...headers,...(status===429?{'Retry-After':'60'}:status===503?{'Retry-After':'5'}:{})}});
  function fail(error:unknown){const status=error instanceof LocalReportError||error instanceof BodyError?error.status:error instanceof z.ZodError?400:503;return json({error:status===503?'Local reports are temporarily unavailable.':error instanceof z.ZodError?'Check the observation fields, dates and retailer product URL.':error instanceof Error?error.message:'Request failed'},status);}
  async function admin(request:Request){
    const secret=deps.config().LOCAL_REPORT_ADMIN_TOKEN;
    if(!secret||secret.length<32)throw new LocalReportError('Local report review is not configured',503);
    if(!await authorize(request,secret))throw new LocalReportError('Unauthorized',401);
    const origin=request.headers.get('origin');
    if(origin&&origin!==new URL(request.url).origin||request.headers.get('sec-fetch-site')==='cross-site')throw new LocalReportError('Cross-site requests are not accepted',403);
    if(!await deps.consumeLimit('local-reports:admin',60,60000))throw new LocalReportError('Review request limit reached. Try again shortly.',429);
  }
  return {
    async publicGet(request:Request){try{
      if(request.url.length>1000)throw new LocalReportError('Query is too long');
      const query=localReportQuery(new URL(request.url).searchParams),key=deps.config().ABUSE_HMAC_KEY;
      if(!key)throw new LocalReportError('Local reports are temporarily unavailable',503);
      const visitor=await hmac(request.headers.get('CF-Connecting-IP')||'unavailable',key);
      if(!await deps.consumeLimit('local-reports:read:'+visitor,40,60000)||!await deps.consumeLimit('local-reports:read:global',1000,60000))throw new LocalReportError('Please wait a moment before checking again.',429);
      return json(await deps.repository().publicPage(query));
    }catch(error){return fail(error);}},
    async adminGet(request:Request){try{
      await admin(request);
      if(request.url.length>1000)throw new LocalReportError('Query is too long');
      const params=new URL(request.url).searchParams;
      for(const key of params.keys())if(!['id','state','limit','beforeAt','beforeId'].includes(key)||params.getAll(key).length!==1)throw new LocalReportError('Unsupported or duplicate filter');
      if(params.has('id')){if([...params.keys()].length!==1)throw new LocalReportError('Use an ID without other filters');const id=z.string().uuid().parse(params.get('id')).toLowerCase();return json(await deps.repository().inspect(id));}
      const state=params.get('state')||'pending',limit=params.get('limit')||'20',beforeAt=params.get('beforeAt'),beforeId=params.get('beforeId');
      if(!['pending','approved','rejected','withdrawn'].includes(state)||!/^([1-9]|[1-4]\d|50)$/.test(limit))throw new LocalReportError('Invalid review filters');
      let before:undefined|{at:number;id:string};
      if(beforeAt!==null||beforeId!==null){if(!beforeAt||!/^\d{1,16}$/.test(beforeAt)||!Number.isSafeInteger(Number(beforeAt)))throw new LocalReportError('Invalid review cursor');before={at:Number(beforeAt),id:z.string().uuid().parse(beforeId).toLowerCase()};}
      return json(await deps.repository().list(state,Number(limit),before));
    }catch(error){return fail(error);}},
    async adminPost(request:Request){try{
      await admin(request);
      if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))throw new LocalReportError('Use application/json',415);
      const raw=await readBoundedText(request.body,12000);let body:unknown;
      try{body=JSON.parse(raw);}catch{throw new LocalReportError('Invalid JSON');}
      const command=localCommandSchema.parse(body),repository=deps.repository();
      return json(command.action==='submit'?await repository.submit(command):await repository.review(command));
    }catch(error){return fail(error);}},
  };
}
