import {config,readDeal,readPriceHistory} from "../../../lib/storage";
import {emptyHistory} from "../../../lib/price-history";
import {publicImages} from "../../../lib/public-images";
import {isCurrentOffer} from "../../../lib/deal-freshness";
import {digest} from "../../../lib/security";
import {matchesEtag} from "../../../lib/http";

export async function GET(request:Request){
  const headers={"Cache-Control":"private, no-cache","Content-Type":"application/json","Vary":"Cookie"};
  const params=new URL(request.url).searchParams,id=params.get("id");
  if(params.size!==1||!id||id.length>300||/[\u0000-\u001f\u007f]/.test(id))return Response.json({error:"Invalid deal ID"},{status:400,headers});
  try{
    const deal=await readDeal(id);
    if(!deal||!isCurrentOffer(deal,Date.now()))return Response.json({error:"Offer unavailable"},{status:404,headers});
    const history=await readPriceHistory(deal).catch(()=>emptyHistory("unavailable"));
    if(!isCurrentOffer(deal,Date.now()))return Response.json({error:"Offer unavailable"},{status:404,headers});
    const allowed=new Set((config().IMAGE_SOURCE_PERMISSIONS||"").split(",").map(s=>s.trim()));
    const json=JSON.stringify({deal:publicImages(deal,allowed),history}),etag=`"${await digest(json)}"`;
    return matchesEtag(request.headers.get("if-none-match"),etag)?new Response(null,{status:304,headers:{...headers,ETag:etag}}):new Response(json,{headers:{...headers,ETag:etag}});
  }catch{return Response.json({error:"This offer could not be checked. Please try again."},{status:503,headers});}
}
