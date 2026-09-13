import {readProductObservations} from './product-repository';
import {currentProduct,type ProductObservation} from './product-domain';
import {projectCouponCandidates,type CouponCandidateRow} from './coupon-catalog';
import {digest} from './security';

export async function projectProductCoupons(observations:readonly ProductObservation[],now:number):Promise<CouponCandidateRow[]>{
  const groups=await Promise.all(observations.map(async observation=>{
    const product=currentProduct(observation,now);if(!product)return [];
    // Project each exact listing separately; the deals feed is keyed only by item.
    return Promise.all(projectCouponCandidates([product],{now}).map(async row=>({...row,id:observation.listingKey+':'+await digest(row.id),catalogListingId:observation.listingKey})));
  }));return groups.flat();
}
export async function productCoupons(keys:readonly string[],now:number){return projectProductCoupons(await readProductObservations(keys,now),now);}
