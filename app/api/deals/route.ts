import { catalog, revision, scan } from "../../../lib/scanner";
import { after } from "next/server";
import {matchesEtag} from "../../../lib/http";
let cache:{json:string;etag:string;at:number}|null=null;
let pending:Promise<void>|null=null;
async function update(){
  const version=`${await revision()}:${Math.floor(Date.now()/30000)}`;
  if(!cache||cache.etag!==`"${version}"`||Date.now()-cache.at>10000){
    const data=await catalog();
    cache={json:JSON.stringify(data),etag:`"${version}"`,at:Date.now()};
    if(!data.scanning)after(()=>scan().then(()=>{}).catch(()=>{}));
  }else cache.at=Date.now();
}
export async function GET(request:Request) {
  try {
    if(!cache||Date.now()-cache.at>2000){
      if(!pending)pending=update().finally(()=>{pending=null;});
      await pending;
    }
    const headers={"Cache-Control":"private, no-cache","ETag":cache!.etag,"Content-Type":"application/json","Vary":"Cookie"};
    if(matchesEtag(request.headers.get("if-none-match"),cache!.etag))return new Response(null,{status:304,headers});
    return new Response(cache!.json,{headers});
  }catch{return Response.json({error:"The deal feed is temporarily unavailable"},{status:503,headers:{"Cache-Control":"no-store"}});}
}
