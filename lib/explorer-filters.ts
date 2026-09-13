import {filterCategoryIds,type Category} from './catalog';
import type {FeedQuery} from './feed-query';
import {shoppingFiltersFromParams,writeShoppingFilters,type ShoppingFilters} from './shopping-filters';

export type ExplorerFilters={query:string;category:Category|'all';retailer:string;condition:FeedQuery['condition'];sort:FeedQuery['sort'];maxPrice:string;minDiscount:number;includeCoupons:boolean;sourceZip:string;priceContext:NonNullable<FeedQuery['priceContext']>} & ShoppingFilters;
export const defaultExplorerFilters:ExplorerFilters={query:'',category:'all',retailer:'all',condition:'all',sort:'best',maxPrice:'',minDiscount:0,includeCoupons:true,sourceZip:'',priceContext:'all'};
const sorts=['best','newest','discount','savings','price','price-desc','ending-soon'];
const conditions=['all','new','used','open-box','refurbished','unknown'];
export function maximumPrice(value:string):number|null {
  if(!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(value))return null;
  const amount=Number(value);return Number.isFinite(amount)&&amount>=0&&amount<1000000?amount:null;
}
export function readExplorerFilters(search:string):ExplorerFilters {
  const params=new URLSearchParams(search),result={...defaultExplorerFilters};
  const single=(key:string)=>params.getAll(key).length===1?params.get(key):null;
  const query=single('q'),category=single('category'),retailer=single('retailer'),condition=single('condition'),sort=single('sort'),price=single('maxPrice'),discount=single('minDiscount'),sourceZip=single('sourceZip');
  if(sourceZip!==null&&/^\d{5}$/.test(sourceZip))result.sourceZip=sourceZip;
  const priceContext=single('priceContext');
  if(priceContext&&['all','online-advertised','warehouse-advertised','source-location','unspecified'].includes(priceContext))result.priceContext=priceContext as ExplorerFilters['priceContext'];
  if(query!==null&&query.length<=160&&!/[\u0000-\u001f\u007f]/.test(query))result.query=query;
  if(category&&filterCategoryIds.includes(category as Category))result.category=category as Category;
  if(retailer&&/^[a-z][a-z0-9-]{0,63}$/.test(retailer))result.retailer=retailer;
  if(condition&&conditions.includes(condition))result.condition=condition as ExplorerFilters['condition'];
  if(sort&&sorts.includes(sort))result.sort=sort as ExplorerFilters['sort'];
  if(price!==null&&maximumPrice(price)!==null)result.maxPrice=String(maximumPrice(price));
  if(discount!==null&&/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(discount)&&Number(discount)<=100)result.minDiscount=Number(discount);
  if(single('includeCoupons')==='false')result.includeCoupons=false;
  return {...result,...shoppingFiltersFromParams(params,false)};
}
export function writeExplorerFilters(url:URL,filters:ExplorerFilters):URL {
  const result=new URL(url.href),values={q:filters.query,category:filters.category==='all'?'':filters.category,retailer:filters.retailer==='all'?'':filters.retailer,condition:filters.condition==='all'?'':filters.condition,sort:filters.sort==='best'?'':filters.sort,maxPrice:maximumPrice(filters.maxPrice)===null?'':String(maximumPrice(filters.maxPrice)),minDiscount:filters.minDiscount?String(filters.minDiscount):'',includeCoupons:filters.includeCoupons?'':'false',sourceZip:/^\d{5}$/.test(filters.sourceZip)?filters.sourceZip:''};
  for(const [key,value] of Object.entries(values))value?result.searchParams.set(key,value):result.searchParams.delete(key);
  if(filters.priceContext&&filters.priceContext!=='all')result.searchParams.set('priceContext',filters.priceContext);else result.searchParams.delete('priceContext');
  writeShoppingFilters(result.searchParams,filters);
  return result;
}
export function filterShareUrl(origin:string,filters:ExplorerFilters):string {
  return writeExplorerFilters(new URL('/',origin),filters).href;
}
