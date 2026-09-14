import {normalize,type CartState,type CartLine} from './cart-state';
import {prepareProductLine,type SelectedListing} from './product-selection';

export type CartMatchTarget={key:string;basis:string;title:string;query:string};
export function createCartMatchTarget(line:CartLine):CartMatchTarget{
  const checked=normalize({version:1,retailer:'walmart',items:[line]});if(!checked.ok)throw new Error('Review this list item before matching it.');
  const item=checked.value.items[0],words=item.title.normalize('NFKC').match(/[\p{L}\p{N}]+/gu)||[];
  const terms:string[]=[];for(const word of words){if(word.length>40)continue;if(terms.length===6||[...terms,word].join(' ').length>160)break;terms.push(word);}
  const nameQuery=terms.join(' ');
  // Keep numeric names out of the product API's exact item-ID lookup.
  const query=item.itemId||(/^[1-9]\d{0,19}$/.test(nameQuery)?`"${nameQuery}"`:nameQuery);if(!query)throw new Error('Edit this item to include a searchable product name.');
  return {key:item.key,basis:JSON.stringify(item),title:item.title,query};
}
/** A chosen listing replaces one unchanged request, never an additional basket line. */
export function replaceCartProductMatch(current:CartState,target:CartMatchTarget,selected:SelectedListing,detail:unknown,now:number):CartState{
  const checked=normalize(current);if(!checked.ok)throw new Error('Review the current basket before matching this item.');
  const prior=checked.value.items.find(item=>item.key===target.key);
  if(!prior||JSON.stringify(prior)!==target.basis)throw new Error('This list item changed. Choose Find Walmart match again.');
  const line={...prepareProductLine(selected,detail,now,prior.key),quantity:prior.quantity};
  const result=normalize({...checked.value,items:checked.value.items.map(item=>item.key===prior.key?line:item)});
  if(!result.ok)throw new Error(result.errors.map(error=>error.message).join(' '));
  return result.value;
}
