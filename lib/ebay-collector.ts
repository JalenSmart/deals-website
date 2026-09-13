import {parseEbayFeaturedSales} from './ebay-featured-sales.mjs';
import {request,normalize,classify} from './retailer-core';
import type {CollectionBatch} from './providers';

export async function ebayFeaturedSales():Promise<CollectionBatch>{
  const response=await request('https://www.ebay.com/deals');
  const batch=parseEbayFeaturedSales(await response.text());
  const observedAt=new Date().toISOString();
  return {
    deals:batch.deals.map(row=>normalize({...row,category:classify(row.title),
      condition:row.condition==='refurbished'?'refurbished':'unknown',availability:'unknown',priceContext:'online-advertised',
      firstSeen:observedAt,lastChecked:observedAt})),
    snapshot:false,withdraw:[],message:batch.message,
  };
}
