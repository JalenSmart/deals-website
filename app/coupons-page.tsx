"use client";
import {useEffect,useRef,useState} from 'react';
import {Moon,Sun,Trash2,RotateCcw} from 'lucide-react';
import WalmartCartPlanner,{type CartLine,type SavedProduct,type ManualItem,type DiscoveredOffer,type ManualOfferDraft} from './walmart-cart-planner';
import CouponLibrary from './coupon-library';
import {usePagedFeed} from './use-paged-feed';
import {useCouponFeed} from './use-coupon-feed';
import {useCartCalculator} from './use-cart-calculator';
import {emptyCart,normalize,createStorageAdapter,parseWalmartProduct,CART_SCHEMA,type CartState,type CartLine as StoredLine} from '../lib/cart-state';
import {cartOfferFromCandidate} from '../lib/cart-offers';
import type {Channel} from '../lib/cart-engine';
import type {Deal} from '../lib/catalog';
import {prepareShoppingListAppend,type ImportDelimiter} from '../lib/shopping-list-import';
import {applyCartEdit} from '../lib/cart-edit';
import {reconcileSourceOffers} from '../lib/source-offer-retention';
import type {CouponCandidateRow} from '../lib/coupon-catalog';
function discoveredOffers(rows:CouponCandidateRow[],now:number):DiscoveredOffer[]{
  return rows.flatMap(row=>{const offer=cartOfferFromCandidate(row,now);return offer?[{...offer,code:row.code||undefined,origin:'source' as const,evidenceAt:row.checkedAt,sourceLabel:row.sourceLabel||'Saved Walmart discovery',requirements:[...row.requirements,'The conditional amount below models one eligible unit only. Quantity rules still need confirmation.']}]:[];});
}

export default function CouponsPage(){
  const [cart,setCart]=useState<CartState>(emptyCart),cartRef=useRef(cart);cartRef.current=cart;
  const storage=useRef(createStorageAdapter(()=>window.localStorage));
  const [ready,setReady]=useState(false),[storageBlocked,setStorageBlocked]=useState(false),[notice,setNotice]=useState(''),[actionError,setActionError]=useState(''),[otherTab,setOtherTab]=useState(false),[clearPending,setClearPending]=useState(false);
  const [query,setQuery]=useState(''),[channel,setChannel]=useState<Channel>('shipping'),[theme,setTheme]=useState('dark'),[now,setNow]=useState(Date.now());
  const [manualOffers,setManualOffers]=useState<DiscoveredOffer[]>([]),[selected,setSelected]=useState<string[]>([]),[copyStatus,setCopyStatus]=useState<{offerId:string;message:string}>();
  const [sourcePage,setSourcePage]=useState(1);
  const [savedSourceOffers,setSavedSourceOffers]=useState<{offer:DiscoveredOffer;validUntil:number}[]>([]);
  const inFlight=useRef(new Map<string,AbortController>());
  const [adding,setAdding]=useState<string[]>([]),[productMessages,setProductMessages]=useState<Record<string,string>>({});
  useEffect(()=>{
    const restored=storage.current.read();
    if(restored.state){setCart(restored.state);cartRef.current=restored.state;if(restored.status==='restored')setNotice('Saved on this browser. Review older item prices before calculating.');}
    else{setStorageBlocked(restored.status==='invalid');setNotice(restored.errors.map(error=>error.message).join(' '));}
    setTheme(document.documentElement.dataset.theme==='light'?'light':'dark');setReady(true);
    const timer=setInterval(()=>setNow(Date.now()),1000);
    const changed=(event:StorageEvent)=>{if(event.key===CART_SCHEMA.storageKey||event.key===null)setOtherTab(true);};window.addEventListener('storage',changed);
    const requests=inFlight.current;
    return()=>{clearInterval(timer);window.removeEventListener('storage',changed);for(const controller of requests.values())controller.abort();};
  },[]);
  const search=usePagedFeed({query,category:'all',retailer:'walmart',condition:'all',sort:'newest',maxPrice:null,minDiscount:0,includeCoupons:false},ready,{pageSize:12,pollMs:15000});
  const products:SavedProduct[]=search.results.filter(row=>row.validUntil>now).map(row=>({id:row.id,title:row.title,adding:adding.includes(row.id),message:productMessages[row.id],priceCents:Math.round(row.price*100),checkedAt:row.lastChecked,conditionLabel:row.condition==="unknown"?undefined:row.condition,productUrl:/^walmart-[1-9]\d{0,19}$/.test(row.id)?`https://www.walmart.com/ip/${row.id.slice(8)}`:undefined}));
  const itemIds=[...new Set(cart.items.map(item=>item.itemId).filter(Boolean))].sort().map(id=>`walmart-${id}`).join(',');
  const sourceFeed=useCouponFeed(new URLSearchParams({retailer:'walmart',dealIds:itemIds,page:String(sourcePage)}),!!itemIds&&ready);
  const acceptedPage=sourceFeed.error?null:sourceFeed.data;
  const sourceOffers=discoveredOffers(acceptedPage?.rows||[],now);
  const currentModeled=new Map(sourceOffers.map(offer=>[offer.id,offer]));
  const retained=acceptedPage?reconcileSourceOffers(savedSourceOffers,acceptedPage.rows,currentModeled,now,acceptedPage.totalPages<=1):savedSourceOffers.filter(entry=>entry.validUntil>now);
  // Use corrected data immediately, then retain it across subsequent page changes.
  const sourceMap=new Map((sourceFeed.error?[]:[...retained.map(entry=>entry.offer),...sourceOffers]).map(offer=>[offer.id,offer]));
  useEffect(()=>{
    if(!acceptedPage)return;
    const checkedAt=Date.now(),modeled=new Map(discoveredOffers(acceptedPage.rows,checkedAt).map(offer=>[offer.id,offer]));
    setSavedSourceOffers(previous=>reconcileSourceOffers(previous,acceptedPage.rows,modeled,checkedAt,acceptedPage.totalPages<=1));
  },[acceptedPage]);
  const offers=[...manualOffers,...sourceMap.values()];
  const selectedIds=selected.filter(id=>offers.some(offer=>offer.id===id)).slice(0,10);
  const items:CartLine[]=cart.items.map(item=>({key:item.key,title:item.title,quantity:item.quantity,unitPriceCents:item.unitPriceCents,priceVerified:false,...(item.itemId?{itemId:item.itemId,productUrl:`https://www.walmart.com/ip/${item.itemId}`} :{}),...(item.sellerId?{sellerId:item.sellerId}:{}),...(item.variantId?{variantId:item.variantId}:{}),...(item.listingOfferId?{listingOfferId:item.listingOfferId}:{}),origin:item.entrySource==='catalog'?'saved':'manual',...(item.checkedAt?{checkedAt:item.checkedAt}:{})}));
  const selectedOffers=offers.filter(offer=>selectedIds.includes(offer.id));
  const calculation=useCartCalculator({items,offers:selectedOffers,shopper:{channel,beforeCharges:{shippingCents:null,taxCents:null,feesCents:null}}},now);
  function commit(next:CartState){
    const validated=normalize(next);if(!validated.ok)throw new Error(validated.errors.map(error=>error.message).join(' '));
    cartRef.current=validated.value;setCart(validated.value);setActionError('');setClearPending(false);
    if(storageBlocked){setNotice('This tab has your changes. Discard the invalid saved basket below to enable saving.');return;}
    const saved=storage.current.write(validated.value);setNotice(saved.ok?'Shopping list saved on this browser. Coupon estimates stay in this tab.':saved.errors.map(error=>error.message).join(' '));
  }
  function addManual(item:ManualItem){
    const parsed=item.productUrl?parseWalmartProduct(item.productUrl):null;
    if(parsed&&!parsed.ok)throw new Error(parsed.errors[0].message);
    const line:StoredLine={key:crypto.randomUUID(),title:item.title,itemId:parsed?.ok?parsed.value.itemId:null,sellerId:null,variantId:null,listingOfferId:null,unitPriceCents:item.unitPriceCents,quantity:item.quantity,entrySource:'manual',checkedAt:null,referenceIds:[]};
    commit({...cartRef.current,items:[...cartRef.current.items,line]});
  }
  function importList(text:string,delimiter:ImportDelimiter|'auto'){
    const prepared=prepareShoppingListAppend(text,cartRef.current,{delimiter});
    if(!prepared.ok)throw new Error(prepared.preview.errors.map(issue=>issue.message).join(' '));
    commit(prepared.cart);
  }
  async function addProduct(product:SavedProduct){
    if(inFlight.current.has(product.id))return;
    const controller=new AbortController();inFlight.current.set(product.id,controller);setAdding(previous=>[...previous,product.id]);setProductMessages(previous=>({...previous,[product.id]:''}));setActionError('');setNotice('Checking the saved product before adding it…');
    try{
      const response=await fetch(`/api/deal?id=${encodeURIComponent(product.id)}`,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]),cache:'no-store'});
      if(!response.ok)throw new Error('This saved offer is no longer current. Try another item or enter its current price manually.');
      const body=await response.json() as {deal:Deal};const deal=body.deal;
      if(!deal||deal.id!==product.id||deal.source!=='walmart'||deal.currency!=='USD'||!deal.validUntil||deal.validUntil<=Date.now()||deal.availability==='out-of-stock')throw new Error('This saved Walmart price could not be confirmed.');
      const parsed=parseWalmartProduct(deal.url);if(!parsed.ok||`walmart-${parsed.value.itemId}`!==deal.id)throw new Error('This product link does not match the saved item.');
      const line:StoredLine={key:crypto.randomUUID(),title:deal.title.slice(0,500),itemId:parsed.value.itemId,sellerId:deal.productIdentity?.sellerId||null,variantId:deal.productIdentity?.variantId||null,listingOfferId:deal.productIdentity?.offerId||null,unitPriceCents:Math.round(deal.price*100),quantity:1,entrySource:'catalog',checkedAt:deal.lastChecked,referenceIds:[deal.id]};
      if(!controller.signal.aborted){commit({...cartRef.current,items:[...cartRef.current.items,line]});setProductMessages(previous=>({...previous,[product.id]:'Added to your planner.'}));}
    }catch(error){if(!controller.signal.aborted){const message=error instanceof Error?error.message:'Could not add this product.';setActionError(message);setProductMessages(previous=>({...previous,[product.id]:message}));}}
    finally{if(inFlight.current.get(product.id)===controller){inFlight.current.delete(product.id);setAdding(previous=>previous.filter(id=>id!==product.id));}}
  }
  function addOffer(draft:ManualOfferDraft){
    if(manualOffers.length>=10)throw new Error('Keep up to 10 manual coupon estimates. Remove one to add another.');
    const offer={...draft,id:crypto.randomUUID(),verified:false,origin:'manual' as const};
    setManualOffers(previous=>[...previous,offer]);if(selectedIds.length<10)setSelected([...selectedIds,offer.id]);
  }
  function clear(){
    const result=storage.current.clear();
    if(!result.ok){setNotice(result.errors.map(error=>error.message).join(' '));return;}
    for(const controller of inFlight.current.values())controller.abort();inFlight.current.clear();setAdding([]);setProductMessages({});
    const empty=emptyCart();cartRef.current=empty;setCart(empty);setManualOffers([]);setSelected([]);setSavedSourceOffers([]);setStorageBlocked(false);setOtherTab(false);setClearPending(false);setNotice('Saved basket cleared.');setActionError('');
  }
  const toggleTheme=()=>{const next=theme==='dark'?'light':'dark';setTheme(next);document.documentElement.dataset.theme=next;try{localStorage.setItem('pd:theme',next);}catch{}};
  if(!ready)return <main className="wcp"><p role="status">Opening your shopping list…</p></main>;
  return <WalmartCartPlanner items={items} channel={channel} now={new Date(now).toISOString()} result={calculation.result} dirty={calculation.dirty} calculating={calculation.calculating} calculationError={calculation.error} calculatedAt={calculation.calculatedAt}
    search={query} products={products} productTotal={search.data?.totalMatching??null} productsLoading={search.loading||search.pending} productsError={search.error||undefined} hasMoreProducts={!!search.data?.nextCursor} loadingMoreProducts={search.loadingMore}
    offers={offers} offersLoading={sourceFeed.loading} offersError={sourceFeed.error||undefined} selectedOfferIds={selectedIds} copyStatus={copyStatus}
    basketNote="Your list stays on this browser. Search covers saved Walmart offers; enter or import other products. Prices and local availability need checkout confirmation."
    headerTools={<button className="wcp-icon-button" aria-label={`Switch to ${theme==='dark'?'light':'dark'} mode`} onClick={toggleTheme}>{theme==='dark'?<Sun size={19}/>:<Moon size={19}/>}</button>}
    basketTools={<><p role="status" className="wcp-support">{notice}</p>{actionError&&<p className="wcp-error" role="alert">{actionError}</p>}{otherTab&&<p className="wcp-support">Another tab changed the saved list. Your current list is still shown. <button className="wcp-text-button" onClick={()=>{const restored=storage.current.read();if(restored.state){setCart(restored.state);cartRef.current=restored.state;setOtherTab(false);}else setNotice(restored.errors.map(error=>error.message).join(' '));}}><RotateCcw size={15}/> Load saved list</button></p>}{(cart.items.length>0||storageBlocked)&&<div className="wcp-basket-actions">{clearPending?<><span>Remove this browser’s saved basket and session estimates?</span><button className="wcp-text-button" onClick={clear}>Yes, clear basket</button><button className="wcp-text-button" onClick={()=>setClearPending(false)}>Keep basket</button></>:<button className="wcp-text-button" onClick={()=>setClearPending(true)}><Trash2 size={15}/>{storageBlocked?'Discard invalid saved basket':'Clear basket'}</button>}</div>}</>}
    onSearch={setQuery} onSearchRetry={()=>void search.refresh()} onProductsMore={()=>void search.loadMore()} onAddProduct={product=>void addProduct(product)} onAddManual={addManual} onImport={importList}
    onUpdateItem={(key,patch)=>commit({...cartRef.current,items:cartRef.current.items.map(item=>item.key===key?applyCartEdit(item,patch):item)})}
    onRemoveItem={key=>commit({...cartRef.current,items:cartRef.current.items.filter(item=>item.key!==key)})} onChannel={setChannel}
    onToggleOffer={id=>{if(selectedIds.includes(id))setSelected(previous=>previous.filter(value=>value!==id));else if(selectedIds.length<10){const offer=sourceMap.get(id);if(offer)setSavedSourceOffers(previous=>[...previous.filter(value=>value.offer.id!==id),{offer,validUntil:Math.min(now+30000,sourceFeed.data?.rows.find(row=>row.id===id)?.validUntil??now)}]);setSelected([...selectedIds,id]);}}}
    onCopyCode={async(offerId,code)=>{try{await navigator.clipboard.writeText(code);setCopyStatus({offerId,message:'Copied'});}catch{setCopyStatus({offerId,message:'Copy unavailable. Select the code to copy it.'});}}}
    onCalculate={calculation.calculate} onAddOffer={addOffer} onRemoveOffer={id=>{setManualOffers(previous=>previous.filter(offer=>offer.id!==id));setSelected(previous=>previous.filter(value=>value!==id));}}
    library={<>{sourceFeed.data&&sourceFeed.data.totalPages>1&&<nav className="wcp-library-pages" aria-label="Basket coupon pages"><button className="wcp-secondary-button" disabled={sourceFeed.data.page<=1} onClick={()=>setSourcePage(sourceFeed.data!.page-1)}>Previous matches</button><span>{sourceFeed.data.page} / {sourceFeed.data.totalPages}</span><button className="wcp-secondary-button" disabled={!sourceFeed.data.nextPage} onClick={()=>setSourcePage(sourceFeed.data!.nextPage!)}>More matches</button></nav>}<CouponLibrary now={now}/></>}/>
}
