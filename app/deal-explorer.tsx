"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight, Check, ChevronDown, Clock3, ExternalLink, Flame, Gamepad2, Headphones, HeartPulse, LayoutGrid, Menu, Package, RefreshCw, Search, Shirt, SlidersHorizontal, Sparkles, Tag, Tent, TrendingDown, X, Zap, Baby, House, Radio, Moon, Sun, Bell, Hammer, ShoppingBasket, CarFront, PawPrint, MapPin, UserRound, Laptop, Smartphone, Camera, Footprints, Gem, Puzzle, Layers3, CookingPot, Cross, Flower2, BriefcaseBusiness, Palette, BookOpen, Music, Luggage, Utensils, Code2, Plane, Factory } from "lucide-react";
import AccountSetup,{type Account} from "./account-setup";
import NearbyStores,{type Area} from "./nearby-stores";
import StoreDirectory from "./store-directory";
import AlertSetup from "./alert-setup";
import Modal from "./modal";
import SpotlightCarousel from "./spotlight-carousel";
import CouponBreakdown from "./coupon-breakdown";
import DealShare from "./deal-share";
import {dealIdFromSearch} from "../lib/deal-links";
import {isCurrentOffer} from "../lib/deal-freshness";
import {useDealTools} from "./use-deal-tools";
import {imageCandidates} from "../lib/images";
import {bestCouponPlan} from "../lib/coupons";
import { categories, money, rank, relative, saving, type Catalog, type Category, type Deal } from "../lib/catalog";

const categoryIcons = { all: LayoutGrid, electronics: Headphones, gaming: Gamepad2, clothing: Shirt, kids: Baby, home: House, beauty: HeartPulse, sports: Tent, tools: Hammer, grocery: ShoppingBasket, automotive: CarFront, pets: PawPrint, computers:Laptop, phones:Smartphone, cameras:Camera, shoes:Footprints, jewelry:Gem, toys:Puzzle, collectibles:Layers3, appliances:CookingPot, health:Cross, garden:Flower2, office:BriefcaseBusiness, arts:Palette, books:BookOpen, music:Music, luggage:Luggage, food:Utensils, software:Code2, travel:Plane, industrial:Factory, other:Package };
const initial: Catalog = { deals: [], sources: [], updatedAt: "", storage: "", scanning: false };
export default function DealExplorer() {
  const etag=useRef("");
  const refreshing=useRef(false);
  const [catalog, setCatalog] = useState<Catalog>(initial);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [categoryQuery,setCategoryQuery]=useState("");
  const [category, setCategory] = useState<Category | "all">("all");
  const [query, setQuery] = useState("");
  const [retailer, setRetailer] = useState("all");
  const [sort, setSort] = useState("best");
  const [condition, setCondition] = useState("all");
  const [maxPrice, setMaxPrice] = useState("");
  const [minDiscount, setMinDiscount] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  function setSelected(deal:Deal|null){
    const id=deal?.id||null;setSelectedId(id);
    const url=new URL(location.href);id?url.searchParams.set("deal",id):url.searchParams.delete("deal");history.replaceState(null,"",url);
  }
  const [limit, setLimit] = useState(24);
  const [now, setNow] = useState(Date.now());
  const currentDeals=useMemo(()=>catalog.deals.filter(d=>isCurrentOffer(d,now)),[catalog.deals,now]);
  const currentCatalog=useMemo(()=>({...catalog,deals:currentDeals,sources:catalog.sources.map(s=>({...s,count:currentDeals.filter(d=>d.source===s.id).length}))}),[catalog,currentDeals]);
  const selected=currentDeals.find(d=>d.id===selectedId)||null;
  const selectedSource=selected?catalog.sources.find(s=>s.id===selected.source):undefined;
  const sourceById=useMemo(()=>new Map(catalog.sources.map(s=>[s.id,s])),[catalog.sources]);
  const [includeCoupons,setIncludeCoupons]=useState(true);
  const [urlReady,setUrlReady]=useState(false);
  const [theme,setTheme] = useState("dark");
  const [storesOpen,setStoresOpen]=useState(false);
  const [alertsOpen,setAlertsOpen] = useState(false);
  const [accountOpen,setAccountOpen]=useState(false),[account,setAccount]=useState<Account|null>(null);
  const [areaOpen,setAreaOpen]=useState(false),[area,setArea]=useState<Area|null>(null);
  const openAlerts=()=>{if(account?.profile)setAlertsOpen(true);else setAccountOpen(true);};
  useEffect(()=>{const controller=new AbortController();fetch("/api/account/session",{signal:controller.signal,cache:"no-store"}).then(r=>r.json() as Promise<{account?:Account|null}>).then(data=>setAccount(data.account||null)).catch(()=>{});return()=>controller.abort();},[]);

  async function refresh(signal?: AbortSignal) {
    if(refreshing.current)return;refreshing.current=true;
    try {
      const response = await fetch("/api/deals", { signal, cache: "no-store", headers:etag.current?{"If-None-Match":etag.current}:{} });
      if(response.status===304){setError("");return;}
      if (!response.ok) throw new Error("The deal feed is temporarily unavailable. Please try again.");
      const result = await response.json() as Catalog;
      etag.current=response.headers.get("etag")||"";setCatalog(result); setError("");
    } catch (e) { if (!(e instanceof Error && e.name === "AbortError")) setError(e instanceof Error ? e.message : "Could not load deals."); }
    finally { refreshing.current=false;setLoading(false); }
  }
  useEffect(() => {
    let savedTheme = "dark"; try { savedTheme = localStorage.getItem("pd:theme") === "light" ? "light" : "dark"; } catch {} setTheme(savedTheme); document.documentElement.dataset.theme=savedTheme;
    const controller = new AbortController();
    refresh(controller.signal);
    const timer = setInterval(() => {if(!document.hidden)refresh(controller.signal);}, 3000);
    const clock = setInterval(() => setNow(Date.now()), 30000);
    const params = new URLSearchParams(location.search);
    const cat = params.get("category"); if (categories.some(c => c.id === cat)) setCategory(cat as Category);
    setQuery(params.get("q") || "");setSelectedId(dealIdFromSearch(location.search));setUrlReady(true);
    const navigate=()=>setSelectedId(dealIdFromSearch(location.search));window.addEventListener("popstate",navigate);
    return () => { controller.abort(); clearInterval(timer); clearInterval(clock); window.removeEventListener("popstate",navigate); };
  }, []);
  useEffect(()=>{if(!urlReady)return;const url=new URL(location.href);query?url.searchParams.set("q",query):url.searchParams.delete("q");category==="all"?url.searchParams.delete("category"):url.searchParams.set("category",category);history.replaceState(null,"",url);},[query,category,urlReady]);
  useEffect(() => { setLimit(24); }, [category, query, retailer, sort, condition, maxPrice, minDiscount]);
  useEffect(() => {
    const onEscape = (e: KeyboardEvent) => { if (e.key === "Escape") { setSelected(null); setSourcesOpen(false); setSidebarOpen(false); } };
    document.addEventListener("keydown", onEscape); return () => document.removeEventListener("keydown", onEscape);
  }, []);
  const stores = useMemo(() => [...new Map(currentDeals.map(d => [d.retailerId, d.retailer])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [currentDeals]);
  const couponPlans=useMemo(()=>new Map(catalog.deals.map(d=>[d.id,bestCouponPlan(d,now)])),[catalog.deals,now]);
  const priced=useMemo(()=>new Map(catalog.deals.map(d=>{const price=includeCoupons?couponPlans.get(d.id)?.price??d.price:d.price;const reference=d.originalPrice??d.price;return [d.id,{...d,price,originalPrice:reference>price?reference:null,discount:reference>price?Math.round((1-price/reference)*100):d.discount}];})),[catalog.deals,couponPlans,includeCoupons]);
  const filterCount=(retailer!=="all"?1:0)+(condition!=="all"?1:0)+(maxPrice?1:0)+(minDiscount?1:0);
  const results = useMemo(() => currentDeals.filter(d =>
    (category === "all" || d.category === category) && (retailer === "all" || d.retailerId === retailer) &&
    (condition === "all" || d.condition === condition) && (!maxPrice || priced.get(d.id)!.price <= Number(maxPrice)) &&
    (!minDiscount || (priced.get(d.id)!.discount ?? 0) >= minDiscount) &&
    `${d.title} ${d.retailer}`.toLowerCase().includes(query.toLowerCase())
  ).sort((a, b) => sort === "newest" ? Date.parse(b.priceChangedAt || b.firstSeen) - Date.parse(a.priceChangedAt || a.firstSeen) : sort === "discount" ? (priced.get(b.id)!.discount ?? -1) - (priced.get(a.id)!.discount ?? -1) : sort === "price" ? priced.get(a.id)!.price - priced.get(b.id)!.price : sort === "savings" ? saving(priced.get(b.id)!) - saving(priced.get(a.id)!) : rank(priced.get(b.id)!) - rank(priced.get(a.id)!)), [currentDeals, category, retailer, condition, maxPrice, minDiscount, query, sort, priced]);
  const highlights = useMemo(() => {
    const candidates=[...results].filter(d=>d.price>0&&d.originalPrice).sort((a,b)=>saving(b)-saving(a));
    const counts=new Map<string,number>(),picks:Deal[]=[];
    for(const deal of candidates){const count=counts.get(deal.category)||0;if(count>=2)continue;picks.push(deal);counts.set(deal.category,count+1);if(picks.length===24)break;}
    if(picks.length<24){const ids=new Set(picks.map(d=>d.id));for(const deal of candidates){if(!ids.has(deal.id))picks.push(deal);if(picks.length===24)break;}}
    return picks.sort((a,b)=>Date.parse(a.priceChangedAt||a.firstSeen)-Date.parse(b.priceChangedAt||b.firstSeen)||a.id.localeCompare(b.id));
  }, [results]);
  const activeSources = catalog.sources.filter(s => s.state === "live").length;
  const showHighlights = category === "all" && !query && retailer === "all" && sort === "best";
  const categoryName = categories.find(c => c.id === category)?.name || "All deals";
  function chooseCategory(id: Category | "all") { setCategory(id); setSidebarOpen(false); window.scrollTo({top:0}); const url = new URL(location.href); id === "all" ? url.searchParams.delete("category") : url.searchParams.set("category", id); history.replaceState(null, "", url); }
  function reset() { chooseCategory("all"); setQuery(""); setRetailer("all"); setMinDiscount(0); setMaxPrice(""); setCondition("all"); setSort("best"); setIncludeCoupons(true); }

  useDealTools(filters=>{if(filters.query!==undefined)setQuery(filters.query);if(filters.category!==undefined)chooseCategory(filters.category);if(filters.maxPrice!==undefined)setMaxPrice(filters.maxPrice===null?"":String(filters.maxPrice));if(filters.minDiscount!==undefined)setMinDiscount(filters.minDiscount);},()=>({filters:{query,category,retailer,maxPrice,minDiscount,sort},count:results.length,deals:results.slice(0,24).map(d=>({id:d.id,title:d.title,retailer:d.retailer,price:d.price,currency:d.currency,lastChecked:d.lastChecked,firstSeen:d.firstSeen}))}));
  return <div className="app-shell"><a className="skip-link" href="#main-content">Skip to deals</a>
    {storesOpen&&<StoreDirectory catalog={currentCatalog} onClose={()=>setStoresOpen(false)} onSelect={id=>{setRetailer(id);chooseCategory("all");setQuery("");}}/>}
    {areaOpen&&<NearbyStores area={area} catalog={currentCatalog} onArea={setArea} onClose={()=>setAreaOpen(false)} onStore={id=>{setRetailer(id);chooseCategory("all");setQuery("");}}/>}
    {accountOpen&&<AccountSetup current={account} onAccount={setAccount} onClose={()=>setAccountOpen(false)} onAlerts={()=>{setAccountOpen(false);setAlertsOpen(true);}}/>}
    {alertsOpen && account && <AlertSetup account={account} initialCategory={category} onClose={()=>setAlertsOpen(false)}/>}
    {sidebarOpen && <button className="nav-scrim" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
    <aside id="category-navigation" className={`sidebar ${sidebarOpen ? "is-open" : ""}`}>
      <a className="brand" href="/" aria-label="Price Deals home"><span className="brand-symbol"><Zap size={23} fill="currentColor" /></span><span>price<span className="brand-light">deals</span><span className="brand-period">.</span></span></a>
      <div className="sidebar-section-label">DISCOVER</div>
      <label className="category-search"><Search size={15}/><input aria-label="Find a category" value={categoryQuery} onChange={e=>setCategoryQuery(e.target.value)} placeholder="Find a category"/>{categoryQuery&&<button aria-label="Clear category search" onClick={()=>setCategoryQuery("")}><X size={14}/></button>}</label>
      <nav aria-label="Deal categories">{categories.filter(c=>c.id==="all"||c.name.toLowerCase().includes(categoryQuery.toLowerCase().trim())).map(c => { const Icon = categoryIcons[c.id]; const count = currentDeals.filter(d => c.id === "all" || d.category === c.id).length; return <button key={c.id} aria-pressed={category === c.id} className={`nav-item ${category === c.id ? "active" : ""}`} onClick={() => chooseCategory(c.id)}><Icon size={19} /><span>{c.name}</span>{count > 0 && <span className="nav-count">{count}</span>}</button>; })}</nav>
      <div className="sidebar-divider" />
      <div className="sidebar-section-label">STORES <span>{stores.length}</span></div>
      <div className="store-nav">{[...stores].sort((a,b) => (["amazon","bestbuy","newegg","nike","oldnavy","carters","ulta","steam"].indexOf(a[0]) + 1 || 99) - (["amazon","bestbuy","newegg","nike","oldnavy","carters","ulta","steam"].indexOf(b[0]) + 1 || 99)).slice(0, 8).map(([id, name]) => <button key={id} onClick={() => {setRetailer(retailer === id ? "all" : id);setSidebarOpen(false);}} aria-pressed={retailer === id} className={`store-item ${retailer === id ? "selected" : ""}`}><span className={`store-monogram store-${id}`}>{name.slice(0,1)}</span><span>{name}</span>{retailer === id && <Check size={14} />}</button>)}<button className="all-stores-link" onClick={() => setSourcesOpen(true)}>Explore all sources <ArrowUpRight size={15}/></button></div>
      <div className="sidebar-bottom"><span className="mini-bolt"><Zap size={17}/></span><strong>Good deals move fast.</strong><p>The latest finds, all in one place.</p><button onClick={() => setSourcesOpen(true)}><Radio size={14}/> Scanner status <ArrowRight size={14}/></button></div>
      <button className="sidebar-legal" onClick={()=>setStoresOpen(true)} aria-label={`Browse all ${stores.length} stores with offers`}><span>{stores.length} stores & deal feeds</span><ArrowUpRight size={14}/></button>
    </aside>

    <div className="main-shell">
      <header className="topbar">
        <button className="icon-button mobile-menu" aria-label="Open categories" aria-expanded={sidebarOpen} aria-controls="category-navigation" onClick={() => setSidebarOpen(true)}><Menu size={22}/></button>
        <div className="breadcrumb">Discover <span>/</span> <strong>{categoryName}</strong></div>
        <label className="search-box"><Search size={18}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search products, brands, stores…" aria-label="Search deals"/>{query ? <button aria-label="Clear search" onClick={() => setQuery("")}><X size={15}/></button> : <span className="search-hint">Search</span>}</label>
        <button className="live-chip" onClick={() => setSourcesOpen(true)}><span className={activeSources && catalog.scanning ? "status-dot" : "status-dot waiting"}/>{loading ? "Connecting" : activeSources && catalog.scanning ? "Live feed" : "Feed status"}<ChevronDown size={13}/></button>
        <button className="icon-button theme-toggle" aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} onClick={()=>{const next=theme==="dark"?"light":"dark";setTheme(next);document.documentElement.dataset.theme=next;try { localStorage.setItem("pd:theme",next); } catch {}}}>{theme==="dark"?<Sun size={19}/>:<Moon size={19}/>}</button>
        <button className="area-trigger" aria-label={area?`Stores near ${area.label}`:"Set your location"} onClick={()=>setAreaOpen(true)}><MapPin size={17}/><span>{area?.label||"Set area"}</span></button>
        <button className="icon-button" aria-label={account?"Your account":"Create an account or sign in"} onClick={()=>setAccountOpen(true)}><UserRound size={19}/></button>
        <button aria-label="Deal alert preferences" className="alerts-trigger" onClick={openAlerts}><Bell size={16}/><span>Deal alerts</span></button>
      </header>

      <main id="main-content" className="content">
        <div className="page-intro"><div><div className="eyebrow"><span/> THE GOOD FINDS</div><h1>{category === "all" ? "Big deals. Small prices." : categoryName + ". Better prices."}</h1><p>Fresh drops from the stores you love. Find something worth grabbing.</p></div><div className="intro-stat"><span>{loading ? "—" : currentDeals.length.toLocaleString()}</span><div>current offers<br/><small>across {stores.length} stores</small></div></div></div>

        {error && <div className="notice error" role="alert">{error}<button onClick={() => refresh()}>Try again</button></div>}
        {loading && <div className="loading-panel" role="status"><RefreshCw className="spin" size={23}/><div><strong>Finding the good stuff</strong><p>Checking the latest prices across your stores…</p></div></div>}

        {!loading && showHighlights && highlights.length > 0 && <SpotlightCarousel deals={highlights} onSelect={setSelected} renderImage={d=><ProductImage deal={d}/>} blocked={!!selectedId||sourcesOpen||storesOpen||areaOpen||accountOpen||alertsOpen||sidebarOpen}/>}

        <section className="deal-feed" aria-label="Deal results" aria-busy={loading}>
          <div className="feed-heading"><div className="feed-tabs"><button aria-pressed={sort !== "newest"} className={sort !== "newest" ? "selected" : ""} onClick={() => setSort("best")}><TrendingDown size={18}/>{category === "all" ? "The deal feed" : categoryName}</button><button aria-pressed={sort === "newest"} className={sort === "newest" ? "selected" : ""} onClick={() => setSort("newest")}><Sparkles size={17}/>Just landed</button></div><span className="feed-updated"><RefreshCw size={12}/> {catalog.updatedAt ? `Latest source update ${relative(catalog.updatedAt, now).toLowerCase()}` : "Waiting for prices"}</span></div>
          <div className="feed-toolbar"><div className="filter-pills"><button aria-pressed={!minDiscount && !maxPrice} onClick={() => { setMinDiscount(0); setMaxPrice(""); }} className={!minDiscount && !maxPrice ? "selected" : ""}>All prices</button><button aria-pressed={minDiscount === 50} onClick={() => setMinDiscount(minDiscount === 50 ? 0 : 50)} className={minDiscount === 50 ? "selected" : ""}>50% off or more</button><button aria-pressed={maxPrice === "25"} onClick={() => setMaxPrice(maxPrice === "25" ? "" : "25")} className={maxPrice === "25" ? "selected" : ""}>Under $25</button></div><div className="toolbar-end"><button aria-expanded={filtersOpen} className={`filter-button ${filtersOpen ? "on" : ""}`} onClick={() => setFiltersOpen(!filtersOpen)}><SlidersHorizontal size={16}/> Filters{filterCount>0&&<span className="filter-count">{filterCount}</span>}</button><label className="sort-select"><span className="sr-only">Sort deals</span><select value={sort} onChange={e => setSort(e.target.value)}><option value="best">Recommended</option><option value="newest">Newest first</option><option value="discount">Biggest % off</option><option value="savings">Biggest $ savings</option><option value="price">Lowest price</option></select><ChevronDown size={14}/></label></div></div>
          {filtersOpen && <div className="expanded-filters"><label>Store<select value={retailer} onChange={e => setRetailer(e.target.value)}><option value="all">All stores</option>{stores.map(([id,name]) => <option value={id} key={id}>{name}</option>)}</select></label><label>Condition<select value={condition} onChange={e => setCondition(e.target.value)}><option value="all">All conditions</option><option value="new">New</option><option value="used">Used / Like New</option><option value="open-box">Open box</option><option value="refurbished">Refurbished</option><option value="unknown">Unspecified</option></select></label><label>Maximum price<input type="number" min="0" value={maxPrice} onChange={e => setMaxPrice(e.target.value)} placeholder="No limit" step="0.01"/></label><button onClick={reset}>Reset filters</button></div>}
          <label className="coupon-filter"><input type="checkbox" checked={includeCoupons} onChange={e=>setIncludeCoupons(e.target.checked)}/><span>Use eligible coupon prices in filters and sorting</span><Tag size={13}/></label>
          <div className="results-caption"><span role="status" aria-live="polite">{results.length} {results.length === 1 ? "deal" : "deals"}{query && <> matching <strong>“{query}”</strong></>}{retailer !== "all" && <> at <strong>{stores.find(s => s[0] === retailer)?.[1]}</strong></>}</span><span><Check size={13}/> Prices from connected sources</span></div>
          <p className="affiliate-note">We may earn a commission when you buy through store links.</p>
          <div className="deal-grid">{results.slice(0, limit).map(d => <article className="deal-card" key={d.id}><button className={`card-image category-${d.category}`} aria-label={`Details for ${d.title}`} onClick={() => setSelected(d)}><ProductImage deal={d}/>{d.discount !== null && <span className={`discount-badge ${d.discount >= 70 ? "hot" : ""}`}>{d.discount >= 70 && <Flame size={12}/>} {d.discount}% OFF</span>}{d.condition !== "new" && <span className="condition-badge">{d.condition === "unknown" ? "condition unspecified" : d.condition.replace("-", " ")}</span>}</button><div className="card-body"><div className="card-store"><span className={`tiny-store store-${d.retailerId}`}>{d.retailer.slice(0,1)}</span><span>{d.retailer}</span><span className="card-category">{categories.find(c=>c.id===d.category)?.name.split(" &")[0]}</span></div><button className="card-title" onClick={() => setSelected(d)}><h3>{d.title}</h3></button><OfferQualifiers deal={d}/><div className="card-prices"><strong>{d.price === 0 ? "FREE" : money(d.price, d.currency)}</strong>{d.originalPrice !== null && <del>{money(d.originalPrice,d.currency)}</del>}{saving(d)>0 && <span>Save {money(saving(d),d.currency)}</span>}</div>{couponPlans.get(d.id) ? <button className="coupon-price" onClick={()=>setSelected(d)}><Tag size={13}/><span>{money(couponPlans.get(d.id)!.price,d.currency)} with eligible coupon</span><ChevronDown size={13}/></button> : d.coupon && <div className="coupon-line"><Tag size={12}/>{d.coupon}</div>}<div className="price-freshness"><span>Checked {relative(d.lastChecked,now).toLowerCase()}</span>{sourceById.get(d.source)?.state!=="live"&&<span className="cached-price">Saved price · refresh pending</span>}</div><div className="card-bottom"><span title={`First seen: ${new Date(d.firstSeen).toLocaleString()}${d.availableAt ? ` · Source updated: ${new Date(d.availableAt).toLocaleString()}` : ""}`}><Clock3 size={13}/>{relative(d.priceChangedAt || d.firstSeen,now)}<small>{d.priceChangedAt && d.priceChangedAt !== d.firstSeen ? "updated" : "found"}</small></span><a href={`/out/${encodeURIComponent(d.id)}`} target="_blank" rel="sponsored noopener noreferrer" aria-label={`Get ${d.title} at ${d.retailer}`}>Get deal <ArrowUpRight size={15}/></a></div></div></article>)}</div>
          {!loading && results.length === 0 && <div className="empty-state"><Search size={30}/><h3>{currentDeals.length ? "No deals match this search" : "No current offers to show yet"}</h3><p>{currentDeals.length ? "Try another category or loosen your filters." : "Source availability and connection details are shown in scanner status."}</p><button onClick={currentDeals.length ? reset : () => setSourcesOpen(true)}>{currentDeals.length ? "Clear filters" : "View source status"}<ArrowRight size={16}/></button></div>}
          {results.length > limit && <button className="load-more" onClick={() => setLimit(limit + 24)}>Show more deals <ArrowDown size={16}/><span>{results.length - limit} more</span></button>}
        </section>
        <footer className="footer"><div><Zap size={17}/><strong>price<span>deals.</span></strong><span className="footer-motto">A good find feels different.</span></div><p>Prices can change. Offers may have eligibility requirements.<br/>Some links may earn us a commission, at no extra cost to you.<span className="independence-note">Independent deal discovery. Store names identify retailers; they do not imply endorsement.</span></p><div className="source-credit">Gaming data: <a href="https://www.cheapshark.com" target="_blank" rel="noreferrer">CheapShark</a> & <a href="https://www.gamerpower.com" target="_blank" rel="noreferrer">GamerPower</a></div></footer>
      </main>
    </div>

    {selected && <Modal title={selected.title} className="deal-modal" onClose={() => setSelected(null)}><button className="modal-close icon-button" aria-label="Close deal details" onClick={() => setSelected(null)} autoFocus><X size={22}/></button><div className="modal-product-image"><ProductImage deal={selected}/></div><div className="modal-details"><div className="eyebrow">{selected.retailer} · {selected.condition==="unknown"?"condition unspecified":selected.condition.replace("-", " ")}</div><h2 id="deal-dialog-title">{selected.title}</h2><OfferQualifiers deal={selected}/><div className="modal-price"><strong>{selected.price === 0 ? "FREE" : money(selected.price,selected.currency)}</strong>{selected.originalPrice && <del>{money(selected.originalPrice,selected.currency)}</del>}{selected.discount !== null && <span>{selected.discount}% off</span>}</div>{selected.originalPrice && <p className="reference-note">Compared with {selected.reference.toLowerCase()}.</p>}<DealShare key={selected.id} id={selected.id} title={selected.title}/>{selectedSource?.state!=="live"&&<p className="deal-note">This is a saved price. The source is waiting to refresh; confirm the current offer at the store.</p>}<CouponBreakdown deal={selected}/>{selected.note && <p className="deal-note">{selected.note}</p>}<dl className="deal-facts"><div><dt>First discovered</dt><dd>{new Date(selected.firstSeen).toLocaleString()}</dd></div><div><dt>Last checked</dt><dd>{new Date(selected.lastChecked).toLocaleString()}</dd></div>{selected.availableAt && <div><dt>Source price updated</dt><dd>{new Date(selected.availableAt).toLocaleString()}</dd></div>}{selected.endsAt && <div><dt>Offer ends</dt><dd>{selected.promotionEndsOn?`${selected.promotionEndsOn} (advertised date)`:new Date(selected.endsAt).toLocaleString()}</dd></div>}<div><dt>Availability</dt><dd>{selected.availability==="unknown"?"Not confirmed":selected.availability.replaceAll("-", " ")}</dd></div>{selected.priceContext&&selected.priceContext!=="online-advertised"&&<div><dt>Source location</dt><dd>{[selected.sourceLocation?.city,selected.sourceLocation?.state,selected.sourceLocation?.postalCode,selected.sourceLocation?.storeId?`Store ${selected.sourceLocation.storeId}`:null].filter(Boolean).join(" · ")||"Not supplied by this source"}</dd></div>}</dl><a className="primary-cta" href={`/out/${encodeURIComponent(selected.id)}`} target="_blank" rel="sponsored noopener noreferrer">Get deal at {selected.retailer}<ExternalLink size={17}/></a><p className="affiliate-note">We may earn a commission from this link, at no extra cost to you.</p><p className="outbound-note">You’ll complete your purchase on the store’s website.</p></div></Modal>}
    {selectedId&&!selected&&!loading&&<Modal title="Offer unavailable" className="unavailable-modal" onClose={()=>setSelected(null)}><button className="modal-close icon-button" aria-label="Close unavailable offer" onClick={()=>setSelected(null)} autoFocus><X size={22}/></button><span className="alert-hero-icon"><Clock3 size={25}/></span><h2>This offer is not available in the current feed.</h2><p>{error?"We could not refresh the feed to confirm this offer. Try again shortly.":"It may have ended, sold out, or no longer have a recent confirmed price. Browse the current offers for another find."}</p><button className="primary-cta" onClick={()=>setSelected(null)}>Browse current offers<ArrowRight size={17}/></button></Modal>}
    {sourcesOpen && <Modal title="Source status" className="sources-modal" onClose={() => setSourcesOpen(false)}><button className="modal-close icon-button" aria-label="Close scanner status" onClick={() => setSourcesOpen(false)} autoFocus><X size={22}/></button><div className="eyebrow">BEHIND THE FINDS</div><h2 id="sources-title">Source status</h2><p>See which stores are responding and when prices were last checked.</p><div className="source-list">{currentCatalog.sources.map(s => <div key={s.id}><span className={`source-indicator ${s.state}`}/><div><strong>{s.name}</strong><p>{s.message}</p><small>{s.checkedAt ? `Last attempt: ${new Date(s.checkedAt).toLocaleString()}` : "Not checked yet"}{s.lastSuccess&&<> · Last success: {new Date(s.lastSuccess).toLocaleString()}</>}</small></div><span className="source-count">{s.state === "live" ? `${s.count} deals` : s.state === "needs-key" ? "Needs setup" : s.count>0?`${s.count} saved offers`:s.state === "pending" ? "Waiting" : "Unavailable"}</span></div>)}</div><p className="status-footnote">Source coverage reflects connected feeds, not each store’s entire catalog.</p></Modal>}
  </div>;
}
function ProductImage({deal}: {deal: Deal}) {
  const candidates=imageCandidates(deal);const [attempt,setAttempt]=useState(0);
  const identity=candidates.join("|");useEffect(()=>setAttempt(0),[deal.id,identity]);
  const Icon=categoryIcons[deal.category]||Package;
  return candidates[attempt]?<img src={candidates[attempt]} alt={deal.title} loading="lazy" decoding="async" onError={()=>setAttempt(n=>n+1)}/>:<span className={`image-fallback category-art art-${deal.category}`} aria-hidden="true"><span className="category-art-orbit"/><Icon size={38}/><span>{categories.find(c=>c.id===deal.category)?.name}</span></span>;
}
function OfferQualifiers({deal}:{deal:Deal}){return (deal.membershipRequired||deal.priceContext)?<div className="offer-qualifiers">{deal.membershipRequired&&<span>Membership price</span>}{deal.priceContext==="warehouse-advertised"?<span>Warehouse offer</span>:deal.priceContext==="source-location"?<span>Source-area price</span>:deal.priceContext==="online-advertised"?<span>Online offer</span>:null}</div>:null;}
