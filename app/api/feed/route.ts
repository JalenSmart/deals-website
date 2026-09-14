import {feed,FeedBusy} from "../../../lib/feed";
import {digest} from "../../../lib/security";
import {matchesEtag} from "../../../lib/http";
import {createFeedTiming,type FeedFailure} from "../../../lib/feed-timing";
import {createFeedJob} from '../../../lib/feed-lifecycle';
import {waitUntil} from 'cloudflare:workers';

export async function GET(request:Request){
  const timing=createFeedTiming('request');
  let finalStatus:200|304|400|409|499|503=503;
  try{
    const job=createFeedJob(12000,()=>new FeedBusy('The feed is taking longer than expected. Try again in a moment.','request_timeout'),async scope=>{
      if(request.url.length>4096)throw new TypeError("Feed query is too long");
      const data=await feed(new URL(request.url).searchParams,timing,scope);
      scope.check();
      if(!data.ok){finalStatus=409;return Response.json(data,{status:409,headers:{"Cache-Control":"no-store"}});}
      const json=timing.sync('serialize',()=>JSON.stringify(data)),etag=`"${await timing.async('etag',()=>digest(json))}"`;
      scope.check();
      const headers={"Content-Type":"application/json","Cache-Control":"private, no-cache","ETag":etag,"Vary":"Cookie"};
      const unchanged=matchesEtag(request.headers.get("if-none-match"),etag);
      finalStatus=unchanged?304:200;
      return unchanged?new Response(null,{status:304,headers}):new Response(json,{headers});
    },request.signal);
    waitUntil(job.drain);
    return await job.result;
  }catch(error){
    if(request.signal.aborted){finalStatus=499;return new Response(null,{status:499,headers:{'Cache-Control':'no-store'}});}
    const status=error instanceof TypeError?400:503;finalStatus=status;
    if(status===503){
      const code:FeedFailure=error instanceof FeedBusy?error.reason:error&&typeof error==='object'&&'code' in error&&['raw_too_large','encoded_too_large','invalid_gzip','size_mismatch'].includes(String(error.code))?String(error.code) as FeedFailure:'unavailable';
      timing.failure(code);
    }
    return Response.json({error:status===400?(error as Error).message:error instanceof FeedBusy?error.message:"The deal feed is temporarily unavailable. Please try again."},{status,headers:{"Cache-Control":"no-store",...(status===503?{"Retry-After":"3"}:{})}});
  }finally{timing.finish(finalStatus);}
}
