import { parseScanLane } from "../../../lib/scan-lanes";
import { scan } from "../../../lib/scanner";
import { config } from "../../../lib/storage";
import { authorize } from "../../../lib/security";
export async function POST(request:Request) {
  if(!await authorize(request,config().SCANNER_TOKEN))return Response.json({error:"Unauthorized"},{status:401});
  const lane=parseScanLane(new URL(request.url).searchParams);
  if(lane===null)return Response.json({error:"Invalid scan lane"},{status:400});
  try{return Response.json(await scan(lane));}catch{return Response.json({error:"Scanner storage is unavailable"},{status:503});}
}
