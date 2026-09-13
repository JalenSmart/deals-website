import {couponFeed} from '../../../lib/coupon-feed';
import {digest} from '../../../lib/security';
import {matchesEtag} from '../../../lib/http';
export async function GET(request:Request){
  try{
    if(request.url.length>8192)throw new TypeError('Coupon query is too long');
    const data=await couponFeed(new URL(request.url).searchParams),json=JSON.stringify(data),etag=`"${await digest(json)}"`;
    const headers={'Content-Type':'application/json','Cache-Control':'private, no-cache','ETag':etag,'Vary':'Cookie'};
    return matchesEtag(request.headers.get('if-none-match'),etag)?new Response(null,{status:304,headers}):new Response(json,{headers});
  }catch(error){
    const status=error instanceof TypeError||error instanceof RangeError?400:503;
    return Response.json({error:status===400?'Check the coupon search and filters.':'Coupons are refreshing. Try again in a moment.'},{status,headers:{'Cache-Control':'no-store',...(status===503?{'Retry-After':'3'}:{})}});
  }
}
