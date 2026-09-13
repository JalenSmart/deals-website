import {request,normalize,classify,SourceError} from "./retailer-core";
import type {CollectionBatch} from "./providers";
let connection:{url:string;key:string;until:number}|null=null;
export function parseWoot(data:any):CollectionBatch{
  const result=data.data?.searchOffers;if(data.errors?.length||!Array.isArray(result?.Offers))throw new Error("Woot returned an incomplete collection");
  const deals=result.Offers.flatMap((p:any)=>{
    const items=(p.Items||[]).filter((i:any)=>typeof i.SalePrice==="number"&&Number.isFinite(i.SalePrice)&&i.SalePrice>=0);
    if(p.SoldOut||!items.length||items.some((i:any)=>i.SalePrice!==items[0].SalePrice||i.ListPrice!==items[0].ListPrice)||!(items[0].ListPrice>items[0].SalePrice))return [];
    const item=items[0];const condition=item.Attributes?.find((a:any)=>a.Key==="Condition")?.Value||"";
    const photos=[...(p.Photos||[])].filter((i:any)=>typeof i.Url==='string'&&i.Url.startsWith('https://')).sort((a:any,b:any)=>{
      const pixels=(i:any)=>Number.isFinite(i.Width)&&Number.isFinite(i.Height)&&i.Width>0&&i.Height>0?i.Width*i.Height:0;
      return pixels(b)-pixels(a);
    });
    const photo=photos[0];
    const title=p.Title;const category=classify(title);
    return [normalize({id:"woot-"+p.Id,source:"woot",retailer:"Woot",retailerId:"woot",title,category,price:item.SalePrice,originalPrice:item.ListPrice,image:photo?.Url||"",imageFallbacks:[...new Set(photos.slice(1).map((i:any)=>i.Url) as string[])].slice(0,4),url:`https://${p.Site.Hostname}/offers/${p.Slug}`,condition:/refurb/i.test(condition)?"refurbished":/open.?box/i.test(condition)?"open-box":/used|like.new/i.test(condition)?"used":/^new$/i.test(condition)?"new":"unknown",availability:"unknown",endsAt:p.EndDate&&Number.isFinite(Date.parse(p.EndDate))?new Date(p.EndDate).toISOString():null,reference:"Woot reference price supplied by vendor or Amazon",note:`${condition?condition+". ":""}Confirm variant stock at Woot. Prime shipping benefits are separate from the listed item price.`})];
  });
  const accepted=new Set(deals.map((d: {id:string})=>d.id));
  return {deals,withdraw:result.Offers.map((p:any)=>"woot-"+p.Id).filter((id:string)=>!accepted.has(id)),snapshot:false,message:`Public storefront discovery · ${result.Offers.length} offers checked`};
}
export async function woot(cursor?:string):Promise<CollectionBatch>{
  if(!connection||connection.until<Date.now()){
    const html=await(await request("https://www.woot.com/alldeals")).text();const match=html.match(/window\.__WOOT_GQL__\s*=\s*\{\s*url:\s*"([^"]+)",\s*apiKey:\s*"([^"]+)"/);
    if(!match)throw new Error("Woot storefront connection is unavailable");
    const url=new URL(match[1]);if(url.protocol!=="https:"||url.hostname!=="d24qg5zsx8xdc4.cloudfront.net"||url.pathname!=="/graphql")throw new Error("Woot connection changed; adapter update required");
    connection={url:url.href,key:match[2],until:Date.now()+600000};
  }
  let skip=0;try{const state=JSON.parse(cursor||"{}");if(Number.isInteger(state.skip)&&state.skip>=0&&state.skip<100000)skip=state.skip;}catch{}
  const fetchPage=async(offset:number)=>{
    const query=`{searchOffers(Filter:{Categories:["home","tech","pc","tools","sport","grocery","shirt","sellout"],IsSoldOut:{exclude:true}},Sort:NewestFirst,Limit:60,Skip:${offset}){TotalHits Offers{Id Title Slug SoldOut EndDate Photos{Width Height Url} Items{ListPrice SalePrice Attributes{Key Value}} Site{Hostname Name Tags}}}}`;
    const endpoint=new URL(connection!.url);endpoint.searchParams.set("query",query);
    return await(await request(endpoint.href,{headers:{"x-api-key":connection!.key}})).json() as any;
  };
  try{
    // Recheck the newest page each cycle while an independent cursor explores older listings.
    const head=await fetchPage(0);const data=skip>0?await fetchPage(skip):head;
    const fresh=parseWoot(head),deep=parseWoot(data),total=Number(data.data.searchOffers.TotalHits);
    const deals=[...new Map([...deep.deals,...fresh.deals].map(d=>[d.id,d])).values()];
    const accepted=new Set(deals.map(d=>d.id));
    const withdraw=[...new Set([...(deep.withdraw||[]),...(fresh.withdraw||[])])].filter(id=>!accepted.has(id));
    return {deals,withdraw,snapshot:false,cursor:JSON.stringify({skip:skip+60<total?skip+60:60}),message:`Newest 60 checked each cycle · catalog ${skip+1}–${Math.min(skip+60,total)} of ${total} offers`};
  }catch(error){connection=null;throw error instanceof SourceError?error:new Error("Woot storefront unavailable");}

}
