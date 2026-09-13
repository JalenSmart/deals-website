import type {CartLine} from './cart-state';
export type CartEdit = Pick<CartLine,'title'|'quantity'|'unitPriceCents'>;

export function applyCartEdit(item: CartLine, patch: CartEdit): CartLine {
  const title = patch.title.trim();
  const renamed = title !== item.title;
  const repriced = patch.unitPriceCents !== item.unitPriceCents;
  return {...item,title,quantity:patch.quantity,unitPriceCents:patch.unitPriceCents,
    ...(renamed ? {itemId:null,sellerId:null,variantId:null,listingOfferId:null,referenceIds:[],priceConditions:undefined} : {}),
    ...(renamed || repriced ? {entrySource:'manual' as const,checkedAt:null} : {})};
}
