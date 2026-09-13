import { scan } from "../../../lib/scanner";
import { config } from "../../../lib/storage";
import { authorize } from "../../../lib/security";
export async function POST(request:Request) {
  if(!await authorize(request,config().SCANNER_TOKEN))return Response.json({error:"Unauthorized"},{status:401});
  try{return Response.json(await scan());}catch{return Response.json({error:"Scanner storage is unavailable"},{status:503});}
}
