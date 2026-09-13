'use client';

import {createElement,useMemo,type ReactNode} from 'react';
import {publisherMarkup,publisherUrl,type PublisherNode,type PublisherOffer} from '../lib/publisher-markup';

function renderNodes(nodes:PublisherNode[],prefix='source'):ReactNode[]{
 return nodes.map((node,index)=>{
  const key=`${prefix}-${index}`;
  if(node.type==='text')return node.text;
  const props:Record<string,unknown>={...node.attributes,key};
  if(node.tag==='a')Object.assign(props,{target:'_blank',rel:'sponsored noopener noreferrer'});
  if(node.tag==='img')Object.assign(props,{alt:node.attributes.alt||'',loading:'lazy',decoding:'async',referrerPolicy:'no-referrer'});
  return createElement(node.tag,props,...renderNodes(node.children,key));
 });
}
function SourceTime({label,value}:{label:string;value:string|null}){
 const valid=!!value&&Number.isFinite(Date.parse(value));
 return <div><dt>{label}</dt><dd>{valid?<time dateTime={value!}>{new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(new Date(value!))} UTC</time>:'Not supplied'}</dd></div>;
}
export function PublisherAttribution({publisher}:{publisher?:string}){
 return publisher==='DealNews'?<span className="publisher-attribution">Reported by DealNews</span>:null;
}
export default function PublisherOfferBlock({offer}:{offer?:PublisherOffer}){
 const nodes=useMemo(()=>publisherMarkup(offer?.descriptionHtml),[offer?.descriptionHtml]);
 if(!offer||offer.publisher!=='DealNews')return null;
 const url=publisherUrl(offer.url);
 return <section className="publisher-offer" aria-label="Original DealNews report">
  <div className="publisher-offer-heading"><span className="publisher-attribution">Reported by DealNews</span>{url&&<a href={url} target="_blank" rel="sponsored noopener noreferrer">Read original report <span aria-hidden="true">↗</span></a>}</div>
  <h3>{offer.title}</h3>
  <p className="publisher-offer-context">Publisher report. Price, stock and coupon eligibility have not been independently confirmed with the retailer.</p>
  {nodes?<div className="publisher-offer-content">{renderNodes(nodes)}</div>:<p className="publisher-offer-fallback">This report’s full description could not be displayed. {url?<a href={url} target="_blank" rel="sponsored noopener noreferrer">Read the complete description on DealNews.</a>:'The source link is unavailable.'}</p>}
  <dl className="publisher-offer-times"><SourceTime label="Published by DealNews" value={offer.publishedAt}/><SourceTime label="Feed checked" value={offer.observedAt}/><SourceTime label="Reported expiry" value={offer.expiresAt}/></dl>
 </section>;
}
