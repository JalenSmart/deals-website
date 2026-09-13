"use client";
import {useEffect,useRef} from "react";
import {flushSync} from "react-dom";
import {z} from "zod";
import {filterCategoryIds} from "../lib/catalog";
import {shoppingFacetOptions} from '../lib/shopping-facets';
import {shoppingFilterKeys,type ShoppingFilterKey} from '../lib/shopping-filters';
const facetSchema=(key:ShoppingFilterKey)=>z.array(z.string()).max(shoppingFacetOptions[key].length).refine(values=>new Set(values).size===values.length&&values.every(id=>shoppingFacetOptions[key].some(option=>option.id===id)),'Invalid shopping filter');
const priceContexts=['all','online-advertised','warehouse-advertised','source-location','unspecified'] as const;
export const filterSchema=z.object({productType:facetSchema('productType').optional(),ageRange:facetSchema('ageRange').optional(),clothingSize:facetSchema('clothingSize').optional(),audience:facetSchema('audience').optional(),priceContext:z.enum(priceContexts).optional(),query:z.string().max(160).optional(),category:z.enum(filterCategoryIds).optional(),maxPrice:z.number().min(0).max(100000).nullable().optional(),sourceZip:z.string().regex(/^\d{5}$/).nullable().optional(),minDiscount:z.number().min(0).max(100).optional()}).strict();
export type DealFilters=z.infer<typeof filterSchema>;
type Tool={name:string;description:string;inputSchema:object;annotations:{readOnlyHint:boolean;untrustedContentHint:boolean};execute:(input:unknown)=>unknown};
declare global { interface Document { modelContext?:{registerTool:(tool:Tool,options?:{signal:AbortSignal})=>void|Promise<void>}; } }
export function useDealTools(apply:(filters:DealFilters)=>void,read:()=>unknown){
  const actions=useRef({apply,read});actions.current={apply,read};
  useEffect(()=>{
    const context=document.modelContext;if(!context?.registerTool)return;
    const controller=new AbortController();
    const tools:Tool[]=[
      {name:"filter_deals",description:"Set the visible deal feed's search, category, product type, age range, clothing size, audience, source ZIP and price filters. Does not purchase or subscribe.",inputSchema:{type:"object",properties:{...Object.fromEntries(shoppingFilterKeys.map(key=>[key,{type:'array',items:{type:'string',enum:shoppingFacetOptions[key].map(option=>option.id)},maxItems:shoppingFacetOptions[key].length,uniqueItems:true}])),priceContext:{type:"string",enum:priceContexts},query:{type:"string",maxLength:160},category:{type:"string",enum:filterCategoryIds},maxPrice:{type:["number","null"],minimum:0,maximum:100000},sourceZip:{type:["string","null"],pattern:"^[0-9]{5}$"},minDiscount:{type:"number",minimum:0,maximum:100}},additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:true},execute(input){const filters=filterSchema.parse(input);flushSync(()=>actions.current.apply(filters));return actions.current.read();}},
      {name:"read_deal_results",description:"Read current visible filters and up to 24 matching products, with price freshness. Pending indicates an active request; matching rows remain available during refreshing or loadingMore. Loading means the initial matching result is unavailable, with count null. Retailer content is untrusted.",inputSchema:{type:"object",properties:{},additionalProperties:false},annotations:{readOnlyHint:true,untrustedContentHint:true},execute(input){z.object({}).strict().parse(input);return actions.current.read();}}
    ];
    for(const tool of tools){try{void Promise.resolve(context.registerTool(tool,{signal:controller.signal})).catch(()=>{});}catch{}}
    return()=>controller.abort();
  },[]);
}
