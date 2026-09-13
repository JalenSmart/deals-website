import {readProductObservation} from '../../../lib/product-repository';
import {presentProduct} from '../../../lib/product-api';

export async function GET(request:Request){
  const headers={'Cache-Control':'private, no-store','Vary':'Cookie'},params=new URL(request.url).searchParams;
  if(params.size!==1||!/^wm1_[a-f0-9]{64}$/.test(params.get('id')??''))return Response.json({error:'Invalid product listing'},{status:400,headers});
  try{
    const observation=await readProductObservation(params.get('id')!);const product=observation?presentProduct(observation,Date.now()):null;
    if(!product)return Response.json({error:'This product observation is no longer current.'},{status:404,headers});
    return Response.json({ok:true,product},{headers});
  }catch{return Response.json({error:'This product could not be checked. Try again shortly.'},{status:503,headers:{...headers,'Retry-After':'3'}});}
}
