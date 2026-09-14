import {load} from 'cheerio';
import {request,normalize} from './retailer-core';
import type {CollectionBatch} from './providers';
import {createGroceryPublicParsers,ALDI_PRICE_DROPS,LIDL_DISCOVERY} from './grocery-public.mjs';

export const GROCERY={aldi:{intervalMs:600000,ttlMs:1800000},lidl:{intervalMs:120000,ttlMs:3600000}} as const;
const parsers=createGroceryPublicParsers(load);
type Inventory={v:1;pages:string[];next:number;discoveredAt:number};
const weeklyUrl=(value:unknown):value is string=>typeof value==='string'&&/^https:\/\/www\.lidl\.com\/c\/aw\d{2}-(?:fresh-deals|lidl-plus-deals|weekend-deals|weekend-super-sale)\/a\d+$/.test(value);
function readInventory(cursor:string|undefined,now:number):Inventory|null{
  if(!cursor||cursor.length>5000)return null;
  try{const value=JSON.parse(cursor);
    if(value?.v!==1||!Array.isArray(value.pages)||!value.pages.length||value.pages.length>12||!value.pages.every(weeklyUrl)||new Set(value.pages).size!==value.pages.length||!Number.isSafeInteger(value.next)||value.next<0||value.next>=value.pages.length||!Number.isSafeInteger(value.discoveredAt)||value.discoveredAt>now||now-value.discoveredAt>=900000)return null;
    return value;
  }catch{return null;}
}
export function createGroceryCollectors(fetchPage:typeof request=request,clock=Date.now){
  return {
    async aldi():Promise<CollectionBatch>{
      const parsed=parsers.parseAldi(await(await fetchPage(ALDI_PRICE_DROPS)).text(),{now:clock()});
      return {deals:parsed.deals.map(normalize),withdraw:parsed.withdraw,snapshot:false,message:`${parsed.deals.length} price drops · source delivery or pickup area shown on each offer`};
    },
    async lidl(cursor?:string):Promise<CollectionBatch>{
      const now=clock();let state=readInventory(cursor,now);
      if(!state){
        const pages=parsers.discoverLidlPages(await(await fetchPage(LIDL_DISCOVERY)).text());
        if(!pages.length||pages.length>12)throw Error('Lidl weekly offer links were missing or exceeded the supported page inventory');
        let previous:unknown;try{previous=JSON.parse(cursor||'{}').lastPage;}catch{}
        const previousIndex=typeof previous==='string'?pages.indexOf(previous):-1;
        state={v:1,pages,next:previousIndex<0?0:(previousIndex+1)%pages.length,discoveredAt:now};
      }
      const url=state.pages[state.next];
      const parsed=parsers.parseLidl(await(await fetchPage(url)).text(),{now:clock(),sourceUrl:url});
      return {deals:parsed.deals.map(normalize),withdraw:parsed.withdraw,snapshot:false,cursor:JSON.stringify({...state,next:(state.next+1)%state.pages.length,lastPage:url}),message:`Weekly offers page ${state.next+1}/${state.pages.length} · ${parsed.deals.length} regional offers · membership and price units retained`};
    },
  };
}
export const groceryCollectors=createGroceryCollectors();
