"use client";
import {ChevronDown} from 'lucide-react';
import {shoppingFacetOptions,extractShoppingFacets,type ShoppingFacetInput} from '../lib/shopping-facets';
import {shoppingFilterKeys,type ShoppingFilters,type ShoppingFilterKey} from '../lib/shopping-filters';
const labels={productType:'Product type',ageRange:'Age range',clothingSize:'Clothing size',audience:'Shop for'};
const babyTypes=new Set(['shirts','pants','outerwear','sleepwear','shoes','diapers','feeding','strollers','car-seats','nursery','toys']);
const clothingTypes=new Set(['shirts','pants','jeans','dresses','outerwear','underwear','activewear','sleepwear','shoes','accessories']);
export function ShoppingFilterPanel({category,filters,onChange}:{category:string;filters:ShoppingFilters;onChange:(key:ShoppingFilterKey,values:readonly string[])=>void}){
  const groups=shoppingFilterKeys.filter(key=>key!=='ageRange'||['all','kids','toys'].includes(category)||filters.ageRange?.length);
  return <section className="shopping-filter-panel" aria-label="Shopping filters">
    <div className="shopping-filter-groups">{groups.map(key=>{
      const selected=filters[key]||[];
      const choices=shoppingFacetOptions[key].filter(option=>key!=='productType'||selected.includes(option.id)||(['kids','toys'].includes(category)?babyTypes.has(option.id):['clothing','shoes'].includes(category)?clothingTypes.has(option.id):true));
      return <details className="shopping-filter-group" name="shopping-filter-group" key={key} onKeyDown={event=>{
        if(event.key!=='Escape'||!event.currentTarget.open)return;
        event.preventDefault();event.stopPropagation();event.currentTarget.open=false;
        event.currentTarget.querySelector('summary')?.focus();
      }}>
        <summary><span>{labels[key]}<small>{selected.length===1?shoppingFacetOptions[key].find(option=>option.id===selected[0])?.label:selected.length?`${selected.length} selected`:'Any'}</small></span><ChevronDown size={15}/></summary>
        <fieldset><legend className="sr-only">{labels[key]}</legend>{choices.map(option=><label key={option.id}><input type="checkbox" checked={selected.includes(option.id)} onChange={event=>onChange(key,event.target.checked?[...selected,option.id]:selected.filter(id=>id!==option.id))}/><span>{option.label}</span></label>)}{selected.length>0&&<button type="button" onClick={()=>onChange(key,[])}>Clear {labels[key].toLowerCase()}</button>}</fieldset>
      </details>;
    })}</div>
    <p>Matches details mentioned in listings. Confirm size options, fit and stock at the store.</p>
  </section>;
}
export function ProductShoppingDetails({deal}:{deal:ShoppingFacetInput}){
  const facets=extractShoppingFacets(deal);
  const sizes=[...new Set([...facets.clothingSize.map(match=>match.label),...facets.sizeDetails.map(detail=>detail.label)])];
  const ages=[...new Set(facets.ageRange.flatMap(match=>match.evidence.map(evidence=>evidence.text)))];
  if(!sizes.length&&!facets.ageRange.length)return null;
  return <section className="shopping-attributes" aria-label="Size and age details"><h3>Size & age details</h3><dl>{sizes.length>0&&<div><dt>Size mentioned</dt><dd>{sizes.join(', ')}</dd></div>}{ages.length>0&&<div><dt>Age range mentioned</dt><dd>{ages.join(', ')}</dd></div>}</dl><p>From the listing description. Check the exact option and current stock at the retailer.</p></section>;
}
