"use client";
import {useEffect,useRef,useState} from 'react';
import {Moon,Sun,Trash2,RotateCcw} from 'lucide-react';
import WalmartCartPlanner,{type CartLine,type SavedProduct,type ManualItem,type DiscoveredOffer,type ManualOfferDraft} from './walmart-cart-planner';
import CouponLibrary from './coupon-library';
import PublisherShelf,{type PublisherSearchRequest} from './publisher-shelf';
import CartAddonPlanner from './cart-addon-planner';
import type {AddonPreset} from '../lib/addon-draft';
import {prepareAddonCartLine} from '../lib/addon-provenance';
import {useObservedProducts} from './use-observed-products';
import {useCouponFeed} from './use-coupon-feed';
import {useCartCalculator} from './use-cart-calculator';
import {emptyCart,normalize,createStorageAdapter,parseWalmartProduct,catalogListingIdFromReferences,CART_SCHEMA,type CartState,type CartLine as StoredLine} from '../lib/cart-state';
import {prepareProductLine,type ObservedProduct} from '../lib/product-selection';
import {cartOfferFromCandidate,informationalCouponFromCandidate,informationalCouponMatchesItem} from '../lib/cart-offers';
import type {Channel,CartItem} from '../lib/cart-engine';
import {prepareShoppingListAppend,type ImportDelimiter} from '../lib/shopping-list-import';
import {applyCartEdit} from '../lib/cart-edit';
import {createCartMatchTarget,replaceCartProductMatch,type CartMatchTarget} from '../lib/cart-product-match';
import {reconcileSourceOffers} from '../lib/source-offer-retention';
import type {CouponCandidateRow} from '../lib/coupon-catalog';
function discoveredOffers(rows:CouponCandidateRow[],now:number):DiscoveredOffer[]{
  return rows.flatMap(row=>{const offer=cartOfferFromCandidate(row,now);return offer?[{...offer,code:row.code||undefined,origin:'source' as const,validUntil:row.validUntil,evidenceAt:row.checkedAt,sourceLabel:row.sourceLabel||'Saved Walmart discovery',requirements:[...row.requirements,'The conditional amount below models one eligible unit only. Quantity rules still need confirmation.']}]:[];});
}
function removeUnmodeledSelections(selected:string[],rows:CouponCandidateRow[],modeled:Map<string,DiscoveredOffer>):string[]{
  const corrected=new Set(rows.filter(row=>!modeled.has(row.id)).map(row=>row.id));
  const next=selected.filter(id=>!corrected.has(id));return next.length===selected.length?selected:next;
}

function restoreInitialSection(section:string){
  const target=document.getElementById(section);if(!target)return;
  target.scrollIntoView({block:'start',behavior:'auto'});
  if(typeof ResizeObserver==='undefined')return;
  const expectedHash=location.hash,intents=['pointerdown','touchstart','wheel','keydown','click','hashchange'];
  let active=true,frame:number|undefined,deadline:ReturnType<typeof setTimeout>|undefined;
  const stop=()=>{
    if(!active)return;active=false;observer.disconnect();
    if(frame!==undefined)cancelAnimationFrame(frame);clearTimeout(deadline);
    for(const event of intents)window.removeEventListener(event,stop,true);
    document.removeEventListener('visibilitychange',visibility);
  };
  const correct=()=>{
    frame=undefined;
    if(!active)return;
    if(document.hidden||location.hash!==expectedHash||!target.isConnected){stop();return;}
    const margin=Number.parseFloat(getComputedStyle(target).scrollMarginTop)||0;
    if(Math.abs(target.getBoundingClientRect().top-margin)>1)target.scrollIntoView({block:'start',behavior:'auto'});
  };
  const observer=new ResizeObserver(()=>{if(active&&frame===undefined)frame=requestAnimationFrame(correct);});
  const visibility=()=>{if(document.hidden)stop();};
  for(const event of intents)window.addEventListener(event,stop,{capture:true,passive:true});
  document.addEventListener('visibilitychange',visibility);
  // Saved sections load independently; anchor only the initial, untouched visit.
  for(let node:Element|null=target;node;node=node.parentElement)observer.observe(node);
  deadline=setTimeout(stop,20000);
  return stop;
}

export default function CouponsPage(){
  const [cart,setCart]=useState<CartState>(emptyCart),cartRef=useRef(cart);cartRef.current=cart;
  const storage=useRef(createStorageAdapter(()=>window.localStorage));
  const [ready,setReady]=useState(false),[storageBlocked,setStorageBlocked]=useState(false),[notice,setNotice]=useState(''),[actionError,setActionError]=useState(''),[otherTab,setOtherTab]=useState(false),[clearPending,setClearPending]=useState(false);
  const [query,setQuery]=useState(''),[channel,setChannel]=useState<Channel>('shipping'),[theme,setTheme]=useState('dark'),[now,setNow]=useState(Date.now());
  const [manualOffers,setManualOffers]=useState<DiscoveredOffer[]>([]),[selected,setSelected]=useState<string[]>([]),[copyStatus,setCopyStatus]=useState<{offerId:string;message:string}>();
  const [sourcePaging,setSourcePaging]=useState({key:'',page:1});
  const [reportSearch,setReportSearch]=useState<PublisherSearchRequest|null>(null);
  function browseReports(){const entered=query.trim(),identity=(value:string)=>/^https?:\/\//i.test(value)||/^[1-9]\d{0,19}$/.test(value);const raw=(identity(entered)?matchRef.current?.title||'':entered).trim();const reportQuery=identity(raw)?'':raw.slice(0,160);setReportSearch({id:crypto.randomUUID(),store:'walmart',query:reportQuery});requestAnimationFrame(()=>{const heading=document.getElementById('publisher-shelf-title');heading?.focus();heading?.scrollIntoView({block:'start'});});}
  const [previewItem,setPreviewItem]=useState<CartItem|null>(null),[addonPreset,setAddonPreset]=useState<AddonPreset|null>(null);
  const addonPresetRef=useRef<AddonPreset|null>(null);
  function updateAddonPreset(value:AddonPreset|null){addonPresetRef.current=value;setAddonPreset(value);}
  const [addonReset,setAddonReset]=useState(0);
  const [previewPaging,setPreviewPaging]=useState({key:'',page:1});
  const [previewRetained,setPreviewRetained]=useState<{key:string;entries:{offer:DiscoveredOffer;validUntil:number}[]}>({key:'',entries:[]});
  const [savedSourceOffers,setSavedSourceOffers]=useState<{offer:DiscoveredOffer;validUntil:number}[]>([]);
  const inFlight=useRef(new Map<string,AbortController>()),previewGeneration=useRef(0);
  const [matchingItem,setMatchingItem]=useState<CartMatchTarget|null>(null),matchRef=useRef<CartMatchTarget|null>(null),matchGeneration=useRef(0);
  function cancelProductMatch(){matchGeneration.current++;matchRef.current=null;setMatchingItem(null);}
  function findProduct(key:string){try{const item=cartRef.current.items.find(row=>row.key===key);if(!item)throw new Error('This list item is no longer in the basket.');const target=createCartMatchTarget(item);matchGeneration.current++;matchRef.current=target;setMatchingItem(target);setQuery(target.query);setActionError('');requestAnimationFrame(()=>{if(matchRef.current!==target)return;const input=document.getElementById('wcp-product-query');input?.focus();input?.scrollIntoView({block:'center'});});}catch(error){setActionError(error instanceof Error?error.message:'This item could not be searched.');}}
  const [adding,setAdding]=useState<string[]>([]),[productMessages,setProductMessages]=useState<Record<string,string>>({});
  useEffect(()=>{
    const restored=storage.current.read();
    if(restored.state){setCart(restored.state);cartRef.current=restored.state;if(restored.status==='restored')setNotice('Saved on this browser. Review older item prices before calculating.');}
    else{setStorageBlocked(restored.status==='invalid');setNotice(restored.errors.map(error=>error.message).join(' '));}
    setTheme(document.documentElement.dataset.theme==='light'?'light':'dark');setReady(true);
    const timer=setInterval(()=>setNow(Date.now()),1000);
    const changed=(event:StorageEvent)=>{if(event.key===CART_SCHEMA.storageKey||event.key===null)setOtherTab(true);};window.addEventListener('storage',changed);
    const requests=inFlight.current;
    return()=>{matchGeneration.current++;matchRef.current=null;clearInterval(timer);window.removeEventListener('storage',changed);for(const controller of requests.values())controller.abort();requests.clear();};
  },[]);
  const search=useObservedProducts(query,ready);
  useEffect(()=>{
    if(!ready||typeof location==='undefined')return;
    const section=location.hash.slice(1);
    if(['wcp-search-title','wcp-basket-title','coupon-library-title','official-promotions-title','official-store-promotions','official-coupon-discoveries','product-coupon-discoveries','store-offers','publisher-shelf-title','wcp-summary-title','wcp-addon-title','wcp-manual-offers-title'].includes(section))return restoreInitialSection(section);
  },[ready]);
  const products:SavedProduct[]=search.results.filter(row=>row.validUntil>now).map(row=>({...row,listing:row,adding:adding.includes(row.id),message:productMessages[row.id],conditionLabel:row.condition==='unknown'?'Condition unknown':row.condition}));
  const listingIds=[...new Set(cart.items.map(item=>catalogListingIdFromReferences(item.referenceIds)).filter(Boolean))].sort().join(',');
  const itemIds=[...new Set(cart.items.filter(item=>!catalogListingIdFromReferences(item.referenceIds)).map(item=>item.itemId).filter(Boolean))].sort().map(id=>`walmart-${id}`).join(',');
  const sourceKey=JSON.stringify([listingIds,itemIds]);
  const sourcePage=sourcePaging.key===sourceKey?sourcePaging.page:1;
  const setSourcePage=(page:number)=>setSourcePaging({key:sourceKey,page});
  const previewId=previewItem?.catalogListingId?cart.items.some(item=>catalogListingIdFromReferences(item.referenceIds)===previewItem.catalogListingId)?'':previewItem.catalogListingId:previewItem?.itemId&&!cart.items.some(item=>item.itemId===previewItem.itemId&&!catalogListingIdFromReferences(item.referenceIds))?'walmart-'+previewItem.itemId:'';
  const previewPage=previewPaging.key===previewId?previewPaging.page:1;
  const previewFeed=useCouponFeed(new URLSearchParams({retailer:'walmart',[previewId.startsWith('wm1_')?'listingIds':'dealIds']:previewId,page:String(previewPage)}),!!previewId&&ready);
  const previewAccepted=previewFeed.error?null:previewFeed.data;
  const previewOffers=discoveredOffers(previewAccepted?.rows||[],now).filter(offer=>!!previewId&&offer.catalogListingId===previewItem?.catalogListingId&&offer.scope.kind==='items'&&offer.scope.itemIds.includes(previewItem?.itemId||''));
  const previewEntries=previewRetained.key===previewId?previewRetained.entries:[];
  const previewKept=previewAccepted?reconcileSourceOffers(previewEntries,previewAccepted.rows,new Map(previewOffers.map(offer=>[offer.id,offer])),now,previewAccepted.totalPages<=1):previewEntries.filter(entry=>entry.validUntil>now);
  const previewMap=new Map((previewFeed.error||!previewId?[]:[...previewKept.map(entry=>({...entry.offer,validUntil:Math.min(entry.validUntil,entry.offer.validUntil??entry.validUntil)})),...previewOffers]).map(offer=>[offer.id,offer]));
  useEffect(()=>{if(!previewAccepted)return;const at=Date.now(),modeled=new Map(discoveredOffers(previewAccepted.rows,at).map(offer=>[offer.id,offer]));setPreviewRetained(previous=>({key:previewId,entries:reconcileSourceOffers(previous.key===previewId?previous.entries:[],previewAccepted.rows,modeled,at,previewAccepted.totalPages<=1)}));setSelected(previous=>removeUnmodeledSelections(previous,previewAccepted.rows,modeled));},[previewAccepted,previewId]);
  const sourceFeed=useCouponFeed(new URLSearchParams({retailer:'walmart',...(itemIds?{dealIds:itemIds}:{}),...(listingIds?{listingIds}:{}),page:String(sourcePage)}),!!(itemIds||listingIds)&&ready);
  const acceptedPage=sourceFeed.error?null:sourceFeed.data;
  const sourceOffers=discoveredOffers(acceptedPage?.rows||[],now);
  const currentModeled=new Map(sourceOffers.map(offer=>[offer.id,offer]));
  const retained=acceptedPage?reconcileSourceOffers(savedSourceOffers,acceptedPage.rows,currentModeled,now,acceptedPage.totalPages<=1):savedSourceOffers.filter(entry=>entry.validUntil>now);
  // Use corrected data immediately, then retain it across subsequent page changes.
  const sourceMap=new Map((sourceFeed.error?[]:[...retained.map(entry=>({...entry.offer,validUntil:Math.min(entry.validUntil,entry.offer.validUntil??entry.validUntil)})),...sourceOffers]).filter(offer=>offer.scope.kind==='items'&&offer.scope.itemIds.some(id=>cart.items.some(item=>item.itemId===id&&catalogListingIdFromReferences(item.referenceIds)===offer.catalogListingId))).map(offer=>[offer.id,offer]));
  useEffect(()=>{
    if(!acceptedPage)return;
    const checkedAt=Date.now(),modeled=new Map(discoveredOffers(acceptedPage.rows,checkedAt).map(offer=>[offer.id,offer]));
    setSavedSourceOffers(previous=>reconcileSourceOffers(previous,acceptedPage.rows,modeled,checkedAt,acceptedPage.totalPages<=1));
    setSelected(previous=>removeUnmodeledSelections(previous,acceptedPage.rows,modeled));
  },[acceptedPage]);
  const offers=[...new Map([...manualOffers,...sourceMap.values(),...previewMap.values()].map(offer=>[offer.id,offer])).values()];
  const informationalCoupons=[...new Map([
    ...(acceptedPage?.rows||[]).flatMap(row=>{const offer=informationalCouponFromCandidate(row,now);return offer&&cart.items.some(item=>informationalCouponMatchesItem(offer,{itemId:item.itemId??undefined,catalogListingId:catalogListingIdFromReferences(item.referenceIds),sellerId:item.sellerId??undefined,variantId:item.variantId??undefined,listingOfferId:item.listingOfferId??undefined}))?[offer]:[];}),
    ...(previewAccepted?.rows||[]).flatMap(row=>{const offer=informationalCouponFromCandidate(row,now);return offer&&previewId&&previewItem&&informationalCouponMatchesItem(offer,previewItem)?[offer]:[];})
  ].map(offer=>[offer.id,offer])).values()];
  const selectedIds=selected.filter(id=>offers.some(offer=>offer.id===id)).slice(0,10);
  const items:CartLine[]=cart.items.map(item=>({key:item.key,title:item.title,quantity:item.quantity,unitPriceCents:item.unitPriceCents,priceVerified:false,...(item.priceConditions?{priceConditions:item.priceConditions}:{}),...(item.itemId?{itemId:item.itemId,productUrl:`https://www.walmart.com/ip/${item.itemId}`} :{}),...(item.sellerId?{sellerId:item.sellerId}:{}),...(item.variantId?{variantId:item.variantId}:{}),...(item.listingOfferId?{listingOfferId:item.listingOfferId}:{}),...(catalogListingIdFromReferences(item.referenceIds)?{catalogListingId:catalogListingIdFromReferences(item.referenceIds)}:{}),origin:item.entrySource==='catalog'?'saved':'manual',...(item.checkedAt?{checkedAt:item.checkedAt}:{})}));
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
  async function addProduct(product:SavedProduct,mode:'add'|'preview'='add'){
    if(inFlight.current.has(product.id))return;
    const generation=mode==='preview'?++previewGeneration.current:null;
    const matchTarget=mode==='add'?matchRef.current:null,matchOwner=matchTarget?++matchGeneration.current:matchGeneration.current;
    const currentMatch=()=>!matchTarget||(matchRef.current===matchTarget&&matchGeneration.current===matchOwner);
    const currentPreview=()=>mode!=='preview'||generation===previewGeneration.current;
    const controller=new AbortController();inFlight.current.set(product.id,controller);setAdding(previous=>[...previous,product.id]);setProductMessages(previous=>({...previous,[product.id]:''}));setActionError('');setNotice(mode==='preview'?'Checking the saved product for comparison…':'Checking the saved product before adding it…');
    let timedOut=false;
    const aborted=new Promise<never>((_,reject)=>controller.signal.addEventListener('abort',()=>reject(new Error('Product check cancelled.')),{once:true}));
    const deadline=setTimeout(()=>{timedOut=true;controller.abort();},12000);
    try{
      if(!product.listing)throw new Error('Choose a current product listing before adding it.');
      const read=async()=>{const response=await fetch(`/api/product?id=${encodeURIComponent(product.id)}`,{signal:controller.signal,cache:'no-store'});if(!response.ok)throw new Error(matchTarget?'This saved product is unavailable. Your list item keeps its unknown or entered price. Try another match or retry later.':'This saved product is unavailable. Try again shortly or enter its current price manually.');return response.json() as Promise<{product:ObservedProduct}>;};
      const body=await Promise.race([read(),aborted]);
      const line:StoredLine=prepareProductLine(product.listing,body.product,Date.now(),crypto.randomUUID());
      if(!controller.signal.aborted&&currentPreview()&&currentMatch()){if(mode==='preview'){updateAddonPreset({token:crypto.randomUUID(),item:{key:'preview-'+line.key,title:line.title,quantity:1,unitPriceCents:line.unitPriceCents,priceVerified:false,...(line.priceConditions?{priceConditions:line.priceConditions}:{}),itemId:line.itemId!,catalogListingId:product.id,...(line.sellerId?{sellerId:line.sellerId}:{}),...(line.variantId?{variantId:line.variantId}:{}),...(line.listingOfferId?{listingOfferId:line.listingOfferId}:{})},productUrl:body.product.productUrl,validUntil:body.product.validUntil,checkedAt:line.checkedAt??undefined});setNotice('Preview loaded; the planning basket is unchanged.');setProductMessages(previous=>({...previous,[product.id]:'Ready for an extra-item comparison.'}));}else{if(matchTarget){commit(replaceCartProductMatch(cartRef.current,matchTarget,product.listing,body.product,Date.now()));cancelProductMatch();setNotice('Walmart product matched. Checking saved coupon sources for this listing.');}else commit({...cartRef.current,items:[...cartRef.current.items,line]});setProductMessages(previous=>({...previous,[product.id]:`${matchTarget?'Matched':'Added'} at $${(line.unitPriceCents!/100).toFixed(2)} per item.`}));}}
    }catch(error){if((!controller.signal.aborted||timedOut)&&currentPreview()&&currentMatch()){const message=timedOut?'The product check timed out. Try again.':error instanceof Error?error.message:'Could not add this product.';setActionError(message);setProductMessages(previous=>({...previous,[product.id]:message}));}}
    finally{clearTimeout(deadline);if(inFlight.current.get(product.id)===controller){inFlight.current.delete(product.id);setAdding(previous=>previous.filter(id=>id!==product.id));}}
  }
  function addOffer(draft:ManualOfferDraft){
    if(manualOffers.length>=10)throw new Error('Keep up to 10 manual coupon estimates. Remove one to add another.');
    const offer={...draft,id:crypto.randomUUID(),verified:false,origin:'manual' as const};
    setManualOffers(previous=>[...previous,offer]);if(selectedIds.length<10)setSelected([...selectedIds,offer.id]);
  }
  function clear(){
    const result=storage.current.clear();
    if(!result.ok){setNotice(result.errors.map(error=>error.message).join(' '));return;}
    cancelProductMatch();previewGeneration.current++;for(const controller of inFlight.current.values())controller.abort();inFlight.current.clear();setAdding([]);setProductMessages({});
    const empty=emptyCart();cartRef.current=empty;setCart(empty);setManualOffers([]);setSelected([]);setSavedSourceOffers([]);setPreviewRetained({key:"",entries:[]});updateAddonPreset(null);setPreviewItem(null);setAddonReset(value=>value+1);setStorageBlocked(false);setOtherTab(false);setClearPending(false);setNotice('Saved basket cleared.');setActionError('');
  }
  const toggleTheme=()=>{const next=theme==='dark'?'light':'dark';setTheme(next);document.documentElement.dataset.theme=next;try{localStorage.setItem('pd:theme',next);}catch{}};
  if(!ready)return <main className="wcp"><p role="status">Opening your shopping list…</p></main>;
  return <WalmartCartPlanner items={items} channel={channel} now={new Date(now).toISOString()} result={calculation.result} dirty={calculation.dirty} calculating={calculation.calculating} calculationError={calculation.error} calculatedAt={calculation.calculatedAt}
    search={query} products={products} productTotal={null} productsLoading={search.loading||search.pending} productsError={search.error||undefined} hasMoreProducts={!!search.data?.nextCursor} loadingMoreProducts={search.loadingMore} productsStatus={search.data?.source.state==='error'?'The latest Walmart collection was unavailable. Any results below are still within their saved observation window.':search.data?.source.state==='pending'?'Waiting for the first successful product collection.':search.capped?'Refine your search to explore more products.':undefined}
    offers={offers} informationalCoupons={informationalCoupons} offersLoading={sourceFeed.loading||previewFeed.loading} offersError={sourceFeed.error||(previewId?previewFeed.error:undefined)||undefined} selectedOfferIds={selectedIds} copyStatus={copyStatus}
    basketNote="Your list stays on this browser. Search includes observed Walmart products at regular and sale prices; enter or import any other item. Confirm prices and local availability at checkout."
    headerTools={<button className="wcp-icon-button" aria-label={`Switch to ${theme==='dark'?'light':'dark'} mode`} onClick={toggleTheme}>{theme==='dark'?<Sun size={19}/>:<Moon size={19}/>}</button>}
    basketTools={<><p role="status" className="wcp-support">{notice}</p>{actionError&&<p className="wcp-error" role="alert">{actionError}</p>}{otherTab&&<p className="wcp-support">Another tab changed the saved list. Your current list is still shown. <button className="wcp-text-button" onClick={()=>{const restored=storage.current.read();if(restored.state){setCart(restored.state);cartRef.current=restored.state;setOtherTab(false);}else setNotice(restored.errors.map(error=>error.message).join(' '));}}><RotateCcw size={15}/> Load saved list</button></p>}{(cart.items.length>0||storageBlocked)&&<div className="wcp-basket-actions">{clearPending?<><span>Remove this browser’s saved basket and session estimates?</span><button className="wcp-text-button" onClick={clear}>Yes, clear basket</button><button className="wcp-text-button" onClick={()=>setClearPending(false)}>Keep basket</button></>:<button className="wcp-text-button" onClick={()=>setClearPending(true)}><Trash2 size={15}/>{storageBlocked?'Discard invalid saved basket':'Clear basket'}</button>}</div>}</>}
    previewItem={previewItem} onPreviewProduct={product=>void addProduct(product,'preview')}
    addonPanel={<CartAddonPlanner key={addonReset} items={items} offers={selectedOffers} channel={channel} now={now} basketBasis={JSON.stringify(cart)} preset={addonPreset} onDraftChange={()=>{previewGeneration.current++;}} onPreviewItem={setPreviewItem} copyStatus={copyStatus} onCopy={async(offerId,code)=>{try{await navigator.clipboard.writeText(code);setCopyStatus({offerId,message:'Copied'});}catch{setCopyStatus({offerId,message:'Select the code to copy it.'});}}} onAdd={(item,basis,activePresetToken)=>{if(JSON.stringify(cartRef.current)!==basis)throw new Error('Your basket changed. Compare the extra item again.');const line=prepareAddonCartLine(item,crypto.randomUUID(),Date.now(),addonPresetRef.current,activePresetToken);commit({...cartRef.current,items:[...cartRef.current.items,line]});}}/>}
    matchingItem={matchingItem??undefined} onBrowseReports={browseReports} onFindProduct={findProduct} onCancelProductMatch={cancelProductMatch}
    onSearch={setQuery} onSearchRetry={()=>void search.refresh()} onProductsMore={()=>void search.loadMore()} onAddProduct={product=>void addProduct(product)} onAddManual={addManual} onImport={importList}
    onUpdateItem={(key,patch)=>commit({...cartRef.current,items:cartRef.current.items.map(item=>item.key===key?applyCartEdit(item,patch):item)})}
    onRemoveItem={key=>{if(matchRef.current?.key===key)cancelProductMatch();commit({...cartRef.current,items:cartRef.current.items.filter(item=>item.key!==key)});}} onChannel={setChannel}
    onToggleOffer={id=>{if(selectedIds.includes(id))setSelected(previous=>previous.filter(value=>value!==id));else if(selectedIds.length<10){const offer=sourceMap.get(id)||previewMap.get(id);if(offer){const validUntil=Math.min(Date.now()+30000,offer.validUntil??now);if(sourceMap.has(id))setSavedSourceOffers(previous=>[...previous.filter(value=>value.offer.id!==id),{offer,validUntil}]);else setPreviewRetained(previous=>({key:previewId,entries:[...(previous.key===previewId?previous.entries:[]).filter(value=>value.offer.id!==id),{offer,validUntil}]}));}setSelected([...selectedIds,id]);}}}
    onCopyCode={async(offerId,code)=>{try{await navigator.clipboard.writeText(code);setCopyStatus({offerId,message:'Copied'});}catch{setCopyStatus({offerId,message:'Copy unavailable. Select the code to copy it.'});}}}
    onCalculate={calculation.calculate} onAddOffer={addOffer} onRemoveOffer={id=>{setManualOffers(previous=>previous.filter(offer=>offer.id!==id));setSelected(previous=>previous.filter(value=>value!==id));}}
    library={<>{previewFeed.data&&previewFeed.data.totalPages>1&&<nav className="wcp-library-pages" aria-label="Preview item coupon pages"><button className="wcp-secondary-button" disabled={previewPage<=1} onClick={()=>setPreviewPaging({key:previewId,page:previewPage-1})}>Previous preview matches</button><span>Preview item · {previewPage} / {previewFeed.data.totalPages}</span><button className="wcp-secondary-button" disabled={!previewFeed.data.nextPage} onClick={()=>setPreviewPaging({key:previewId,page:previewFeed.data!.nextPage!})}>More preview matches</button></nav>}{sourceFeed.data&&sourceFeed.data.totalPages>1&&<nav className="wcp-library-pages" aria-label="Basket coupon pages"><button className="wcp-secondary-button" disabled={sourceFeed.data.page<=1} onClick={()=>setSourcePage(sourceFeed.data!.page-1)}>Previous matches</button><span>{sourceFeed.data.page} / {sourceFeed.data.totalPages}</span><button className="wcp-secondary-button" disabled={!sourceFeed.data.nextPage} onClick={()=>setSourcePage(sourceFeed.data!.nextPage!)}>More matches</button></nav>}<CouponLibrary now={now}/><PublisherShelf searchRequest={reportSearch}/></>}/>
}
