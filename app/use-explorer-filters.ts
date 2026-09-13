"use client";
import {useEffect,useState} from 'react';
import {defaultExplorerFilters,readExplorerFilters,writeExplorerFilters,type ExplorerFilters} from '../lib/explorer-filters';

export function useExplorerFilters(){
  const [filters,setFilters]=useState<ExplorerFilters>(defaultExplorerFilters);
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    const restore=()=>setFilters(readExplorerFilters(location.search));
    restore();setReady(true);window.addEventListener('popstate',restore);
    return()=>window.removeEventListener('popstate',restore);
  },[]);
  useEffect(()=>{
    if(!ready)return;
    const url=writeExplorerFilters(new URL(location.href),filters);
    if(url.href!==location.href)history.replaceState(history.state,'',url);
  },[filters,ready]);
  function setFilter<K extends keyof ExplorerFilters>(key:K,value:ExplorerFilters[K]){setFilters(current=>{
    if(key==='category'&&value!==current.category){const {productType,ageRange,clothingSize,audience,...rest}=current;return {...rest,[key]:value};}
    return {...current,[key]:value};
  });}
  return {filters,ready,setFilter,browseRetailer:(retailer:string)=>{if(/^[a-z][a-z0-9-]{0,63}$/.test(retailer))setFilters({...defaultExplorerFilters,retailer});},reset:()=>setFilters({...defaultExplorerFilters}),browseSourceZip:(sourceZip:string)=>{if(/^\d{5}$/.test(sourceZip))setFilters({...defaultExplorerFilters,sourceZip});}};
}
