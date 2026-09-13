"use client";

import {useState,useRef,type FormEvent,type ReactNode} from 'react';
import {ArrowLeft,ArrowRight,ArrowUpRight,Calculator,Check,ChevronDown,Clock3,Copy,Minus,Package,PenLine,Plus,Search,ShoppingBasket,Tag,Trash2,Truck,X} from 'lucide-react';
import type {CartItem,CartOffer,CartResult,Channel,OfferAssessment} from '../lib/cart-engine';
import {parseWalmartProduct} from '../lib/cart-state';
import CartImport from './cart-import';
import SiteInfoLinks from './site-info-links';
import type {ImportDelimiter} from '../lib/shopping-list-import';
import ManualCouponForm,{type ManualOfferDraft} from './manual-coupon-form';
export type {ManualOfferDraft} from './manual-coupon-form';

export type CartLine = CartItem & {productUrl?:string;origin:'manual'|'saved';checkedAt?:string;variantId?:string};
export type ManualItem = {title:string;productUrl?:string;unitPriceCents:number|null;quantity:number};
export type SavedProduct = {id:string;title:string;priceCents:number|null;checkedAt:string;productUrl?:string;conditionLabel?:string;adding?:boolean;message?:string};
export type DiscoveredOffer = CartOffer & {code?:string;sourceLabel?:string;evidenceAt?:string;requirements?:string[];origin?:'manual'|'source';validUntil?:number};
export type PlannerProps = {
  items:readonly CartLine[];channel:Channel;result:CartResult|null;dirty:boolean;calculating:boolean;calculationError?:string;
  search:string;products:readonly SavedProduct[];productTotal:number|null;productsLoading:boolean;productsError?:string;hasMoreProducts:boolean;loadingMoreProducts?:boolean;
  offers:readonly DiscoveredOffer[];offersLoading?:boolean;offersError?:string;selectedOfferIds:readonly string[];
  now:string;calculatedAt?:string;copyStatus?:{offerId:string;message:string};basketNote?:string;headerTools?:ReactNode;library?:ReactNode;basketTools?:ReactNode;addonPanel?:ReactNode;previewItem?:CartItem|null;onPreviewProduct?:(product:SavedProduct)=>void;
  onSearch:(query:string)=>void;onSearchRetry:()=>void;onProductsMore:()=>void;onAddProduct:(product:SavedProduct)=>void;
  onImport:(text:string,delimiter:ImportDelimiter|'auto')=>void;
  onAddManual:(item:ManualItem)=>void;onUpdateItem:(key:string,patch:Pick<CartItem,'title'|'quantity'|'unitPriceCents'>)=>void;
  onRemoveItem:(key:string)=>void;onChannel:(channel:Channel)=>void;onToggleOffer:(offerId:string)=>void;
  onCopyCode:(offerId:string,code:string)=>void;onCalculate:()=>void;
  onAddOffer:(offer:ManualOfferDraft)=>void;onRemoveOffer:(offerId:string)=>void;
};

const usd=(cents:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
const shortDate=(value:string)=>Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(value)):'Time not supplied';
function safeLink(value:string|undefined,walmartOnly=false):string|null {
  if(!value)return null;
  try{const url=new URL(value);if(url.protocol!=='https:'||url.username||url.password||url.port||(walmartOnly&&!['walmart.com','www.walmart.com'].includes(url.hostname)))return null;return url.href;}catch{return null;}
}
function moneyInput(value:string):number|null {
  if(!value.trim())return null;
  if(!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/.test(value))throw new Error('Enter a price with up to two decimal places.');
  const cents=Math.round(Number(value)*100);if(cents>100000000)throw new Error('The price is above the planner limit.');return cents;
}
function parseEntry(title:string,price:string,quantity:string,url=''):ManualItem {
  const name=title.trim();if(!name||name.length>500)throw new Error('Enter an item name, up to 500 characters.');
  if(!/^\d+$/.test(quantity)||Number(quantity)<1||Number(quantity)>99)throw new Error('Quantity must be 1 to 99.');
  const productUrl=url.trim();if(productUrl&&!parseWalmartProduct(productUrl).ok)throw new Error('Use a Walmart product link or numeric item ID, or leave it blank.');
  return {title:name,unitPriceCents:moneyInput(price),quantity:Number(quantity),...(productUrl?{productUrl}:{})};
}

export default function WalmartCartPlanner(props:PlannerProps) {
  const [manualOpen,setManualOpen]=useState(false),[editKey,setEditKey]=useState<string|null>(null),[manualOfferOpen,setManualOfferOpen]=useState(false);
  const manualButton=useRef<HTMLButtonElement>(null),offerButton=useRef<HTMLButtonElement>(null);
  const closeManual=()=>{setManualOpen(false);requestAnimationFrame(()=>manualButton.current?.focus());};
  const closeOffer=()=>{setManualOfferOpen(false);requestAnimationFrame(()=>offerButton.current?.focus());};
  const units=props.items.reduce((sum,item)=>sum+item.quantity,0);
  const currentResult=!props.dirty?props.result:null;
  const assessments=new Map(currentResult?.offerAssessments.map(assessment=>[assessment.id,assessment])??[]);
  const sourceOffers=props.offers.filter(offer=>offer.origin!=='manual'),manualOffers=props.offers.filter(offer=>offer.origin==='manual');
  return <main className="wcp" id="main-content">
    <div className="wcp-topline"><a href="/" className="wcp-back"><ArrowLeft size={17}/> Back to deal feed</a><div className="wcp-header-tools"><span className="wcp-page-tag"><Tag size={15}/> Coupons & cart planning</span>{props.headerTools}</div></div>
    <header className="wcp-hero"><div><div className="wcp-eyebrow">MAKE THE NUMBERS WORK</div><h1>A little planning.<br/><span>A better basket.</span></h1><p>Build a Walmart shopping list, check sourced offers, and calculate what they could save.</p></div><div className="wcp-hero-art" aria-hidden="true"><PlannerGlyph/><span className="wcp-art-note">Items + offers<br/><strong>One clear estimate.</strong></span></div></header>
    <nav className="wcp-jumps" aria-label="Planner sections"><a href="#wcp-basket-title">Your basket</a><a href="#wcp-summary-title">Calculate</a>{props.addonPanel&&<a href="#wcp-addon-title">Extra item check</a>}<a href="#coupon-library-title">Coupon shelf</a></nav><div className="wcp-workspace">
      <div className="wcp-main-column">
        <section className="wcp-panel wcp-basket" aria-labelledby="wcp-basket-title">
          <div className="wcp-section-heading"><div><span className="wcp-step">01</span><h2 id="wcp-basket-title">Your planning basket</h2></div><span className="wcp-count">{units} {units===1?'item':'items'} · {props.items.length} {props.items.length===1?'line':'lines'}</span></div>
          <p className="wcp-support">{props.basketNote??'This planner does not read or change your Walmart cart.'}</p>{props.basketTools}
          <label className="wcp-fulfillment"><span><Truck size={17}/> How are you shopping?</span><span className="wcp-select-wrap"><select value={props.channel} onChange={event=>props.onChannel(event.target.value as Channel)} aria-label="Fulfillment method"><option value="shipping">Shipping</option><option value="pickup">Pickup</option><option value="delivery">Delivery</option><option value="in_store">In store</option></select><ChevronDown size={15}/></span></label>
          {props.items.length?<ul className="wcp-cart-lines">{props.items.map(item=><li key={item.key}><CartItemRow item={item} atUnitLimit={units>=500} editing={editKey===item.key} onEdit={()=>setEditKey(item.key)} onCancel={()=>setEditKey(null)} onSave={patch=>{props.onUpdateItem(item.key,patch);setEditKey(null);}} onQuantity={quantity=>props.onUpdateItem(item.key,{title:item.title,unitPriceCents:item.unitPriceCents,quantity})} onRemove={()=>{props.onRemoveItem(item.key);if(editKey===item.key)setEditKey(null);}}/></li>)}</ul>:<div className="wcp-empty-basket"><span className="wcp-empty-icon"><ShoppingBasket size={29}/></span><h3>Start with what you need.</h3><p>Add a saved Walmart find below, or enter any item and its regular price.</p></div>}
          <button className="wcp-add-manual" ref={manualButton} aria-expanded={manualOpen} aria-controls="wcp-manual-form" onClick={()=>setManualOpen(!manualOpen)}><span><Plus size={18}/> Add an item manually</span>{manualOpen?<Minus size={16}/>:<ChevronDown size={16}/>}</button>
          {manualOpen&&<ManualItemForm onAdd={item=>{props.onAddManual(item);closeManual();}} onCancel={closeManual} disabled={props.items.length>=50}/>}
          <CartImport existingLines={props.items.length} existingUnits={units} onImport={props.onImport}/>
          {props.items.length>=50&&<p className="wcp-inline-message" role="status">This basket has reached the 50-line limit.</p>}
        </section>
        <section className="wcp-panel wcp-manual-offers" aria-labelledby="wcp-manual-offers-title"><div className="wcp-section-heading"><div><span className="wcp-step"><PenLine size={13}/></span><h2 id="wcp-manual-offers-title">Your coupon estimates</h2></div><span className="wcp-count">This session only</span></div><p className="wcp-support">Try a coupon you found. Its rules remain unverified, and each conditional amount is shown separately.</p>{manualOffers.length>0&&<div className="wcp-manual-offer-list">{manualOffers.map(offer=><CouponDiscoveryCard key={offer.id} offer={offer} now={props.now} selected={props.selectedOfferIds.includes(offer.id)} selectionFull={props.selectedOfferIds.length>=10} assessment={assessments.get(offer.id)} applied={false} conditionalSubtotalCents={currentResult?.knownSubtotalCents} hasUnknownPrices={currentResult?.subtotalCents===null} copyMessage={props.copyStatus?.offerId===offer.id?props.copyStatus.message:undefined} onToggle={()=>props.onToggleOffer(offer.id)} onCopy={()=>props.onCopyCode(offer.id,offer.code!)} onRemove={()=>props.onRemoveOffer(offer.id)}/>)}</div>}<button className="wcp-add-manual" ref={offerButton} aria-expanded={manualOfferOpen} aria-controls="wcp-manual-coupon-form" onClick={()=>setManualOfferOpen(!manualOfferOpen)}><span><Plus size={18}/> Add a coupon estimate</span><ChevronDown size={16}/></button>{manualOfferOpen&&<ManualCouponForm items={props.previewItem?[...props.items,{...props.previewItem,title:`Preview item — ${props.previewItem.title} (not in basket)`}]:props.items} channel={props.channel} onAdd={offer=>{props.onAddOffer(offer);closeOffer();}} onCancel={closeOffer}/>}</section>
      </div>
      <aside className="wcp-summary-column" aria-label="Calculated basket estimate"><CartSummary result={props.result} dirty={props.dirty} calculating={props.calculating} error={props.calculationError} itemCount={props.items.length} selectedOfferCount={props.selectedOfferIds.length} calculatedAt={props.calculatedAt} onCalculate={props.onCalculate}/></aside>
    </div>
    <div className="wcp-extra-workspace">
        {props.addonPanel}
        <SavedProductSearch onPreview={props.onPreviewProduct} query={props.search} products={props.products} total={props.productTotal} loading={props.productsLoading} error={props.productsError} hasMore={props.hasMoreProducts} loadingMore={props.loadingMoreProducts} onQuery={props.onSearch} onRetry={props.onSearchRetry} onMore={props.onProductsMore} onAdd={props.onAddProduct} atLimit={props.items.length>=50||units>=500}/>
    </div>
    <section className="wcp-discover" aria-labelledby="wcp-offers-title"><div className="wcp-discover-heading"><div><div className="wcp-eyebrow">PUBLIC OFFER DISCOVERIES</div><h2 id="wcp-offers-title">Coupons with the details attached.</h2><p>Source, timing, and requirements stay visible. Select offers to assess against your basket.</p></div><span className="wcp-offer-count">{props.selectedOfferIds.length} / 10 selected</span></div>
      {props.offersLoading&&<p className="wcp-inline-message" role="status">Checking available coupon sources…</p>}
      {props.offersError&&<p className="wcp-error" role="alert">{props.offersError}</p>}
      {!props.offersLoading&&!props.offersError&&!sourceOffers.length&&<div className="wcp-empty-offers"><span className="wcp-empty-icon"><Tag size={25}/></span><div><h3>No current coupon matches for the basket or preview item.</h3><p>Your basket still works for price planning. Add your own coupon estimate above to see its standalone conditional amount.</p></div></div>}
      <div className="wcp-offer-grid">{sourceOffers.map(offer=><CouponDiscoveryCard key={offer.id} offer={offer} now={props.now} selected={props.selectedOfferIds.includes(offer.id)} selectionFull={props.selectedOfferIds.length>=10} assessment={assessments.get(offer.id)} applied={currentResult?.bestVerifiedPlan.appliedOfferIds.includes(offer.id)??false} conditionalSubtotalCents={currentResult?.knownSubtotalCents} hasUnknownPrices={currentResult?.subtotalCents===null} copyMessage={props.copyStatus?.offerId===offer.id?props.copyStatus.message:undefined} onToggle={()=>props.onToggleOffer(offer.id)} onCopy={()=>props.onCopyCode(offer.id,offer.code!)}/>)}</div>
    </section>
    {props.library}<footer className="wcp-footer"><ShoppingBasket size={16}/><p>Planning estimates use the prices and offer rules supplied. Final acceptance, taxes, shipping, and fees are confirmed at Walmart checkout.</p></footer><SiteInfoLinks/>
  </main>;
}

function CartItemRow({item,atUnitLimit,editing,onEdit,onCancel,onSave,onQuantity,onRemove}:{item:CartLine;atUnitLimit:boolean;editing:boolean;onEdit:()=>void;onCancel:()=>void;onSave:(patch:Pick<CartItem,'title'|'quantity'|'unitPriceCents'>)=>void;onQuantity:(quantity:number)=>void;onRemove:()=>void}) {
  const link=safeLink(item.productUrl,true);
  return <article className="wcp-cart-item"><div className="wcp-item-top"><span className="wcp-product-art" aria-hidden="true"><Package size={22}/></span><div className="wcp-item-identity"><h3>{item.title}</h3>{(item.sellerId||item.variantId||item.listingOfferId)&&<details className="wcp-item-seller"><summary>Review listing identity</summary>{item.sellerId&&<p>Seller reference: {item.sellerId}</p>}{item.variantId&&<p>Variant reference: {item.variantId}</p>}{item.listingOfferId&&<p>Listing reference: {item.listingOfferId}</p>}<p>Confirm this seller, variant and listing on Walmart before buying.</p></details>}<span className="wcp-item-origin">{item.origin==='saved'?'Saved product':'Manually entered'}{item.priceVerified!==true&&' · price unverified'}</span>{item.checkedAt&&<span className="wcp-item-origin">Source checked {shortDate(item.checkedAt)}</span>}</div><button className="wcp-icon-button" aria-label={`Remove ${item.title}`} onClick={onRemove}><Trash2 size={17}/></button></div>
    <div className="wcp-item-controls"><div><strong>{item.unitPriceCents===null?'Price needed':usd(item.unitPriceCents)}</strong><span className="wcp-unit-label">each</span>{item.unitPriceCents!==null&&item.quantity>1&&<small>{usd(item.unitPriceCents*item.quantity)} for {item.quantity}</small>}</div><div className="wcp-quantity" aria-label={`Quantity for ${item.title}`}><button onClick={()=>onQuantity(item.quantity-1)} disabled={item.quantity<=1} aria-label={`Decrease quantity of ${item.title}`}><Minus size={15}/></button><output aria-label="Quantity">{item.quantity}</output><button onClick={()=>onQuantity(item.quantity+1)} disabled={item.quantity>=99||atUnitLimit} aria-label={`Increase quantity of ${item.title}`}><Plus size={15}/></button></div></div>
    <div className="wcp-item-actions"><button className="wcp-text-button" aria-expanded={editing} onClick={editing?onCancel:onEdit}><PenLine size={14}/>{editing?'Close editor':'Edit item & price'}</button>{link&&<a href={link} target="_blank" rel="noopener noreferrer">Product page <ArrowUpRight size={14}/></a>}</div>
    {editing&&<EditItemForm key={item.key} item={item} onSave={onSave} onCancel={onCancel}/>}
  </article>;
}

function EditItemForm({item,onSave,onCancel}:{item:CartItem;onSave:(patch:Pick<CartItem,'title'|'quantity'|'unitPriceCents'>)=>void;onCancel:()=>void}) {
  const [title,setTitle]=useState(item.title),[price,setPrice]=useState(item.unitPriceCents===null?'':(item.unitPriceCents/100).toFixed(2)),[quantity,setQuantity]=useState(String(item.quantity)),[error,setError]=useState('');
  function submit(event:FormEvent){event.preventDefault();try{const parsed=parseEntry(title,price,quantity);onSave({title:parsed.title,unitPriceCents:parsed.unitPriceCents,quantity:parsed.quantity});}catch(value){setError(value instanceof Error?value.message:'Check the item fields.');}}
  return <form className="wcp-entry-form wcp-edit-form" onSubmit={submit}>{item.itemId&&<p className="wcp-form-note">Changing the item name removes its saved product match. Price and quantity edits keep the match.</p>}<label>Item name<input value={title} onChange={event=>setTitle(event.target.value)} required maxLength={500}/></label><div className="wcp-entry-pair"><label>Unit price <span>optional</span><span className="wcp-money-field"><span>$</span><input inputMode="decimal" value={price} onChange={event=>setPrice(event.target.value)} placeholder="Unknown" aria-label="Edited unit price in dollars"/></span></label><label>Quantity<input inputMode="numeric" value={quantity} onChange={event=>setQuantity(event.target.value)} required maxLength={2}/></label></div>{error&&<p className="wcp-error" role="alert">{error}</p>}<div className="wcp-form-actions"><button type="submit" className="wcp-secondary-button"><Check size={16}/> Save changes</button><button type="button" className="wcp-text-button" onClick={onCancel}>Cancel</button></div></form>;
}

export function ManualItemForm({onAdd,onCancel,disabled=false}:{onAdd:(item:ManualItem)=>void;onCancel:()=>void;disabled?:boolean}) {
  const [title,setTitle]=useState(''),[url,setUrl]=useState(''),[price,setPrice]=useState(''),[quantity,setQuantity]=useState('1'),[error,setError]=useState('');
  function submit(event:FormEvent){event.preventDefault();try{onAdd(parseEntry(title,price,quantity,url));}catch(value){setError(value instanceof Error?value.message:'Check the item fields.');}}
  return <form id="wcp-manual-form" className="wcp-entry-form" onSubmit={submit}><label>Item name<input value={title} onChange={event=>setTitle(event.target.value)} placeholder="What are you shopping for?" required maxLength={500}/></label><div className="wcp-entry-pair"><label>Unit price <span>optional</span><span className="wcp-money-field"><span>$</span><input inputMode="decimal" value={price} onChange={event=>setPrice(event.target.value)} placeholder="Unknown" aria-label="Unit price in dollars"/></span></label><label>Quantity<input inputMode="numeric" value={quantity} onChange={event=>setQuantity(event.target.value)} required maxLength={2}/></label></div><label>Walmart product link or item ID <span>optional</span><input type="text" autoComplete="off" value={url} onChange={event=>setUrl(event.target.value)} placeholder="https://www.walmart.com/ip/…" maxLength={2048}/></label><p className="wcp-form-note">Regular-price items are welcome. Leave a price blank if you do not know it yet.</p>{error&&<p className="wcp-error" role="alert">{error}</p>}<div className="wcp-form-actions"><button type="submit" className="wcp-secondary-button" disabled={disabled}><Plus size={16}/> Add to planner</button><button type="button" className="wcp-text-button" onClick={onCancel}>Cancel</button></div></form>;
}

export function SavedProductSearch({query,products,total,loading,error,hasMore,loadingMore,onQuery,onRetry,onMore,onAdd,onPreview,atLimit}:{onPreview?:(product:SavedProduct)=>void;query:string;products:readonly SavedProduct[];total:number|null;loading:boolean;error?:string;hasMore:boolean;loadingMore?:boolean;onQuery:(query:string)=>void;onRetry:()=>void;onMore:()=>void;onAdd:(product:SavedProduct)=>void;atLimit:boolean}) {
  return <section className="wcp-panel wcp-saved-products" aria-labelledby="wcp-search-title"><div className="wcp-section-heading"><div><span className="wcp-step">02</span><h2 id="wcp-search-title">Saved Walmart finds</h2></div></div><p className="wcp-support">Search the Walmart products saved in our deal feed. This is not Walmart’s full catalog.</p><label className="wcp-search"><Search size={18}/><input value={query} onChange={event=>onQuery(event.target.value)} placeholder="Search saved products…" aria-label="Search saved Walmart products" maxLength={160}/>{query&&<button onClick={()=>onQuery('')} aria-label="Clear saved product search"><X size={17}/></button>}</label><div className="wcp-search-meta" role="status">{loading?'Searching saved products…':total===null?'Saved product availability is not confirmed':`${total} saved ${total===1?'product':'products'}${query?' matching your search':''}`}</div>
    {error&&<div className="wcp-error" role="alert"><p>{error}</p><button className="wcp-text-button" onClick={onRetry}>Try again</button></div>}
    {!loading&&!error&&!products.length&&<div className="wcp-small-empty"><Search size={22}/><p>No saved products match. You can add any Walmart item manually above.</p></div>}
    <ul className="wcp-product-results" aria-busy={loading}>{products.map(product=><li key={product.id}><span className="wcp-product-art" aria-hidden="true"><Package size={20}/></span><div><h3>{product.title}</h3><p><strong>{product.priceCents===null?'Price not saved':usd(product.priceCents)}</strong>{product.conditionLabel&&<span>{product.conditionLabel}</span>}</p><small>Checked {shortDate(product.checkedAt)}</small></div><button className="wcp-product-add" onClick={()=>onAdd(product)} disabled={atLimit||loading||product.adding} aria-label={`Add ${product.title} to your planner`}><Plus size={18}/><span>{product.adding?"Checking…":"Add"}</span></button>{onPreview&&<button className="wcp-product-preview" onClick={()=>onPreview(product)} disabled={atLimit||loading||product.adding} aria-label={`Preview ${product.title} as an extra item`}>Compare as extra item <ArrowRight size={15}/></button>}{product.message&&<p className="wcp-product-message" role="status">{product.message}</p>}</li>)}</ul>
    {hasMore&&<button className="wcp-more-button" disabled={loadingMore||loading} onClick={onMore}>{loadingMore?'Loading more…':'More saved products'}<ChevronDown size={16}/></button>}
  </section>;
}

function AmountRow({label,value,emphasis=false}:{label:string;value:ReactNode;emphasis?:boolean}) {return <div className={emphasis?'wcp-amount-row is-emphasis':'wcp-amount-row'}><dt>{label}</dt><dd>{value}</dd></div>;}

export function CartSummary({result,dirty,calculating,error,itemCount,selectedOfferCount,calculatedAt,onCalculate}:{result:CartResult|null;dirty:boolean;calculating:boolean;error?:string;itemCount:number;selectedOfferCount:number;calculatedAt?:string;onCalculate:()=>void}) {
  const current=dirty?null:result,plan=current?.bestVerifiedPlan;
  const amount=(value:number|null|undefined,unknown='Not known')=>value===null||value===undefined?<span className="wcp-unknown">{unknown}</span>:usd(value);
  return <section className="wcp-panel wcp-summary"><span className="wcp-summary-icon"><Calculator size={23}/></span><div className="wcp-eyebrow">THE BASKET BREAKDOWN</div><h2 id="wcp-summary-title">See what adds up.</h2><p className="wcp-support">{selectedOfferCount} {selectedOfferCount===1?'offer':'offers'} selected for assessment.</p>
    <button className="wcp-calculate" disabled={!itemCount||calculating} onClick={onCalculate}><Calculator size={18}/>{calculating?'Calculating…':result?'Calculate again':'Calculate savings'}<span aria-hidden="true">→</span></button>
    <div className="wcp-calculation-status" role="status" aria-live="polite">{calculating?'Checking the supported offer combinations…':dirty&&result?'Basket changed. Calculate again for updated amounts.':!current?'Add your items, then calculate to see the estimate.':`Calculated${calculatedAt?` ${shortDate(calculatedAt)}`:''}.`}</div>
    {error&&<p className="wcp-error" role="alert">{error}</p>}
    <dl className="wcp-breakdown"><AmountRow label="Merchandise subtotal" value={current?amount(current.subtotalCents,'Some prices missing'):'—'}/>{current?.subtotalCents===null&&<AmountRow label="Known item prices" value={usd(current.knownSubtotalCents)}/>}
      <AmountRow label="Immediate offer savings" value={plan?(plan.discountCents?`−${usd(plan.discountCents)}`:usd(0)):'—'}/><AmountRow label="Merchandise after offers" value={plan?amount(plan.merchandiseAfterCents):'—'} emphasis/>
    </dl>
    <div className="wcp-fee-section"><span className="wcp-detail-label">CHECKOUT CHARGES</span><dl><AmountRow label="Shipping / delivery" value={plan?amount(plan.charges.shippingCents,'Not quoted'):'Not quoted'}/><AmountRow label="Tax" value={plan?amount(plan.charges.taxCents,'Not quoted'):'Not quoted'}/><AmountRow label="Other fees" value={plan?amount(plan.charges.feesCents,'Not quoted'):'Not quoted'}/></dl></div>
    <div className="wcp-pay-now"><span>Estimated pay now</span><strong>{plan?.payNowCents!==null&&plan?.payNowCents!==undefined?usd(plan.payNowCents):'Total not yet known'}</strong>{plan?.payNowCents===null&&<p>{plan.merchandiseAfterCents===null?'Complete the item prices and checkout charges.':'Merchandise is calculated. Checkout charges are still needed.'}</p>}</div>
    <div className="wcp-later-cash"><div><Clock3 size={17}/><span>Walmart Cash earned later</span><strong>{plan?usd(plan.futureCashCents):'—'}</strong></div><p>Future credit is kept separate. It does not reduce today’s payment.</p></div>
    {plan&&<p className="wcp-form-note">{plan.certainty==='verified_inputs'?'Calculation uses the confirmed inputs supplied.':'This estimate includes unverified or incomplete inputs.'} Checkout acceptance still needs confirmation.</p>}
    {current?.notes.length? <details className="wcp-calculation-notes"><summary>Calculation details <ChevronDown size={15}/></summary><ul>{current.notes.map((note,index)=><li key={index}>{note}</li>)}</ul></details>:null}
  </section>;
}

export function CouponDiscoveryCard({offer,now,selected,selectionFull,assessment,applied,conditionalSubtotalCents,hasUnknownPrices=false,copyMessage,onToggle,onCopy,onRemove}:{offer:DiscoveredOffer;now:string;selected:boolean;selectionFull:boolean;assessment?:OfferAssessment;applied:boolean;conditionalSubtotalCents?:number;hasUnknownPrices?:boolean;copyMessage?:string;onToggle:()=>void;onCopy:()=>void;onRemove?:()=>void}) {
  const link=safeLink(offer.sourceUrl),expired=offer.expiresAt!==null&&Date.parse(offer.expiresAt)<=Date.parse(now);
  const value=offer.kind==='percent'?`${(offer.percentBps??0)/100}%`:offer.amountCents!==undefined?usd(offer.amountCents):'Offer';
  const kind=offer.kind==='future_cash'?'earned later':'off eligible items';
  return <article className={`wcp-coupon-card${selected?' is-selected':''}`}><div className="wcp-coupon-top"><span className="wcp-coupon-art" aria-hidden="true"><Tag size={21}/></span><span className={`wcp-evidence-badge${expired?' is-expired':''}`}>{expired?'Expired':offer.origin==='manual'?'Your coupon estimate':offer.verified?'Rules verified':'Needs verification'}</span></div><div className="wcp-offer-value"><strong>{value}</strong><span>{kind}</span></div><h3>{offer.title}</h3><p className="wcp-coupon-channel">{offer.channel==='any'?'Check eligible fulfillment':{shipping:'Shipping',pickup:'Pickup',delivery:'Delivery',in_store:'In store'}[offer.channel]}{offer.minimumSpendCents!==undefined?` · ${usd(offer.minimumSpendCents)} eligible minimum`:''}{offer.minimumQuantity!==undefined?` · minimum ${offer.minimumQuantity} items`:''}</p>
    {offer.code&&<button className="wcp-coupon-code" onClick={onCopy} aria-label={`Copy coupon code ${offer.code}`}><code>{offer.code}</code><Copy size={16}/></button>}
    <div className="wcp-offer-evidence">{link?<a href={link} target="_blank" rel="noopener noreferrer">{offer.sourceLabel||'View offer source'}<ArrowUpRight size={14}/></a>:<span>Source not supplied</span>}<span><Clock3 size={13}/>{offer.expiresAt?`${expired?'Ended':'Ends'} ${shortDate(offer.expiresAt)}`:'Expiry not confirmed'}</span>{offer.evidenceAt&&<span>Source checked {shortDate(offer.evidenceAt)}</span>}</div>
    {!!offer.requirements?.length&&<ul className="wcp-requirements">{offer.requirements.map((requirement,index)=><li key={index}>{requirement}</li>)}</ul>}
    {assessment&&<div className={`wcp-assessment is-${assessment.status}`}><strong>{applied?'Included in this calculation':assessment.status==='eligible'?'Eligible on the supplied inputs':assessment.status==='ineligible'?'Does not match this basket':'More details needed'}</strong>{assessment.requirements.length>0&&<ul>{assessment.requirements.map((requirement,index)=><li key={index}>{requirement}</li>)}</ul>}{assessment.status==='needs_verification'&&assessment.potentialSavingCents!==null&&<div className="wcp-conditional-estimate"><span>If accepted — excludes tax and fees</span>{offer.kind==='future_cash'?<><strong>{usd(assessment.potentialSavingCents)} Cash later</strong><p>Payment today stays unchanged.</p></>:<><strong>{conditionalSubtotalCents!==undefined?usd(Math.max(0,conditionalSubtotalCents-assessment.potentialSavingCents)):usd(assessment.potentialSavingCents)}</strong><p>{conditionalSubtotalCents!==undefined?'Known merchandise after this offer alone.':'Potential immediate saving from this offer alone.'} {hasUnknownPrices?'Some prices are missing; this is a partial amount. ':''}Not stacked or included in calculated savings.</p></>}</div>}</div>}
    <button className="wcp-select-offer" disabled={!selected&&(selectionFull||expired)} aria-pressed={selected} onClick={onToggle}>{selected?<Check size={17}/>:<Plus size={17}/>} {selected?'Selected for calculation':expired?'Offer ended':'Assess with my basket'}</button>{onRemove&&<button className="wcp-text-button wcp-remove-estimate" onClick={onRemove}><Trash2 size={14}/> Remove estimate</button>}{copyMessage&&<p className="wcp-copy-status" role="status">{copyMessage}</p>}
  </article>;
}

function PlannerGlyph(){return <svg viewBox="0 0 180 150" fill="none" aria-hidden="true"><circle cx="89" cy="78" r="62" className="wcp-art-orbit"/><path d="M45 64h94l-10 58H56L45 64Z" className="wcp-art-basket"/><path d="m65 64 21-35m34 35-20-35M74 80v25m18-25v25m18-25v25" className="wcp-art-stroke"/><rect x="116" y="20" width="38" height="43" rx="10" transform="rotate(12 116 20)" className="wcp-art-tag"/><path d="m128 38 14 3m-9 5 5-14" className="wcp-art-stroke"/><circle cx="44" cy="38" r="5" className="wcp-art-dot"/><circle cx="148" cy="104" r="3" className="wcp-art-dot"/></svg>;}
