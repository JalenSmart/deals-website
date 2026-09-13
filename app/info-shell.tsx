import type {ReactNode} from 'react';
import {ArrowLeft,ArrowUpRight,Zap} from 'lucide-react';
import SiteInfoLinks from './site-info-links';
import './info.css';

export default function InfoShell({title,intro,label,sections,children}:{title:string;intro:string;label:string;sections:{id:string;title:string}[];children:ReactNode}){
  return <div className="info-shell"><a className="skip-link" href="#info-content">Skip to information</a>
    <header className="info-header"><a className="info-brand" href="/" aria-label="Price Deals home"><Zap size={22}/><span>pricedeals.</span></a><a className="info-back" href="/"><ArrowLeft size={16}/> Back to deals</a></header>
    <main id="info-content"><div className="info-hero"><span className="eyebrow">{label}</span><h1>{title}</h1><p>{intro}</p><span className="info-updated">Updated September 13, 2026</span></div>
      <div className="info-layout"><nav className="info-toc" aria-label="On this page"><strong>On this page</strong>{sections.map(section=><a key={section.id} href={`#${section.id}`}>{section.title}<ArrowUpRight size={13}/></a>)}</nav><div className="info-content">{children}</div></div>
    </main><footer className="info-footer"><strong>A little clarity. A better find.</strong><SiteInfoLinks/><a className="info-back" href="/coupons">Open the cart planner <ArrowUpRight size={15}/></a></footer>
  </div>;
}
