import type {Deal} from "./catalog";
export function publicImages(deal:Deal,allowed:ReadonlySet<string>):Deal{
  return allowed.has("*")||allowed.has(deal.source)?deal:{...deal,image:"",imageFallbacks:[]};
}
