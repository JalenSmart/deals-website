import {parseEbayFeatured} from './ebay-featured.mjs';
import {ebayCardImages} from './ebay-images.mjs';

export function parseEbayFeaturedSales(html) {
  const batch=parseEbayFeatured(html);
  const images=ebayCardImages(html);
  const deals=batch.deals.filter(row=>Number.isFinite(row.originalPrice)&&row.originalPrice>row.price).map(row=>{
    const candidates=images.get(row.productIdentity.itemId)||[];
    return candidates.length?{...row,image:candidates[0],...(candidates.length>1?{imageFallbacks:candidates.slice(1,5)}:{})}:row;
  });
  return {...batch,deals,snapshot:false,withdraw:[],
    message:`Featured eBay discounts only · ${deals.length} qualifying from ${batch.uniqueObserved} listing identities · seller, exact options and checkout availability unverified`};
}
