import {compareAddonEstimate} from '../lib/addon-estimates';
import type {CartInput,CartItem} from '../lib/cart-engine';
self.onmessage=(event:MessageEvent<{id:string;baseline:CartInput;addon:CartItem}>)=>{
  try{self.postMessage({id:event.data.id,result:compareAddonEstimate(event.data.baseline,event.data.addon)});}
  catch(error){self.postMessage({id:event.data.id,error:error instanceof Error?error.message:'Comparison unavailable.'});}
};
