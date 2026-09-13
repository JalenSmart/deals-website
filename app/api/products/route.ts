import {productFilters,decodeProductCursor,encodeProductCursor,presentProduct,ProductCursorError} from '../../../lib/product-api';
import {readProductPage} from '../../../lib/product-repository';
import {config,getRecord} from '../../../lib/storage';
import type {ScanStatus} from '../../../lib/scanner';

export async function GET(request:Request){
  const headers={'Cache-Control':'private, no-store','Vary':'Cookie'};
  try{
    if(request.url.length>4096)throw new TypeError('Product query is too long');
    const filters=productFilters(new URL(request.url).searchParams),now=Date.now(),secret=config().SCANNER_TOKEN??'';
    const {cursor,expiresAt}=await decodeProductCursor(filters.cursor,filters.query,filters.limit,secret,now);
    const [page,status]=await Promise.all([readProductPage(filters.query,cursor,filters.limit,now),getRecord<ScanStatus>('source:walmart')]);
    const rows=page.observations.map(row=>presentProduct(row,Date.now())).filter(Boolean);
    return Response.json({ok:true,rows,nextCursor:page.nextCursor?await encodeProductCursor(page.nextCursor,filters.limit,expiresAt,secret):null,asOf:now,source:{state:status?.state??'pending',...(status?.lastSuccess?{lastSuccess:status.lastSuccess}:{})}},{headers});
  }catch(error){
    const status=error instanceof ProductCursorError?409:error instanceof TypeError||error instanceof RangeError?400:503;
    return Response.json({ok:false,...(status===409?{code:'RESET_REQUIRED'}:{}),error:status===400?'Check the product search and filters.':status===409?'Refresh product results to continue.':'Product search is temporarily unavailable. Your manual basket still works.'},{status,headers:{...headers,...(status===503?{'Retry-After':'3'}:{})}});
  }
}
