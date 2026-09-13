export type CartPriceConditions = Readonly<{
  condition?: 'new'|'used'|'open-box'|'refurbished'|'unknown';
  membershipRequired?: boolean;
  priceContext?: 'source-location'|'warehouse-advertised'|'online-advertised';
  sourceLocation?: Readonly<{postalCode?:string;city?:string;state?:string;storeId?:string}>;
}>;
const conditionKeys=['condition','membershipRequired','priceContext','sourceLocation'] as const;
const locationKeys=['postalCode','city','state','storeId'] as const;
function fail():never{throw new TypeError('Invalid saved price conditions.');}
function record(value:unknown,fields:readonly string[]):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))fail();
  const proto=Object.getPrototypeOf(value);if(proto!==Object.prototype&&proto!==null)fail();
  const output:Record<string,unknown>={};
  for(const key of Reflect.ownKeys(value)){
    const descriptor=Object.getOwnPropertyDescriptor(value,key)!;
    if(typeof key!=='string'||!fields.includes(key)||!Object.hasOwn(descriptor,'value'))fail();
    output[key]=descriptor.value;
  }
  return output;
}
export function normalizePriceConditions(value:unknown):CartPriceConditions|undefined{
  if(value===undefined)return undefined;
  const row=record(value,conditionKeys),result:{condition?:CartPriceConditions['condition'];membershipRequired?:boolean;priceContext?:CartPriceConditions['priceContext'];sourceLocation?:CartPriceConditions['sourceLocation']}={};
  if(Object.hasOwn(row,'condition')){if(!['new','used','open-box','refurbished','unknown'].includes(row.condition as string))fail();result.condition=row.condition as CartPriceConditions['condition'];}
  if(Object.hasOwn(row,'membershipRequired')){if(typeof row.membershipRequired!=='boolean')fail();result.membershipRequired=row.membershipRequired;}
  if(Object.hasOwn(row,'priceContext')){if(!['source-location','warehouse-advertised','online-advertised'].includes(row.priceContext as string))fail();result.priceContext=row.priceContext as CartPriceConditions['priceContext'];}
  if(Object.hasOwn(row,'sourceLocation')){
    const location=record(row.sourceLocation,locationKeys),clean:Record<string,string>={};
    for(const key of locationKeys)if(Object.hasOwn(location,key)){
      const text=location[key],limit=key==='storeId'?200:key==='postalCode'?10:120;
      if(typeof text!=='string'||!text.trim()||text!==text.trim()||text.length>limit||/[\u0000-\u001f\u007f]/.test(text))fail();
      if(key==='postalCode'&&!/^\d{5}(?:-\d{4})?$/.test(text))fail();clean[key]=text;
    }
    if(Object.keys(clean).length)result.sourceLocation=Object.freeze(clean);
  }
  return Object.keys(result).length?Object.freeze(result):undefined;
}
export function priceConditionsFromProduct(value:unknown):CartPriceConditions|undefined{
  if(!value||typeof value!=='object'||Array.isArray(value))fail();
  const selected:Record<string,unknown>={};
  for(const key of conditionKeys){
    const descriptor=Object.getOwnPropertyDescriptor(value,key);
    if(!descriptor)continue;if(!Object.hasOwn(descriptor,'value'))fail();selected[key]=descriptor.value;
  }
  return normalizePriceConditions(selected);
}
export function priceConditionNotes(value:CartPriceConditions|undefined):string[]{
  const conditions=normalizePriceConditions(value);if(!conditions)return [];
  const notes:string[]=[];
  if(conditions.condition&&conditions.condition!=='new')notes.push(conditions.condition==='unknown'?'Item condition was not supplied with this saved price.':`Saved price is for an item in ${conditions.condition.replace('-',' ')} condition.`);
  if(conditions.membershipRequired)notes.push('This saved price requires membership. Confirm that you qualify before buying.');
  if(conditions.priceContext==='warehouse-advertised')notes.push('Warehouse-advertised price; online prices may differ.');
  if(conditions.priceContext==='online-advertised')notes.push('Online-advertised price; store prices may differ.');
  const location=conditions.sourceLocation;
  if(location){const label=[location.city,location.state,location.postalCode,location.storeId?`Store ${location.storeId}`:null].filter(Boolean).join(' · ');notes.push(`Source-reported area: ${label}. Confirm the price and stock at your chosen store.`);}
  else if(conditions.priceContext==='source-location')notes.push('Source-area price; the exact area was not supplied. Confirm your chosen store’s price and stock.');
  return notes;
}
