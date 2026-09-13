import {readDeal,config,consumeLimit} from "../../../lib/storage";
import {after} from "next/server";
import {outbound} from "../../../lib/affiliate";
export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
  const {id}=await context.params;if(id.length>600)return new Response("Offer not found",{status:404});
  try{const deal=await readDeal(id);if(!deal)return new Response("This offer has expired or is no longer available. Return to Price Deals for current offers.",{status:404});
    const url=outbound(deal,config().AFFILIATE_TEMPLATES);if(!url)return new Response("This retailer link is unavailable.",{status:422});
    after(async()=>{try{if(await consumeLimit("click-budget",200,60000))await consumeLimit(`click:${new Date().toISOString().slice(0,10)}:${deal.id}`,100000,86400000);}catch{}});
    return new Response(null,{status:302,headers:{Location:url,"Cache-Control":"no-store","Referrer-Policy":"strict-origin-when-cross-origin"}});
  }catch{return new Response("This offer is temporarily unavailable. Please try again.",{status:503});}
}
