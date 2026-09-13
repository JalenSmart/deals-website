"use client";
import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {ArrowLeft,ArrowRight,ArrowUpRight,Flame,Pause,Play} from "lucide-react";
import {money,relative,saving,type Deal} from "../lib/catalog";

export default function SpotlightCarousel({deals,onSelect,renderImage,blocked=false}:{deals:Deal[];onSelect:(deal:Deal)=>void;renderImage:(deal:Deal)=>ReactNode;blocked?:boolean}){
  const section=useRef<HTMLElement>(null),track=useRef<HTMLDivElement>(null),anchor=useRef<string|null>(null);
  const [paused,setPaused]=useState(false),[hovered,setHovered]=useState(false),[focused,setFocused]=useState(false),[focusPlay,setFocusPlay]=useState(false);
  const [hidden,setHidden]=useState(false),[reduced,setReduced]=useState(true),[inView,setInView]=useState(false),[dragging,setDragging]=useState(false);
  const [view,setView]=useState({visible:new Set<string>(),first:0,last:0,left:false,right:false});
  const gesture=useRef<{x:number;y:number;dragged:boolean}|null>(null),suppressClick=useRef(false),tick=useRef<()=>void>(()=>{}),toggleIntent=useRef<boolean|null>(null);
  const signature=deals.map(d=>d.id).join("|");
  function measure(){
    const el=track.current;if(!el)return;const rect=el.getBoundingClientRect(),items=[...el.children] as HTMLElement[];
    const visible=items.filter(item=>{const r=item.getBoundingClientRect();return Math.min(r.right,rect.right)-Math.max(r.left,rect.left)>r.width*.5;});
    const first=visible[0],last=visible.at(-1);anchor.current=first?.dataset.dealId||null;
    setView({visible:new Set(visible.map(item=>item.dataset.dealId!)),first:first?items.indexOf(first):0,last:last?items.indexOf(last):0,left:el.scrollLeft>2,right:el.scrollLeft<el.scrollWidth-el.clientWidth-2});
  }
  function move(direction:number,automatic=false){
    const el=track.current;if(!el)return;if(!automatic){setPaused(true);setFocusPlay(false);}
    const step=(el.children[1] as HTMLElement)?.offsetLeft-(el.children[0] as HTMLElement)?.offsetLeft||el.clientWidth;
    const max=el.scrollWidth-el.clientWidth,atEnd=el.scrollLeft>=max-2;
    const left=automatic&&atEnd?0:Math.max(0,Math.min(max,el.scrollLeft+direction*step));
    el.scrollTo({left,behavior:reduced||automatic&&atEnd?"instant":"smooth"});
  }
  function stopMotion(){const el=track.current;if(el)el.scrollTo({left:el.scrollLeft,behavior:"instant"});}
  tick.current=()=>move(1,true);
  const canScroll=view.left||view.right;
  const playing=!paused&&!reduced&&!hovered&&(!focused||focusPlay)&&!hidden&&!blocked&&!dragging&&inView&&canScroll;
  useEffect(()=>{const media=matchMedia("(prefers-reduced-motion: reduce)");const motion=()=>setReduced(media.matches),visibility=()=>setHidden(document.hidden);motion();visibility();media.addEventListener("change",motion);document.addEventListener("visibilitychange",visibility);return()=>{media.removeEventListener("change",motion);document.removeEventListener("visibilitychange",visibility);};},[]);
  useEffect(()=>{const observer=new IntersectionObserver(([entry])=>setInView(entry.isIntersecting),{threshold:.15});if(section.current)observer.observe(section.current);return()=>observer.disconnect();},[]);
  useLayoutEffect(()=>{const el=track.current;if(!el)return;const previous=anchor.current;const item=previous?[...el.children].find(child=>(child as HTMLElement).dataset.dealId===previous) as HTMLElement:undefined;if(item)el.scrollTo({left:item.offsetLeft,behavior:"instant"});measure();},[signature]);
  useEffect(()=>{const el=track.current;if(!el)return;const observer=new ResizeObserver(measure);observer.observe(el);return()=>observer.disconnect();},[]);
  useEffect(()=>{if(!playing)return;const timer=setInterval(()=>tick.current(),5000);return()=>clearInterval(timer);},[playing]);
  useEffect(()=>{if(!dragging)return;const release=()=>{setDragging(false);gesture.current=null;};window.addEventListener("pointerup",release);window.addEventListener("pointercancel",release);return()=>{window.removeEventListener("pointerup",release);window.removeEventListener("pointercancel",release);};},[dragging]);
  useEffect(()=>{if(blocked||hidden||reduced)stopMotion();},[blocked,hidden,reduced]);
  return <section ref={section} className="spotlight-section spotlight-carousel" aria-label="Worth a closer look" aria-roledescription="carousel"
    onMouseEnter={()=>{setHovered(true);stopMotion();}} onMouseLeave={()=>setHovered(false)}
    onFocusCapture={()=>{setFocused(true);setPaused(true);setFocusPlay(false);stopMotion();}}
    onBlurCapture={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null)){setFocused(false);setFocusPlay(false);}}}>
    <div className="section-heading carousel-heading"><div><h2><Flame size={20}/> Worth a closer look</h2><p>Big savings, from older finds to newer drops</p></div>
      <div className="carousel-controls">
        <button data-autoplay className="carousel-control" disabled={reduced||!canScroll} aria-label={reduced?"Autoplay off for reduced motion":paused?"Start automatic scrolling":"Pause automatic scrolling"} title={reduced?"Reduced motion: use the arrows":paused?"Play":"Pause"} onPointerDown={()=>{toggleIntent.current=!paused;}} onPointerCancel={()=>{toggleIntent.current=null;}} onBlur={()=>{toggleIntent.current=null;}} onClick={()=>{const next=toggleIntent.current??!paused;toggleIntent.current=null;setPaused(next);setFocusPlay(!next);if(next)stopMotion();}}>{paused||reduced?<Play size={16}/>:<Pause size={16}/>}</button>
        <button className="carousel-control" aria-label="Previous featured deals" title="Older finds" disabled={!view.left} onClick={()=>move(-1)}><ArrowLeft size={18}/></button>
        <button className="carousel-control" aria-label="Next featured deals" title="Newer finds" disabled={!view.right} onClick={()=>move(1)}><ArrowRight size={18}/></button>
      </div>
    </div>
    <div ref={track} id="featured-deal-track" className="spotlight-track" role="group" aria-label="Featured deal cards" tabIndex={-1} onScroll={measure}
      onKeyDown={event=>{if(["ArrowLeft","ArrowRight","Home","End"].includes(event.key)){event.preventDefault();event.currentTarget.focus({preventScroll:true});if(event.key==="ArrowLeft"||event.key==="ArrowRight")move(event.key==="ArrowRight"?1:-1);else{setPaused(true);track.current?.scrollTo({left:event.key==="Home"?0:track.current.scrollWidth,behavior:reduced?"instant":"smooth"});}}}}
      onPointerDown={event=>{gesture.current={x:event.clientX,y:event.clientY,dragged:false};suppressClick.current=false;setDragging(true);}}
      onPointerMove={event=>{const start=gesture.current;if(start&&(Math.abs(event.clientX-start.x)>10||Math.abs(event.clientY-start.y)>10)){start.dragged=true;suppressClick.current=true;}}}
      onPointerUp={()=>{setDragging(false);gesture.current=null;}}
      onPointerCancel={()=>{setDragging(false);gesture.current=null;suppressClick.current=true;}}
      onClickCapture={event=>{if(suppressClick.current){event.preventDefault();event.stopPropagation();suppressClick.current=false;}}}>
      {deals.map((d,i)=><article key={d.id} className="spotlight-slide" data-deal-id={d.id} role="group" aria-roledescription="slide" aria-label={`${i+1} of ${deals.length}`} inert={!view.visible.has(d.id)}>
        <button className={`spotlight spotlight-${i%3}`} aria-label={`View featured deal: ${d.title}`} onClick={()=>onSelect(d)}>
          <div className="spotlight-copy"><span className="spotlight-label">{d.retailer}<ArrowUpRight size={13}/></span><h3>{d.title}</h3><div className="spotlight-price"><strong>{money(d.price,d.currency)}</strong>{d.originalPrice!==null&&<del>{money(d.originalPrice,d.currency)}</del>}</div><span className="spotlight-saving">Save {money(saving(d),d.currency)} <ArrowRight size={14}/></span><span className="spotlight-found">Found {relative(d.priceChangedAt||d.firstSeen).toLowerCase()}</span></div><div className="spotlight-image">{renderImage(d)}</div>{d.discount!==null&&<span className="spotlight-discount">−{d.discount}%</span>}
        </button>
      </article>)}
    </div>
    <div className="carousel-footer"><span>{deals.length?view.first+1:0}{view.last!==view.first&&<>–{view.last+1}</>} <span>of {deals.length} picks</span></span><span>{reduced?"Manual browsing":paused?"Paused · press play to resume":hovered||focused&&!focusPlay?"Paused while you browse":"Auto-scroll every 5 seconds"} <span className={playing?"carousel-indicator is-playing":"carousel-indicator"}/></span></div>
  </section>;
}
