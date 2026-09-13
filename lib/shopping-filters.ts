import {shoppingFacetOptions} from './shopping-facets';
export const shoppingFilterKeys=['productType','ageRange','clothingSize','audience'] as const;
export type ShoppingFilterKey=typeof shoppingFilterKeys[number];
export type ShoppingFilters=Partial<Record<ShoppingFilterKey,readonly string[]>>;
export function canonicalShoppingFilters(value:Record<string,unknown>):ShoppingFilters{
  const result:ShoppingFilters={};
  for(const key of shoppingFilterKeys){
    const chosen=value[key];if(chosen===undefined)continue;
    const options=shoppingFacetOptions[key];
    if(!Array.isArray(chosen)||chosen.length>options.length||chosen.some(id=>typeof id!=='string'||!options.some(option=>option.id===id)))throw new TypeError(`Invalid ${key} filter`);
    const ids=options.filter(option=>chosen.includes(option.id)).map(option=>option.id);
    if(ids.length)result[key]=Object.freeze(ids);
  }
  return result;
}
export function shoppingFiltersFromParams(params:URLSearchParams,strict=true):ShoppingFilters{
  const result:ShoppingFilters={};
  for(const key of shoppingFilterKeys){
    if(!params.has(key))continue;
    try{
      const raw=params.get(key)!;
      if(params.getAll(key).length!==1||!raw||raw.length>500)throw new TypeError(`Invalid ${key} filter`);
      Object.assign(result,canonicalShoppingFilters({[key]:raw.split(',')}));
    }catch(error){if(strict)throw error;}
  }
  return result;
}
export function writeShoppingFilters(params:URLSearchParams,filters:ShoppingFilters){
  const values=canonicalShoppingFilters(filters);
  for(const key of shoppingFilterKeys){const ids=values[key];if(ids?.length)params.set(key,ids.join(','));else params.delete(key);}
}
export function hasShoppingFilters(filters:ShoppingFilters){return shoppingFilterKeys.some(key=>(filters[key]?.length||0)>0);}
