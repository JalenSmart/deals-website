"use client";
import PublisherOfferBlock,{PublisherAttribution} from './publisher-offer';
import PennySection from './penny-section';
import {Coins} from 'lucide-react';

import { useEffect, useMemo, useState, useRef, useLayoutEffect } from "react";
import { Bookmark, ArrowDown, ArrowRight, ArrowUpRight, Check, ChevronDown, Clock3, ExternalLink, Flame, Gamepad2, Headphones, HeartPulse, LayoutGrid, Menu, Package, RefreshCw, Search, Shirt, SlidersHorizontal, Sparkles, Tag, Tent, TrendingDown, X, Zap, Baby, House, Radio, Moon, Sun, Bell, Hammer, ShoppingBasket, CarFront, PawPrint, MapPin, UserRound, Laptop, Smartphone, Camera, Footprints, Gem, Puzzle, Layers3, CookingPot, Cross, Flower2, BriefcaseBusiness, Palette, BookOpen, Music, Luggage, Utensils, Code2, Plane, Factory } from "lucide-react";
import AccountSetup,{type Account} from "./account-setup";
import {accountRequest} from '../lib/account-request';
import NearbyStores,{type Area} from "./nearby-stores";
import StoreDirectory from "./store-directory";
import AlertSetup from "./alert-setup";
import Modal from "./modal";
import SpotlightCarousel from "./spotlight-carousel";
import OfferQualifiers from './offer-qualifiers';
import OfferIdentity from './offer-identity';
import CouponBreakdown from "./coupon-breakdown";
import DealShare from "./deal-share";
import PriceHistory from "./price-history";
import SiteInfoLinks from "./site-info-links";
import FilterShare from "./filter-share";
import ListingFreshness from "./source-freshness";
import {useExplorerFilters} from "./use-explorer-filters";
import {maximumPrice} from "../lib/explorer-filters";
import {productLinkKey} from "../lib/product-search";
import {retailerDirectory,nearbyBrands} from "../lib/stores";
import SavedFinds,{SaveFindButton} from "./saved-finds";
import {useSavedFinds} from "./use-saved-finds";
import {dealIdFromSearch} from "../lib/deal-links";
import {isCurrentOffer} from "../lib/deal-freshness";
import {useDealTools} from "./use-deal-tools";
import {projectDealToolResults} from "../lib/deal-tool-results";
import {imageCandidates} from "../lib/images";
import {ProductPhoto} from "./product-photo";
import {ShoppingFilterPanel,ProductShoppingDetails} from './shopping-filter-panel';
import {shoppingFacetOptions} from '../lib/shopping-facets';
import {shoppingFilterKeys,canonicalShoppingFilters,hasShoppingFilters} from '../lib/shopping-filters';
import {usePagedFeed} from "./use-paged-feed";
import {useDealDetail} from "./use-deal-detail";
import type {FeedQuery,FeedSummary,ListingRow} from "../lib/feed-query";
import { categories, money, relative, saving, type Category, type Deal } from "../lib/catalog";

const categoryIcons = { all: LayoutGrid, electronics: Headphones, gaming: Gamepad2, clothing: Shirt, kids: Baby, home: House, beauty: HeartPulse, sports: Tent, tools: Hammer, grocery: ShoppingBasket, automotive: CarFront, pets: PawPrint, computers:Laptop, phones:Smartphone, cameras:Camera, shoes:Footprints, jewelry:Gem, toys:Puzzle, collectibles:Layers3, appliances:CookingPot, health:Cross, garden:Flower2, office:BriefcaseBusiness, arts:Palette, books:BookOpen, music:Music, luggage:Luggage, food:Utensils, software:Code2, travel:Plane, industrial:Factory, other:Package };
const initial:FeedSummary={totalCurrent:0,categories:[],retailers:[],localZipCounts:[],sources:[],updatedAt:"",scanning:false};
function listingDeal(row:ListingRow):Deal{return {...row,imageFallbacks:row.imageFallbacks?[...row.imageFallbacks]:undefined,category:row.category as Category,coupon:row.couponText,url:"",availableAt:null,note:null,reference:""};}
export default function DealExplorer() {
  const saved=useSavedFinds();
  const [savedOpen,setSavedOpen]=useState(false);
  const [categoryQuery,setCategoryQuery]=useState("");
  const explorer=useExplorerFilters();
  const {category,query,retailer,sort,condition,maxPrice,minDiscount,includeCoupons,sourceZip,priceContext,productType,ageRange,clothingSize,audience}=explorer.filters;
  const shoppingFilters=useMemo(()=>canonicalShoppingFilters({productType,ageRange,clothingSize,audience}),[productType,ageRange,clothingSize,audience]);
  const setCategory=(value:Category|'all')=>explorer.setFilter('category',value);
  const setQuery=(value:string)=>{explorer.setFilter('query',value);setSearchNote('');};
  const setRetailer=(value:string)=>explorer.setFilter('retailer',value);
  const setSort=(value:string)=>explorer.setFilter('sort',value as FeedQuery['sort']);
  const setCondition=(value:string)=>explorer.setFilter('condition',value as FeedQuery['condition']);
  const setMaxPrice=(value:string)=>explorer.setFilter('maxPrice',value);
  const setMinDiscount=(value:number)=>explorer.setFilter('minDiscount',value);
  const setSourceZip=(value:string)=>explorer.setFilter('sourceZip',value);
  const setPriceContext=(value:NonNullable<FeedQuery['priceContext']>)=>explorer.setFilter('priceContext',value);
  const setIncludeCoupons=(value:boolean)=>explorer.setFilter('includeCoupons',value);
  const urlReady=explorer.ready;
  const [searchNote,setSearchNote]=useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  function setSelected(deal:Deal|null){
    const id=deal?.id||null;setSelectedId(id);
    const url=new URL(location.href);id?url.searchParams.set("deal",id):url.searchParams.delete("deal");history.replaceState(history.state,"",url);
  }
  const [now,setNow]=useState(Date.now());
  const [theme,setTheme] = useState("dark");
  const [storesOpen,setStoresOpen]=useState(false);
  const [alertsOpen,setAlertsOpen] = useState(false);
  const [accountOpen,setAccountOpen]=useState(false),[account,setAccount]=useState<Account|null>(null);
  const [preferStores,setPreferStores]=useState(true),[preferenceReady,setPreferenceReady]=useState(false),[preferenceNote,setPreferenceNote]=useState('');
  useEffect(()=>{
    const read=()=>{try{setPreferStores(localStorage.getItem('pd-prefer-stores-v1')!=='off');}catch{/* Keep the current choice in this tab when storage is unavailable. */}setPreferenceReady(true);};
    const changed=(event:StorageEvent)=>{if(event.key===null||event.key==='pd-prefer-stores-v1')read();};read();window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);
  },[]);
  const changeStorePreference=(enabled:boolean)=>{setPreferStores(enabled);try{localStorage.setItem('pd-prefer-stores-v1',enabled?'on':'off');setPreferenceNote('');}catch{setPreferenceNote('This choice is kept for this tab. Browser storage is unavailable.');}};
  const [areaOpen,setAreaOpen]=useState(false),[area,setArea]=useState<Area|null>(null);
  const openAlerts=()=>{if(account?.profile)setAlertsOpen(true);else setAccountOpen(true);};
  const accountHydration=useRef<AbortController|null>(null),accountRevision=useRef(0);
  const cancelAccountHydration=()=>{accountRevision.current++;accountHydration.current?.abort();};
  const publishAccount=(next:Account|null)=>{cancelAccountHydration();setAccount(next);};
  useEffect(()=>{const controller=new AbortController(),revision=accountRevision.current;accountHydration.current=controller;void accountRequest('session',{signal:controller.signal}).then(data=>{if(!controller.signal.aborted&&revision===accountRevision.current)setAccount(data.account||null);}).catch(()=>{});return()=>controller.abort();},[]);

  const favoriteStores=useMemo(()=>{const known=new Set([...retailerDirectory,...nearbyBrands].map(store=>store.id));return [...new Set(account?.profile?.favoriteStores.filter(id=>known.has(id))||[])].sort();},[account]);
  const recommendationHome=query===''&&category==='all'&&retailer==='all'&&sort==='best'&&!hasShoppingFilters(shoppingFilters);
  const preferredStores=preferenceReady&&preferStores&&recommendationHome?favoriteStores:undefined;
  const filters:FeedQuery=useMemo(()=>({query,category,retailer,sort,condition,maxPrice:maximumPrice(maxPrice),minDiscount,includeCoupons,sourceZip:/^\d{5}$/.test(sourceZip)?sourceZip:null,priceContext,...shoppingFilters,...(preferredStores?.length?{preferredStores}:{})}),[query,category,retailer,sort,condition,maxPrice,minDiscount,includeCoupons,sourceZip,priceContext,preferredStores,shoppingFilters]);
  const feed=usePagedFeed(filters,urlReady);
  const {error,refresh,loadMore,loadingMore}=feed;
  const snapshotExpired=!!feed.data?.snapshot&&feed.data.snapshot.expiresAt<=now;
  const pending=!urlReady||feed.pending,loading=!urlReady||feed.loading||(snapshotExpired&&pending);
  const lastSummary=useRef<FeedSummary>(initial);
  if(feed.data)lastSummary.current=feed.data.summary;
  const catalog=feed.data?.summary||lastSummary.current;
  const totalCurrent=catalog.totalCurrent;
  const results=useMemo(()=>feed.results.filter(d=>d.validUntil>now).map(listingDeal),[feed.results,now]);
  const totalMatching=snapshotExpired?0:feed.data?.totalMatching||0;
  const highlights=useMemo(()=>(feed.data?.highlights||[]).filter(d=>d.validUntil>now).map(listingDeal),[feed.data?.highlights,now]);
  const couponPlans=useMemo(()=>new Map(feed.results.filter(d=>d.validUntil>now).map(d=>[d.id,d.coupon])),[feed.results,now]);
  const detail=useDealDetail(selectedId);
  const selected=detail.deal&&isCurrentOffer(detail.deal,now)?detail.deal:null;
  const priceReference=selected?.reference.trim().replace(/[:.;\s]+$/g,"").toLowerCase()||"the store’s reference price";
  const selectedSource=selected?catalog.sources.find(s=>s.id===selected.source):undefined;
  const sourceById=useMemo(()=>new Map(catalog.sources.map(s=>[s.id,s])),[catalog.sources]);
  const stores=useMemo(()=>catalog.retailers.map(s=>[s.id,s.name] as [string,string]),[catalog.retailers]);
  // Preserve the visible card when a complete replacement snapshot is ready.
  const anchor=useRef<{id:string;top:number}|null>(null);
  useLayoutEffect(()=>{
    const saved=anchor.current;
    if(saved){const card=[...document.querySelectorAll<HTMLElement>(".deal-card[data-deal-id]")].find(el=>el.dataset.dealId===saved.id);if(card)window.scrollBy(0,card.getBoundingClientRect().top-saved.top);}
    const record=()=>{const card=[...document.querySelectorAll<HTMLElement>(".deal-card[data-deal-id]")].find(el=>window.scrollY>120&&el.getBoundingClientRect().bottom>100&&el.getBoundingClientRect().top<Math.min(300,innerHeight/2));anchor.current=card?{id:card.dataset.dealId!,top:card.getBoundingClientRect().top}:null;};
    record();window.addEventListener("scroll",record,{passive:true});return()=>window.removeEventListener("scroll",record);
  },[feed.data]);

  useEffect(() => {
    let savedTheme = "dark"; try { savedTheme = localStorage.getItem("pd:theme") === "light" ? "light" : "dark"; } catch {} setTheme(savedTheme); document.documentElement.dataset.theme=savedTheme;
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const visible=()=>{if(!document.hidden)setNow(Date.now());};document.addEventListener('visibilitychange',visible);
    setSelectedId(dealIdFromSearch(location.search));
    const navigate=()=>setSelectedId(dealIdFromSearch(location.search));window.addEventListener("popstate",navigate);
    return () => { clearInterval(clock); document.removeEventListener('visibilitychange',visible); window.removeEventListener("popstate",navigate); };
  }, []);
  useEffect(() => {
    const onEscape = (e: KeyboardEvent) => { if (e.key === "Escape") { setSelected(null); setSourcesOpen(false); setSidebarOpen(false); } };
    document.addEventListener("keydown", onEscape); return () => document.removeEventListener("keydown", onEscape);
  }, []);
  const filterCount=(retailer!=="all"?1:0)+(condition!=="all"?1:0)+(maxPrice?1:0)+(minDiscount?1:0)+(filters.sourceZip?1:0)+(priceContext!=='all'?1:0)+shoppingFilterKeys.reduce((count,key)=>count+(shoppingFilters[key]?.length||0),0);
  const activeSources = catalog.sources.filter(s => s.state === "live").length;
  const showHighlights = category === "all" && !query && retailer === "all" && sort === "best" && !hasShoppingFilters(shoppingFilters);
  const categoryName = categories.find(c => c.id === category)?.name || "All deals";
  const activeFilters:{id:string;label:string;clear:()=>void}[]=[];
  if(query)activeFilters.push({id:'query',label:`Search: ${query}`,clear:()=>setQuery('')});
  if(category!=='all')activeFilters.push({id:'category',label:categoryName,clear:()=>setCategory('all')});
  if(retailer!=='all')activeFilters.push({id:'retailer',label:retailerDirectory.find(store=>store.id===retailer)?.name||stores.find(([id])=>id===retailer)?.[1]||retailer,clear:()=>setRetailer('all')});
  if(condition!=='all')activeFilters.push({id:'condition',label:({new:'New',used:'Used / Like New','open-box':'Open box',refurbished:'Refurbished',unknown:'Unspecified condition'} as const)[condition],clear:()=>setCondition('all')});
  if(maxPrice)activeFilters.push({id:'maxPrice',label:filters.maxPrice===null?'Price limit not applied':`Up to ${money(filters.maxPrice,'USD')}`,clear:()=>setMaxPrice('')});
  if(minDiscount)activeFilters.push({id:'minDiscount',label:`At least ${minDiscount}% off`,clear:()=>setMinDiscount(0)});
  if(sourceZip)activeFilters.push({id:'sourceZip',label:filters.sourceZip?`Source ZIP: ${sourceZip}`:'Source ZIP not applied',clear:()=>setSourceZip('')});
  if(priceContext!=='all')activeFilters.push({id:'priceContext',label:({'online-advertised':'Online offers','warehouse-advertised':'Warehouse offers','source-location':'Source-area prices',unspecified:'Unspecified price context'} as const)[priceContext],clear:()=>setPriceContext('all')});
  if(!includeCoupons)activeFilters.push({id:'includeCoupons',label:'Coupon estimates excluded',clear:()=>setIncludeCoupons(true)});
  const shoppingLabels={productType:'Type',ageRange:'Age',clothingSize:'Size',audience:'For'};
  for(const key of shoppingFilterKeys)for(const id of shoppingFilters[key]||[]){
    const label=shoppingFacetOptions[key].find(option=>option.id===id)?.label||id;
    activeFilters.push({id:key+':'+id,label:shoppingLabels[key]+': '+label,clear:()=>explorer.setFilter(key,shoppingFilters[key]!.filter(value=>value!==id))});
  }
  function chooseCategory(id: Category | "all") { setCategory(id); setSidebarOpen(false); window.scrollTo({top:0}); }
  function reset() { explorer.reset();setSearchNote('');setSidebarOpen(false);window.scrollTo({top:0}); }

  useDealTools(filters=>{if(filters.query!==undefined)setQuery(filters.query);if(filters.category!==undefined)chooseCategory(filters.category);if(filters.maxPrice!==undefined)setMaxPrice(filters.maxPrice===null?"":String(filters.maxPrice));if(filters.minDiscount!==undefined)setMinDiscount(filters.minDiscount);if(filters.sourceZip!==undefined)setSourceZip(filters.sourceZip??'');if(filters.priceContext!==undefined)setPriceContext(filters.priceContext);for(const key of shoppingFilterKeys)if(filters[key]!==undefined)explorer.setFilter(key,filters[key]);},()=>projectDealToolResults(feed.read(),{enabled:urlReady}));
  return <div className="app-shell"><a className="skip-link" href="#main-content">Skip to deals</a>
    {savedOpen&&<SavedFinds saved={saved} now={now} sourceStates={new Map(catalog.sources.map(source=>[source.id,source.state]))} onClose={()=>setSavedOpen(false)} onOpen={id=>{setSavedOpen(false);setSelectedId(id);const url=new URL(location.href);url.searchParams.set("deal",id);history.replaceState(history.state,"",url);}}/>}
    {storesOpen&&<StoreDirectory summary={catalog} now={now} onClose={()=>setStoresOpen(false)} onSelect={id=>{explorer.browseRetailer(id);setSearchNote("");window.scrollTo({top:0});}}/>}
    {areaOpen&&<NearbyStores area={area} summary={catalog} onArea={setArea} onClose={()=>setAreaOpen(false)} onSourceZip={zip=>{explorer.browseSourceZip(zip);setAreaOpen(false);setSearchNote('');window.scrollTo({top:0});}} onStore={id=>{explorer.browseRetailer(id);setSearchNote('');window.scrollTo({top:0});}}/>}
    {accountOpen&&<AccountSetup current={account} onAccount={publishAccount} onActivity={cancelAccountHydration} onClose={()=>setAccountOpen(false)} onAlerts={()=>{setAccountOpen(false);setAlertsOpen(true);}}/>}
    {alertsOpen && account && <AlertSetup account={account} initialCategory={category} onClose={()=>setAlertsOpen(false)}/>}
    {sidebarOpen && <button className="nav-scrim" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
    <aside id="category-navigation" className={`sidebar ${sidebarOpen ? "is-open" : ""}`}>
      <a className="brand" href="/" aria-label="Price Deals home"><span className="brand-symbol"><Zap size={23} fill="currentColor" /></span><span>price<span className="brand-light">deals</span><span className="brand-period">.</span></span></a>
      <a href="#penny-deals" className="nav-item penny-nav-link" onClick={()=>setSidebarOpen(false)}><Coins size={19}/><span>1¢ Penny finds</span><span className="nav-count">NEW</span></a>
      <a href="/coupons" className="nav-item"><Tag size={19}/><span>Coupons & cart planner</span><ArrowUpRight size={15}/></a><button className="nav-item" onClick={()=>{setSidebarOpen(false);setSavedOpen(true);}}><Bookmark size={19}/><span>Saved finds</span><span className="nav-count">{saved.state.items.length}</span></button><div className="sidebar-section-label">DISCOVER</div>
      <label className="category-search"><Search size={15}/><input aria-label="Find a category" value={categoryQuery} onChange={e=>setCategoryQuery(e.target.value)} placeholder="Find a category"/>{categoryQuery&&<button aria-label="Clear category search" onClick={()=>setCategoryQuery("")}><X size={14}/></button>}</label>
      <nav aria-label="Deal categories">{categories.filter(c=>c.id==="all"||c.name.toLowerCase().includes(categoryQuery.toLowerCase().trim())).map(c => { const Icon = categoryIcons[c.id]; const count = catalog.categories.find(item=>item.id===c.id)?.count||0; return <button key={c.id} aria-pressed={category === c.id} className={`nav-item ${category === c.id ? "active" : ""}`} onClick={() => chooseCategory(c.id)}><Icon size={19} /><span>{c.name}</span>{!snapshotExpired && count > 0 && <span className="nav-count">{count}</span>}</button>; })}</nav>
      <div className="sidebar-divider" />
      <div className="sidebar-section-label">STORES <span>{stores.length}</span></div>
      <div className="store-nav">{[...stores].sort((a,b) => (["amazon","bestbuy","newegg","nike","oldnavy","carters","ulta","steam"].indexOf(a[0]) + 1 || 99) - (["amazon","bestbuy","newegg","nike","oldnavy","carters","ulta","steam"].indexOf(b[0]) + 1 || 99)).slice(0, 8).map(([id, name]) => <button key={id} onClick={() => {setRetailer(retailer === id ? "all" : id);setSidebarOpen(false);}} aria-pressed={retailer === id} className={`store-item ${retailer === id ? "selected" : ""}`}><span className={`store-monogram store-${id}`}>{name.slice(0,1)}</span><span>{name}</span>{retailer === id && <Check size={14} />}</button>)}<button className="all-stores-link" onClick={() => {setSidebarOpen(false);setStoresOpen(true);}}>Browse all stores <ArrowUpRight size={15}/></button></div>
      <div className="sidebar-bottom"><span className="mini-bolt"><Zap size={17}/></span><strong>Good deals move fast.</strong><p>The latest finds, all in one place.</p><button onClick={() => setSourcesOpen(true)}><Radio size={14}/> Scanner status <ArrowRight size={14}/></button></div>
      <button className="sidebar-legal" onClick={()=>setStoresOpen(true)} aria-label={`Browse all ${stores.length} stores with offers`}><span>{stores.length} stores & deal feeds</span><ArrowUpRight size={14}/></button>
    </aside>

    <div className="main-shell">
      <header className="topbar">
        <button className="icon-button mobile-menu" aria-label="Open categories" aria-expanded={sidebarOpen} aria-controls="category-navigation" onClick={() => setSidebarOpen(true)}><Menu size={22}/></button>
        <div className="breadcrumb">Discover <span>/</span> <strong>{categoryName}</strong></div>
        <label className="search-box"><Search size={18}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Product, ASIN, SKU or link…" aria-label="Search deals" aria-describedby="product-search-help" maxLength={160} onPaste={event=>{const text=event.clipboardData.getData('text').trim();if(!/^https?:\/\//i.test(text))return;event.preventDefault();const key=productLinkKey(text);if(key){setQuery(key);setSearchNote('Searching saved offers for this product. Check the seller, variant and condition in its details.');}else setSearchNote('This product link is not supported. Try the product name or item ID.');}}/>{query ? <button aria-label="Clear search" onClick={() => setQuery("")}><X size={15}/></button> : <span className="search-hint">Search</span>}</label>
        <button className="live-chip" onClick={() => setSourcesOpen(true)}><span className={activeSources && catalog.scanning ? "status-dot" : "status-dot waiting"}/>{loading ? "Connecting" : activeSources && catalog.scanning ? "Live feed" : "Feed status"}<ChevronDown size={13}/></button>
        <button className="icon-button theme-toggle" aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} onClick={()=>{const next=theme==="dark"?"light":"dark";setTheme(next);document.documentElement.dataset.theme=next;try { localStorage.setItem("pd:theme",next); } catch {}}}>{theme==="dark"?<Sun size={19}/>:<Moon size={19}/>}</button>
        <button className="area-trigger" aria-label={area?`Stores near ${area.label}`:"Set your location"} onClick={()=>setAreaOpen(true)}><MapPin size={17}/><span>{area?.label||"Set area"}</span></button>
        <button className="icon-button" aria-label={account?"Your account":"Create an account or sign in"} onClick={()=>setAccountOpen(true)}><UserRound size={19}/></button>
        <button aria-label="Deal alert preferences" className="alerts-trigger" onClick={openAlerts}><Bell size={16}/><span>Deal alerts</span></button>
      </header>

      <main id="main-content" className="content">
        <div className="page-intro"><div><div className="eyebrow"><span/> THE GOOD FINDS</div><h1>{category === "all" ? "Big deals. Small prices." : categoryName + ". Better prices."}</h1><p>Fresh drops from the stores you love. Find something worth grabbing.</p><div className="intro-links"><a className="planner-entry" href="/coupons"><Tag size={16}/> Coupons & Walmart cart planner <ArrowRight size={15}/></a><button className="planner-entry" onClick={()=>setSavedOpen(true)}><Bookmark size={16}/> Saved finds <span>({saved.state.items.length})</span></button></div></div><div className="intro-stat"><span>{snapshotExpired||!totalCurrent&&loading ? "—" : totalCurrent.toLocaleString()}</span><div>current offers<br/><small>{snapshotExpired?"Refresh for current counts":<>across {stores.length} stores</>}</small></div></div></div>

        <PennySection sourceZip={filters.sourceZip} onChooseArea={()=>setAreaOpen(true)} onBrowseRetailer={id=>{explorer.browseRetailer(id);setSearchNote('');document.querySelector('.deal-feed')?.scrollIntoView({behavior:'smooth',block:'start'});}} onOpenDeal={id=>{setSelectedId(id);const url=new URL(location.href);url.searchParams.set('deal',id);history.replaceState(history.state,'',url);}}/>

        <p id="product-search-help" className="product-search-help">Search saved offers by name, ASIN, SKU or a product link. <span>Links supported: Amazon, Walmart, Best Buy, Home Depot and Lowe’s.</span></p>
        {searchNote&&<p className="search-note" role="status">{searchNote}</p>}
        {error && <div className="notice error" role="alert">{error}<button onClick={() => refresh()}>Try again</button></div>}
        {loading && <div className="loading-panel" role="status"><RefreshCw className="spin" size={23}/><div><strong>Finding the good stuff</strong><p>Checking the latest prices across your stores…</p></div></div>}

        {!loading && showHighlights && highlights.length > 0 && <SpotlightCarousel deals={highlights} onSelect={setSelected} renderImage={d=><ProductImage deal={d}/>} blocked={!!selectedId||sourcesOpen||storesOpen||areaOpen||accountOpen||alertsOpen||sidebarOpen||savedOpen}/>}

        <section className="deal-feed" aria-label="Deal results" aria-busy={pending}>
          {filters.sourceZip&&<div className="source-zip-notice"><div><strong>Listings reporting ZIP {filters.sourceZip}</strong><p>Matches the source’s reported location. Confirm the exact branch, price and stock before visiting.</p></div><button onClick={()=>setSourceZip('')}>Clear ZIP filter <X size={15}/></button></div>}
          <div className="feed-heading"><div className="feed-tabs"><button aria-pressed={sort !== "newest"} className={sort !== "newest" ? "selected" : ""} onClick={() => setSort("best")}><TrendingDown size={18}/>{category === "all" ? "The deal feed" : categoryName}</button><button aria-pressed={sort === "newest"} className={sort === "newest" ? "selected" : ""} onClick={() => setSort("newest")}><Sparkles size={17}/>Just landed</button></div><span className="feed-updated"><RefreshCw size={12}/> {catalog.updatedAt ? `Latest source update ${relative(catalog.updatedAt, now).toLowerCase()}` : "Waiting for prices"}</span></div>
          <div className="feed-toolbar"><div className="filter-pills"><button aria-pressed={!minDiscount && !maxPrice} onClick={() => { setMinDiscount(0); setMaxPrice(""); }} className={!minDiscount && !maxPrice ? "selected" : ""}>All prices</button><button aria-pressed={minDiscount === 50} onClick={() => setMinDiscount(minDiscount === 50 ? 0 : 50)} className={minDiscount === 50 ? "selected" : ""}>50% off or more</button><button aria-pressed={maxPrice === "25"} onClick={() => setMaxPrice(maxPrice === "25" ? "" : "25")} className={maxPrice === "25" ? "selected" : ""}>Under $25</button></div><div className="toolbar-end"><button aria-expanded={filtersOpen} className={`filter-button ${filtersOpen ? "on" : ""}`} onClick={() => setFiltersOpen(!filtersOpen)}><SlidersHorizontal size={16}/> Filters{filterCount>0&&<span className="filter-count">{filterCount}</span>}</button><label className="sort-select"><span className="sr-only">Sort deals</span><select value={sort} onChange={e => setSort(e.target.value)}><option value="best">Recommended</option><option value="newest">Newest first</option><option value="discount">Biggest % off</option><option value="savings">Biggest $ savings</option><option value="price">Lowest price</option><option value="price-desc">Highest price</option><option value="ending-soon">Ending soon</option></select><ChevronDown size={14}/></label></div></div>
          {(filtersOpen||['kids','toys','clothing','shoes'].includes(category)||hasShoppingFilters(shoppingFilters))&&<ShoppingFilterPanel key={category} category={category} filters={shoppingFilters} onChange={(key,values)=>explorer.setFilter(key,values)}/>}
          {activeFilters.length>0&&<div className="active-filter-summary" role="group" aria-label="Active filters"><span>Active filters</span>{activeFilters.map(filter=><button key={filter.id} aria-label={`Remove filter: ${filter.label}`} onClick={filter.clear}><span>{filter.label}</span><X size={14}/></button>)}{activeFilters.length>1&&<button className="clear-active-filters" onClick={reset}>Clear all</button>}</div>}
          {filtersOpen && <div className="expanded-filters"><label>Store<select value={retailer} onChange={e => setRetailer(e.target.value)}><option value="all">All stores</option>{retailer!=='all'&&!stores.some(([id])=>id===retailer)&&<option value={retailer}>{retailerDirectory.find(store=>store.id===retailer)?.name||retailer} — no current offers</option>}{stores.map(([id,name]) => <option value={id} key={id}>{name}</option>)}</select></label><label>Price context<select aria-label="Price context" aria-describedby="price-context-help" value={priceContext} onChange={event=>setPriceContext(event.target.value as NonNullable<FeedQuery['priceContext']>)}><option value="all">All price contexts</option><option value="online-advertised">Online offers</option><option value="warehouse-advertised">Warehouse offers</option><option value="source-location">Source-area prices</option><option value="unspecified">Not specified by source</option></select><small id="price-context-help" className="price-context-help">Use the source’s price labels. Unspecified offers may also be online; local stock is not confirmed.</small></label><label>Condition<select value={condition} onChange={e => setCondition(e.target.value)}><option value="all">All conditions</option><option value="new">New</option><option value="used">Used / Like New</option><option value="open-box">Open box</option><option value="refurbished">Refurbished</option><option value="unknown">Unspecified</option></select></label><label>Maximum price<input type="number" min="0" value={maxPrice} onChange={e => setMaxPrice(e.target.value)} placeholder="No limit" step="0.01" max="999999.99" aria-invalid={maxPrice!==''&&maximumPrice(maxPrice)===null}/>{maxPrice!==''&&maximumPrice(maxPrice)===null&&<small role="status">Enter 0–999,999.99. Price limit is not applied.</small>}</label><label>Minimum discount<input type="number" min="0" max="100" step="0.01" value={minDiscount} onChange={event=>setMinDiscount(Math.round(100*Math.max(0,Math.min(100,Number(event.target.value)||0)))/100)}/></label><label>Source ZIP code<input aria-label="Source ZIP code" value={sourceZip} onChange={e=>setSourceZip(e.target.value)} inputMode="numeric" autoComplete="postal-code" maxLength={5} placeholder="All source locations" aria-describedby="source-zip-help" aria-invalid={sourceZip!==''&&!/^\d{5}$/.test(sourceZip)}/><small id="source-zip-help">Enter five digits to match a listing’s reported ZIP. Stock is not confirmed.</small></label><button onClick={reset}>Reset filters</button><FilterShare key={JSON.stringify(explorer.filters)} filters={explorer.filters}/></div>}
          <label className="coupon-filter"><input type="checkbox" checked={includeCoupons} onChange={e=>setIncludeCoupons(e.target.checked)}/><span>Use eligible coupon prices in filters and sorting</span><Tag size={13}/></label>
          <div className="results-caption"><span role="status" aria-live="polite">{loading?"Searching…":snapshotExpired?"Refresh to see current deals":`${totalMatching} ${totalMatching===1?"deal":"deals"}`}{query && <> matching <strong>“{query}”</strong></>}{retailer !== "all" && <> at <strong>{stores.find(s => s[0] === retailer)?.[1]||retailerDirectory.find(store=>store.id===retailer)?.name||retailer}</strong></>}</span><span><Check size={13}/> Prices from connected sources</span></div>
          <p className="affiliate-note">We may earn a commission when you buy through store links.</p>
          {account?.profile&&favoriteStores.length>0&&recommendationHome&&<div className="personalized-feed"><label><input type="checkbox" checked={preferStores} disabled={!preferenceReady} onChange={event=>changeStorePreference(event.target.checked)}/><span>Favor my stores</span></label><p>{preferStores?"A boost for your saved stores, with room to discover others.":"Showing the standard recommended order."}</p>{preferenceNote&&<p role="status">{preferenceNote}</p>}</div>}
          <div className="deal-grid">{results.map(d => <article className="deal-card" key={d.id} data-deal-id={d.id}><button className={`card-image category-${d.category}`} aria-label={`Details for ${d.title}`} onClick={() => setSelected(d)}><ProductImage deal={d}/>{d.discount !== null && <span className={`discount-badge ${d.discount >= 70 ? "hot" : ""}`}>{d.discount >= 70 && <Flame size={12}/>} {d.discount}% OFF</span>}{d.condition !== "new" && <span className="condition-badge">{d.condition === "unknown" ? "condition unspecified" : d.condition.replace("-", " ")}</span>}</button><div className="card-body"><div className="card-store"><span className={`tiny-store store-${d.retailerId}`}>{d.retailer.slice(0,1)}</span><span>{d.retailer}</span><span className="card-category">{categories.find(c=>c.id===d.category)?.name.split(" &")[0]}</span></div><PublisherAttribution publisher={d.source.startsWith("dealnews-")?"DealNews":undefined}/><button className="card-title" onClick={() => setSelected(d)}><h3>{d.title}</h3></button><OfferQualifiers deal={d}/><div className="card-prices"><strong>{d.price === 0 ? "FREE" : money(d.price, d.currency)}</strong>{d.priceUnit&&<span className="price-unit">{d.priceUnit}</span>}{d.originalPrice !== null && <del>{money(d.originalPrice,d.currency)}</del>}{saving(d)>0 && <span>Save {money(saving(d),d.currency)}</span>}</div>{couponPlans.get(d.id) ? <button className="coupon-price" onClick={()=>setSelected(d)}><Tag size={13}/><span>{money(couponPlans.get(d.id)!.price,d.currency)} with eligible coupon</span><ChevronDown size={13}/></button> : d.coupon && <div className="coupon-line"><Tag size={12}/>{d.coupon}</div>}<div className="price-freshness"><span>{d.source.startsWith("dealnews-")?"Feed checked":"Checked"} {relative(d.lastChecked,now).toLowerCase()}</span>{sourceById.get(d.source)?.state!=="live"&&<span className="cached-price">Saved price · refresh pending</span>}</div><div className="card-bottom"><span title={`First seen: ${new Date(d.firstSeen).toLocaleString()}${d.availableAt ? ` · Source updated: ${new Date(d.availableAt).toLocaleString()}` : ""}`}><Clock3 size={13}/>{relative(d.priceChangedAt || d.firstSeen,now)}<small>{d.priceChangedAt && d.priceChangedAt !== d.firstSeen ? "updated" : "found"}</small></span><a href={`/out/${encodeURIComponent(d.id)}`} target="_blank" rel="sponsored noopener noreferrer" aria-label={d.source.startsWith("dealnews-")?`View ${d.title} on DealNews`:`Get ${d.title} at ${d.retailer}`}>Get deal <ArrowUpRight size={15}/></a></div><p className="card-commission">We may earn a commission.</p></div></article>)}</div>
          {snapshotExpired && !pending && !error && <div className="empty-state" role="status"><RefreshCw size={30}/><h3>Refresh the deal feed</h3><p>These results need a fresh check before they can be shown.</p><button onClick={()=>void refresh()}>Refresh deals<RefreshCw size={16}/></button></div>}
          {!snapshotExpired && !pending && !error && results.length === 0 && <div className="empty-state"><Search size={30}/><h3>{totalCurrent ? "No deals match this search" : "No current offers to show yet"}</h3><p>{totalCurrent ? "Try another category or loosen your filters." : "Source availability and connection details are shown in scanner status."}</p><button onClick={totalCurrent ? reset : () => setSourcesOpen(true)}>{totalCurrent ? "Clear filters" : "View source status"}<ArrowRight size={16}/></button></div>}
          {!snapshotExpired && feed.data?.nextCursor && <button className="load-more" disabled={loadingMore||loading} onClick={()=>void loadMore()}>{loadingMore?"Loading more…":"Show more deals"} <ArrowDown size={16}/><span>{Math.max(0,totalMatching-results.length)} more</span></button>}
        </section>
        <footer className="footer"><div><Zap size={17}/><strong>price<span>deals.</span></strong><span className="footer-motto">A good find feels different.</span></div><p>Prices can change. Offers may have eligibility requirements.<br/>Some links may earn us a commission.<span className="independence-note">Independent deal discovery. Store names identify retailers; they do not imply endorsement.</span></p><div className="source-credit">Gaming data: <a href="https://www.cheapshark.com" target="_blank" rel="noreferrer">CheapShark</a> & <a href="https://www.gamerpower.com" target="_blank" rel="noreferrer">GamerPower</a></div><SiteInfoLinks/></footer>
      </main>
    </div>

    {selectedId&&detail.loading&&<Modal title="Checking offer" className="unavailable-modal" onClose={()=>setSelected(null)}><button className="modal-close icon-button" aria-label="Close deal details" onClick={()=>setSelected(null)} autoFocus><X size={22}/></button><div className="loading-panel" role="status"><RefreshCw className="spin" size={23}/><p>Checking this offer…</p></div></Modal>}
    {selected && <Modal title={selected.title} className={`deal-modal ${imageCandidates(selected).length?'':'deal-modal-text'}`} onClose={() => setSelected(null)}><button className="modal-close icon-button" aria-label="Close deal details" onClick={() => setSelected(null)} autoFocus><X size={22}/></button>{imageCandidates(selected).length>0&&<div className="modal-product-image"><ProductImage deal={selected} eager/></div>}<div className="modal-details"><div className="eyebrow">{selected.retailer} · {selected.condition==="unknown"?"condition unspecified":selected.condition.replace("-", " ")}</div><h2 id="deal-dialog-title">{selected.title}</h2><OfferQualifiers deal={selected}/><div className="modal-price"><strong>{selected.price === 0 ? "FREE" : money(selected.price,selected.currency)}</strong>{selected.priceUnit&&<span className="price-unit">{selected.priceUnit}</span>}{selected.originalPrice && <del>{money(selected.originalPrice,selected.currency)}</del>}{selected.discount !== null && <span>{selected.discount}% off</span>}</div>{selected.originalPrice && <p className="reference-note">Compared with {priceReference==="list"?"the advertised list price":priceReference}.</p>}<SaveFindButton deal={selected} saved={saved}/><DealShare key={`share:${selected.id}`} id={selected.id} title={selected.title}/>{selectedSource?.state!=="live"&&<p className="deal-note">This is a saved price. The source is waiting to refresh; confirm the current offer at the store.</p>}<OfferIdentity key={`identity:${selected.id}`} deal={selected}/><ProductShoppingDetails deal={selected}/><CouponBreakdown deal={selected}/><PublisherOfferBlock offer={selected.publisherOffer}/>{selected.note && <p className="deal-note">{selected.note}</p>}<PriceHistory history={detail.history} priceUnit={selected.priceUnit}/>{detail.error&&<p className="deal-refresh-warning" role="status">The latest check could not load. Showing the last saved offer and history.</p>}<dl className="deal-facts"><div><dt>First discovered</dt><dd>{new Date(selected.firstSeen).toLocaleString()}</dd></div><div><dt>Last checked</dt><dd>{new Date(selected.lastChecked).toLocaleString()}</dd></div>{selected.availableAt && <div><dt>{selected.publisherOffer?"Report published":"Source price updated"}</dt><dd>{new Date(selected.availableAt).toLocaleString()}</dd></div>}{selected.endsAt && <div><dt>{selected.publisherOffer?"Saved report valid until":selected.giveawayEndsText?"Source deadline":"Offer ends"}</dt><dd>{selected.giveawayEndsText?selected.giveawayEndsText+" (source time; timezone unspecified)":selected.promotionEndsOn?`${selected.promotionEndsOn} (advertised date)`:new Date(selected.endsAt).toLocaleString()}</dd></div>}<div><dt>Availability</dt><dd>{selected.availability==="unknown"?"Not confirmed":selected.availability.replaceAll("-", " ")}</dd></div>{selected.priceContext&&selected.priceContext!=="online-advertised"&&<div><dt>Source location</dt><dd>{[selected.sourceLocation?.city,selected.sourceLocation?.state,selected.sourceLocation?.postalCode,selected.sourceLocation?.storeId?`Store ${selected.sourceLocation.storeId}`:null].filter(Boolean).join(" · ")||"Not supplied by this source"}</dd></div>}</dl><a className="primary-cta" href={`/out/${encodeURIComponent(selected.id)}`} target="_blank" rel="sponsored noopener noreferrer">{selected.publisherOffer?"View offer on DealNews":`Get deal at ${selected.retailer}`}<ExternalLink size={17}/></a><p className="affiliate-note">We may earn a commission from this link.</p><p className="outbound-note">{selected.publisherOffer?"DealNews links to the retailer’s offer.":"You’ll complete your purchase on the store’s website."}</p></div></Modal>}
    {selectedId&&!selected&&!detail.loading&&<Modal title={detail.error?"Unable to check offer":"Offer unavailable"} className="unavailable-modal" onClose={()=>setSelected(null)}><button className="modal-close icon-button" aria-label="Close unavailable offer" onClick={()=>setSelected(null)} autoFocus><X size={22}/></button><span className="alert-hero-icon"><Clock3 size={25}/></span><h2>{detail.error?"We could not check this offer.":"This offer is not available in the current feed."}</h2><p>{detail.error?detail.error:"It may have ended, sold out, or no longer have a recent confirmed price. Browse the current offers for another find."}</p><div className="offer-recovery-actions">{detail.error&&<button className="primary-cta" onClick={detail.retry}>Retry check<RefreshCw size={17}/></button>}<button className={detail.error?"secondary-cta":"primary-cta"} onClick={()=>setSelected(null)}>Browse current offers<ArrowRight size={17}/></button></div></Modal>}
    {sourcesOpen && <Modal title="Source status" className="sources-modal" onClose={() => setSourcesOpen(false)}><button className="modal-close icon-button" aria-label="Close scanner status" onClick={() => setSourcesOpen(false)} autoFocus><X size={22}/></button><div className="eyebrow">BEHIND THE FINDS</div><h2 id="sources-title">Source status</h2><p>See which sources are responding and how recently their retained listings were checked.</p><div className="source-list">{catalog.sources.map(s => <div key={s.id}><span className={`source-indicator ${s.state}`}/><div><strong>{s.name}</strong><p>{s.message}</p><small>{s.checkedAt ? `Last attempt: ${new Date(s.checkedAt).toLocaleString()}` : "Not checked yet"}{s.lastSuccess&&<> · Last success: {new Date(s.lastSuccess).toLocaleString()}</>}</small>{s.freshness&&<ListingFreshness value={s.freshness}/>}</div><span className="source-count">{s.state === "live" ? `${s.count} deals` : s.state === "needs-key" ? "Needs setup" : s.count>0?`${s.count} saved offers`:s.state === "pending" ? "Waiting" : "Unavailable"}</span></div>)}</div><p className="status-footnote">Source coverage reflects connected feeds, not each store’s entire catalog.</p></Modal>}
  </div>;
}
function ProductImage({deal,eager=false}: {deal: Deal;eager?:boolean}) {
  const candidates=imageCandidates(deal);
  const Icon=categoryIcons[deal.category]||Package;
  return <ProductPhoto key={deal.id} candidates={candidates} title={deal.title} eager={eager}><span className={`image-fallback category-art art-${deal.category}`} aria-hidden="true"><span className="category-art-orbit"/><Icon size={38}/><span>{categories.find(c=>c.id===deal.category)?.name}</span></span></ProductPhoto>;
}
