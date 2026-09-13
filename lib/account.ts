import {createAccountApi} from "./account-core.js";
import {config,consumeLimit,claim,release} from "./storage";
import {readBoundedText} from "./security";
import {retailerDirectory,nearbyBrands} from "./stores";
export const accountApi=createAccountApi({
  config,consumeLimit,claim,release,readBoundedText,
  allowedStores:[...retailerDirectory,...nearbyBrands].map(s=>s.id),
  clientAddress:(request:Request)=>request.headers.get("cf-connecting-ip")||"local",
});
