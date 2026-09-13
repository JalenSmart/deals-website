import {priceConditionNotes,type CartPriceConditions} from '../lib/cart-price-conditions';
export default function PriceConditions({value}:{value?:CartPriceConditions}){
  const notes=priceConditionNotes(value);
  return notes.length?<ul className="wcp-price-conditions" aria-label="Saved price conditions">{notes.map(note=><li key={note}>{note}</li>)}</ul>:null;
}
