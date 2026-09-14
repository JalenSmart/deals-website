"use client";
import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {ArrowLeft,ArrowRight,ArrowUpRight,Flame,Pause,Play} from "lucide-react";
import {money,relative,saving,type Deal} from "../lib/catalog";
import {giveawayLabel} from '../lib/giveaway-labels';

const SPEED=32;
type View={visible:number[];first:number;canScroll:boolean;left:boolean};

export default function SpotlightCarousel({deals,onSelect,renderImage,blocked=false}:{deals:Deal[];onSelect:(deal:Deal)=>void;renderImage:(deal:Deal)=>ReactNode;blocked?:boolean}){
  const section=useRef<HTMLElement>(null),track=useRef<HTMLDivElement>(null);
  const anchor=useRef<{id:string;fraction:number}|null>(null);
  const geometry=useRef({step:0,width:0,viewport:0,cycle:0,canScroll:false});
  const [automatic,setAutomatic]=useState(true),[hovered,setHovered]=useState(false),[keyboardFocus,setKeyboardFocus]=useState(false);
  const [hidden,setHidden]=useState(false),[reduced,setReduced]=useState(true),[inView,setInView]=useState(false),[interacting,setInteracting]=useState(false);
  const [view,setView]=useState<View>({visible:[],first:0,canScroll:false,left:false});
  const keyboard=useRef(false),pointerDown=useRef(false),interaction=useRef(false),idleTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const gesture=useRef<{x:number;y:number}|null>(null),suppressClick=useRef(false);
  const signature=deals.map(d=>d.id).join("|");

  function measure(){
    const el=track.current;if(!el||!deals.length)return;
    const {step,width,viewport,canScroll}=geometry.current;if(!step)return;
    const left=el.scrollLeft,physical=Math.floor((left+1)/step),first=physical%deals.length;
    anchor.current={id:deals[first].id,fraction:(left-physical*step)/step};
    const visible:number[]=[];
    for(let i=0;i<el.children.length;i++)if(Math.min((i*step)+width,left+viewport)-Math.max(i*step,left)>1)visible.push(i);
    const next={visible,first,canScroll,left:left>2};
    setView(previous=>previous.first===next.first&&previous.canScroll===next.canScroll&&previous.left===next.left&&previous.visible.length===visible.length&&previous.visible.every((value,i)=>value===visible[i])?previous:next);
  }
  function readGeometry(){
    const el=track.current,first=el?.children[0] as HTMLElement|undefined;if(!el||!first)return;
    const width=first.getBoundingClientRect().width,gap=parseFloat(getComputedStyle(el).columnGap)||0,step=width+gap;
    geometry.current={step,width,viewport:el.clientWidth,cycle:step*deals.length,canScroll:step*deals.length-gap>el.clientWidth+1};
  }
  function stopMotion(){const el=track.current;if(el)el.scrollTo({left:el.scrollLeft,behavior:"instant"});}
  function armIdle(){
    if(idleTimer.current)clearTimeout(idleTimer.current);
    idleTimer.current=setTimeout(()=>{if(pointerDown.current)return;interaction.current=false;setInteracting(false);},220);
  }
  function holdInteraction(){interaction.current=true;setInteracting(true);armIdle();}
  function move(direction:number){
    const el=track.current,{step,cycle,canScroll}=geometry.current;if(!el||!canScroll)return;
    holdInteraction();
    if(el.scrollLeft>=cycle)el.scrollTo({left:el.scrollLeft%cycle,behavior:"instant"});
    el.scrollTo({left:Math.max(0,el.scrollLeft+direction*step),behavior:reduced?"instant":"smooth"});
  }
  const playing=automatic&&!reduced&&!hovered&&!keyboardFocus&&!hidden&&!blocked&&!interacting&&inView&&view.canScroll;

  useEffect(()=>{
    const media=matchMedia("(prefers-reduced-motion: reduce)");
    const motion=()=>setReduced(media.matches),visibility=()=>setHidden(document.hidden);
    const key=()=>{keyboard.current=true;},pointer=()=>{keyboard.current=false;setKeyboardFocus(false);};
    motion();visibility();
    media.addEventListener("change",motion);document.addEventListener("visibilitychange",visibility);
    document.addEventListener("keydown",key,true);document.addEventListener("pointerdown",pointer,true);
    return()=>{media.removeEventListener("change",motion);document.removeEventListener("visibilitychange",visibility);document.removeEventListener("keydown",key,true);document.removeEventListener("pointerdown",pointer,true);if(idleTimer.current)clearTimeout(idleTimer.current);};
  },[]);
  useEffect(()=>{const observer=new IntersectionObserver(([entry])=>setInView(entry.isIntersecting),{threshold:.15});if(section.current)observer.observe(section.current);return()=>observer.disconnect();},[]);
  useLayoutEffect(()=>{
    const el=track.current;if(!el)return;const previous=anchor.current;
    readGeometry();
    const index=previous?deals.findIndex(deal=>deal.id===previous.id):-1;
    if(index>=0)el.scrollTo({left:(index+previous!.fraction)*geometry.current.step,behavior:"instant"});
    measure();
  },[signature,view.canScroll]);
  useEffect(()=>{const el=track.current;if(!el)return;const observer=new ResizeObserver(()=>{readGeometry();measure();});observer.observe(el);return()=>observer.disconnect();},[signature]);
  useEffect(()=>{
    const el=track.current;if(!playing||!el)return;
    let frame=0,last:number|null=null,position=el.scrollLeft;
    function advance(now:number){
      const {cycle}=geometry.current;if(!el||!cycle)return;
      if(last!==null)position+=SPEED*Math.min(now-last,50)/1000;
      last=now;
      // The second copy covers the viewport while the first copy loops underneath it.
      if(position>=cycle)position%=cycle;
      el.scrollTo({left:position,behavior:"instant"});
      frame=requestAnimationFrame(advance);
    }
    frame=requestAnimationFrame(advance);
    return()=>cancelAnimationFrame(frame);
  },[playing,signature]);
  useEffect(()=>{
    const release=()=>{if(!pointerDown.current)return;pointerDown.current=false;gesture.current=null;armIdle();};
    window.addEventListener("pointerup",release);window.addEventListener("pointercancel",release);
    return()=>{window.removeEventListener("pointerup",release);window.removeEventListener("pointercancel",release);};
  },[]);
  useEffect(()=>{if(blocked||hidden||reduced||keyboardFocus)stopMotion();},[blocked,hidden,reduced,keyboardFocus]);

  const slides=view.canScroll?[...deals,...deals]:deals;
  return <section ref={section} className="spotlight-section spotlight-carousel" aria-label="Worth a closer look" aria-roledescription="carousel"
    onPointerEnter={event=>{if(event.pointerType!=="touch"){setHovered(true);stopMotion();}}}
    onPointerLeave={event=>{if(event.pointerType!=="touch")setHovered(false);}}
    onFocusCapture={()=>{if(keyboard.current){setKeyboardFocus(true);stopMotion();}}}
    onKeyDownCapture={()=>setKeyboardFocus(true)}
    onBlurCapture={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setKeyboardFocus(false);}}>
    <div className="section-heading carousel-heading"><div><h2><Flame size={20}/> Worth a closer look</h2><p>Big savings, from older finds to newer drops</p></div>
      <div className="carousel-controls">
        <button data-autoplay className="carousel-control" disabled={reduced||!view.canScroll} aria-label={reduced?"Automatic scrolling off for reduced motion":"Automatic scrolling"} aria-pressed={automatic&&!reduced} title={reduced?"Reduced motion: use the arrows":automatic?"Turn automatic scrolling off":"Turn automatic scrolling on"} onClick={()=>{const next=!automatic;setAutomatic(next);if(next)setKeyboardFocus(false);stopMotion();}}>{automatic&&!reduced?<Pause size={16}/>:<Play size={16}/>}</button>
        <button className="carousel-control" aria-label="Previous featured deals" title="Older finds" disabled={!view.canScroll||!view.left} onClick={()=>move(-1)}><ArrowLeft size={18}/></button>
        <button className="carousel-control" aria-label="Next featured deals" title="Newer finds" disabled={!view.canScroll} onClick={()=>move(1)}><ArrowRight size={18}/></button>
      </div>
    </div>
    <div ref={track} id="featured-deal-track" className="spotlight-track" role="group" aria-label="Featured deal cards" tabIndex={-1}
      onScroll={()=>{measure();if(interaction.current&&!pointerDown.current)armIdle();}}
      onWheel={event=>{if(event.deltaX!==0||event.shiftKey)holdInteraction();}}
      onKeyDown={event=>{if(["ArrowLeft","ArrowRight","Home","End"].includes(event.key)){event.preventDefault();event.currentTarget.focus({preventScroll:true});if(event.key==="ArrowLeft"||event.key==="ArrowRight")move(event.key==="ArrowRight"?1:-1);else{holdInteraction();const {cycle,step,width,viewport}=geometry.current;track.current?.scrollTo({left:event.key==="Home"?0:Math.max(0,cycle-(step-width)-viewport),behavior:reduced?"instant":"smooth"});}}}}
      onPointerDown={event=>{gesture.current={x:event.clientX,y:event.clientY};suppressClick.current=false;pointerDown.current=true;holdInteraction();stopMotion();}}
      onPointerMove={event=>{const start=gesture.current;if(start&&(Math.abs(event.clientX-start.x)>10||Math.abs(event.clientY-start.y)>10))suppressClick.current=true;}}
      onPointerCancel={()=>{suppressClick.current=true;}}
      onClickCapture={event=>{if(suppressClick.current){event.preventDefault();event.stopPropagation();suppressClick.current=false;}}}>
      {slides.map((d,index)=>{const i=index%deals.length;return <article key={`${index<deals.length?"original":"loop"}:${d.id}`} className="spotlight-slide" data-deal-id={d.id} data-copy={index<deals.length?"original":"loop"} role="group" aria-roledescription="slide" aria-label={`${i+1} of ${deals.length}`} inert={!view.visible.includes(index)}>
        <button className={`spotlight spotlight-${i%3}`} aria-label={`View featured deal: ${d.title}`} onClick={()=>onSelect(d)}>
          <div className="spotlight-copy"><span className="spotlight-label">{d.retailer}<ArrowUpRight size={13}/></span><h3>{d.title}</h3>{d.source.startsWith("dealnews-")&&<span className="spotlight-found">Reported by DealNews</span>}{giveawayLabel(d)&&<span className="spotlight-found">{giveawayLabel(d)}</span>}<div className="spotlight-price"><strong>{d.price===0?"FREE":money(d.price,d.currency)}</strong>{d.priceUnit&&<span className="price-unit">{d.priceUnit}</span>}{d.originalPrice!==null&&<del>{money(d.originalPrice,d.currency)}</del>}</div>{saving(d)>0&&<span className="spotlight-saving">Save {money(saving(d),d.currency)} <ArrowRight size={14}/></span>}<span className="spotlight-found">Found {relative(d.priceChangedAt||d.firstSeen).toLowerCase()}</span></div><div className="spotlight-image">{renderImage(d)}</div>{d.discount!==null&&<span className="spotlight-discount">−{d.discount}%</span>}
        </button>
      </article>;})}
    </div>
    <div className="carousel-footer"><span>{deals.length?view.first+1:0} <span>of {deals.length} picks</span></span><span>{reduced||!automatic?"Automatic scrolling off":hovered?"Move away to keep exploring":keyboardFocus?"Paused while you browse":"Hover to pause"} <span className={playing?"carousel-indicator is-playing":"carousel-indicator"}/></span></div>
  </section>;
}
