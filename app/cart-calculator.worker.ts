import {evaluateCart,type CartInput} from '../lib/cart-engine';

self.onmessage=(event:MessageEvent<{id:string;input:CartInput}>)=>{
  try{self.postMessage({id:event.data.id,result:evaluateCart(event.data.input)});}
  catch(error){self.postMessage({id:event.data?.id,error:error instanceof Error?error.message:'This basket could not be calculated.'});}
};
