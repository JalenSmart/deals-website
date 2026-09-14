import {listRecords} from '../../../lib/storage';
import {retailerPromotionQuery,type RetailerPromotionFeed} from '../../../lib/retailer-promotions';
export async function GET(request:Request){
  try{
    if(request.url.length>2048)throw new TypeError('Query too long');
    const params=new URL(request.url).searchParams;retailerPromotionQuery([],params);
    return Response.json(retailerPromotionQuery(await listRecords<RetailerPromotionFeed>('retailer-promotions'),params),{headers:{'Cache-Control':'private, no-cache','Vary':'Cookie'}});
  }catch(error){const invalid=error instanceof TypeError;return Response.json({error:invalid?'Check the promotion filters.':'Store promotions are refreshing. Try again shortly.'},{status:invalid?400:503,headers:{'Cache-Control':'no-store'}});}
}
