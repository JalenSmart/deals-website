import {listRecords} from '../../../lib/storage';
import type {PublisherFeed} from '../../../lib/dealnews';
import {publisherQuery} from '../../../lib/publisher-query';
export async function GET(request:Request){
  try{
    if(request.url.length>2048)throw new TypeError('Query too long');
    const params=new URL(request.url).searchParams;
    publisherQuery([],params);
    const data=publisherQuery(await listRecords<PublisherFeed>('publisher-feed'),params);
    return Response.json(data,{headers:{'Cache-Control':'private, no-cache','Vary':'Cookie'}});
  }catch(error){const invalid=error instanceof TypeError;return Response.json({error:invalid?'Check the offer filters.':'Publisher offers are refreshing. Try again shortly.'},{status:invalid?400:503,headers:{'Cache-Control':'no-store'}});}
}
