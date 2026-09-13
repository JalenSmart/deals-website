import {z} from "zod";
import {authorize,readBoundedText,BodyError} from "../../../lib/security";
import {config,claim,release,getRecord,putRecord,writeDeals,withdrawDeals,consumeLimit,listRecords} from "../../../lib/storage";
import {normalize,validDeal} from "../../../lib/providers";
import {changed,type ScanStatus} from "../../../lib/scanner";
const item=z.object({title:z.string().min(3).max(1000),url:z.string().url().max(1200),image:z.string().max(1500),price:z.number().min(0).max(100000),originalPrice:z.number().min(0).max(100000).nullable(),coupon:z.string().max(1000).nullable()}).strict();
const schema=z.object({action:z.enum(["claim","publish","fail"]),lease:z.string().uuid().optional(),items:z.array(item).max(500).optional(),scope:z.string().max(100).optional()}).strict();
export async function POST(request:Request){
  if(!await authorize(request,config().SCANNER_TOKEN))return Response.json({error:"Unauthorized"},{status:401});
  try{
    if(!await consumeLimit("collector:ingress",30,60000))return Response.json({error:"Collector request budget reached"},{status:429});
    const parsed=schema.safeParse(JSON.parse(await readBoundedText(request.body,700000)));
    if(!parsed.success)return Response.json({error:"Invalid collector payload"},{status:400});
    const p=parsed.data;const source="carters";const lock="browser:carters";
    if(p.action==="claim"){
      const status=await getRecord<ScanStatus>("source:carters");
      if(status&&status.nextCheck>Date.now())return Response.json({claimed:false,nextCheck:status.nextCheck});
      const lease=crypto.randomUUID();if(!await claim(lock,lease,180000))return Response.json({claimed:false,nextCheck:Date.now()+30000});
      const current=await getRecord<ScanStatus>("source:carters");if(current&&current.nextCheck>Date.now()){await release(lock,lease);return Response.json({claimed:false,nextCheck:current.nextCheck});}
      await putRecord("collector:carters:lease","private",{lease},Date.now()+180000);return Response.json({claimed:true,lease});
    }
    const active=await getRecord<{lease:string}>("collector:carters:lease");
    if(!p.lease||active?.lease!==p.lease)return Response.json({error:"Expired collector lease"},{status:409});
    try{
      const now=new Date().toISOString();
      if(p.action==="fail"){await putRecord("source:carters","source",{id:source,name:"Carter’s",state:"error",count:0,checkedAt:now,message:"Browser collector could not read products. Waiting before retry.",nextCheck:Date.now()+300000,failures:1});await changed();return Response.json({ok:true});}
      if(!p.items?.length)return Response.json({error:"No products supplied"},{status:400});
      const deals=p.items.map(row=>normalize({...row,id:`carters-${new URL(row.url).pathname.split("/").at(-1)}`,source,retailer:"Carter’s",retailerId:"carters",category:"kids",availability:"unknown",reference:"Manufacturer suggested retail price",note:"Size and color availability varies."})).filter(d=>validDeal(d)&&d.originalPrice!==null&&d.originalPrice>d.price);
      const scope=p.scope||"catalog";const recordKey=`collector:carters:scope:${scope}`;const old=await getRecord<string[]>(recordKey);
      await writeDeals(deals,600000);
      const priorIds=Array.isArray(old)?old:(old as unknown as {ids:string[]}|null)?.ids||[];
      const memberships=await listRecords<{scope:string;ids:string[]}>("collector-scope");
      const elsewhere=new Set(memberships.filter(s=>s.scope!==scope).flatMap(s=>s.ids));
      await withdrawDeals(priorIds.filter(id=>!deals.some(d=>d.id===id)&&!elsewhere.has(id)));
      await putRecord(recordKey,"collector-scope",{scope,ids:deals.map(d=>d.id)},Date.now()+600000);
      await putRecord("source:carters","source",{id:source,name:"Carter’s",state:"live",count:deals.length,checkedAt:now,lastSuccess:now,message:`Browser catalog discovery · ${scope}`,nextCheck:Date.now()+30000,failures:0});await changed();return Response.json({ok:true,count:deals.length});
    }finally{await putRecord("collector:carters:lease","private",{},Date.now());await release(lock,p.lease);}
  }catch(error){return Response.json({error:error instanceof BodyError?error.message:"Collector temporarily unavailable"},{status:error instanceof BodyError?error.status:503});}
}
