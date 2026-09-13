import type {Deal} from './catalog';
export function giveawayLabel(deal:Pick<Deal,'source'|'giveawayType'>){
  if(deal.source!=='gamerpower')return null;
  return deal.giveawayType==='game'?'Game giveaway':deal.giveawayType==='loot'?'DLC / in-game item':deal.giveawayType==='playtest'?'Playtest access':null;
}
