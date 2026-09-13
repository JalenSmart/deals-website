"use client";
import {useState} from 'react';
import {Link2} from 'lucide-react';
import {filterShareUrl,type ExplorerFilters} from '../lib/explorer-filters';

export default function FilterShare({filters}:{filters:ExplorerFilters}){
  const [message,setMessage]=useState(''),[manual,setManual]=useState('');
  async function copy(){
    const url=filterShareUrl(location.origin,filters);
    try{await navigator.clipboard.writeText(url);setMessage('Filter link copied. It opens these search choices.');setManual('');}
    catch{setMessage('Select and copy your filter link.');setManual(url);}
  }
  return <div className="filter-share"><button type="button" onClick={copy}><Link2 size={16}/>Copy filters link</button><span role="status">{message}</span>{manual&&<input aria-label="Filters link" readOnly value={manual} onFocus={event=>event.target.select()}/>}</div>;
}
