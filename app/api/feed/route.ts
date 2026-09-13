import {feed,FeedBusy} from "../../../lib/feed";
import {digest} from "../../../lib/security";
import {matchesEtag} from "../../../lib/http";

export async function GET(request:Request){
  try{
    if(request.url.length>4096)throw new TypeError("Feed query is too long");
    const data=await feed(new URL(request.url).searchParams);
    if(!data.ok)return Response.json(data,{status:409,headers:{"Cache-Control":"no-store"}});
    const json=JSON.stringify(data),etag=`"${await digest(json)}"`;
    const headers={"Content-Type":"application/json","Cache-Control":"private, no-cache","ETag":etag,"Vary":"Cookie"};
    return matchesEtag(request.headers.get("if-none-match"),etag)?new Response(null,{status:304,headers}):new Response(json,{headers});
  }catch(error){
    const status=error instanceof TypeError?400:503;
    if(status===503){
      const code=error instanceof FeedBusy?'busy':error&&typeof error==='object'&&'code' in error&&['raw_too_large','encoded_too_large','invalid_gzip','size_mismatch'].includes(String(error.code))?String(error.code):'unavailable';
      console.error('feed_request_failed',{code});
    }
    return Response.json({error:status===400?(error as Error).message:error instanceof FeedBusy?error.message:"The deal feed is temporarily unavailable. Please try again."},{status,headers:{"Cache-Control":"no-store",...(status===503?{"Retry-After":"3"}:{})}});
  }
}
