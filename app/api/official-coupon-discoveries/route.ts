import {readOfficialDiscoveries} from '../../../lib/storage';
import {officialDiscoveryQuery} from '../../../lib/official-coupon-discoveries';
export async function GET(request:Request){
  try{
    if(request.url.length>2048)throw new TypeError('Query too long');
    const params=new URL(request.url).searchParams;officialDiscoveryQuery([],params);
    return Response.json(officialDiscoveryQuery(await readOfficialDiscoveries(),params),{headers:{'Cache-Control':'private, no-cache','Vary':'Cookie'}});
  }catch(error){const invalid=error instanceof TypeError;return Response.json({error:invalid?'Check the coupon filters.':'Official coupons are refreshing. Try again shortly.'},{status:invalid?400:503,headers:{'Cache-Control':'no-store'}});}
}
