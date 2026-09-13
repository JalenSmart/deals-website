"use client";

import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {FeedQuery} from '../lib/feed-query';
import {FeedCoordinator,feedQueryKey,readFeedState} from '../lib/feed-coordinator';

export function usePagedFeed(query:FeedQuery,enabled=true,{pageSize=24,pollMs=3000,debounceMs=200}:{pageSize?:number;pollMs?:number;debounceMs?:number}={}) {
  // pageSize is fixed for a mounted hook, matching the server cursor contract.
  const [coordinator]=useState(()=>new FeedCoordinator({pageSize}));
  const key=feedQueryKey(query,coordinator.pageSize);
  const requested=useRef(query);requested.current=query;
  const active=useRef(enabled);active.current=enabled;
  const previousText=useRef(query.query);
  const state=useSyncExternalStore(coordinator.subscribe,coordinator.getState,coordinator.getState);
  const actions=useRef({
    refresh:()=>!active.current?Promise.resolve():coordinator.getState().queryKey===feedQueryKey(requested.current,coordinator.pageSize)?coordinator.refresh():coordinator.setQuery(requested.current),
    loadMore:()=>active.current&&coordinator.getState().queryKey===feedQueryKey(requested.current,coordinator.pageSize)?coordinator.loadMore():Promise.resolve(),
    read:()=>active.current?readFeedState(coordinator.getState(),requested.current,coordinator.pageSize):{...readFeedState(coordinator.getState(),requested.current,coordinator.pageSize),pending:false,loading:false},
  });

  useEffect(()=>{
    if(!enabled){coordinator.cancel();return;}
    const changedText=previousText.current!==requested.current.query;previousText.current=requested.current.query;
    coordinator.cancel();
    if(changedText){const timer=setTimeout(()=>{void coordinator.setQuery(requested.current);},debounceMs);return()=>clearTimeout(timer);}
    void coordinator.setQuery(requested.current);
  },[coordinator,key,enabled,debounceMs]);
  useEffect(()=>{
    const check=()=>{if(active.current&&!document.hidden&&coordinator.getState().queryKey===feedQueryKey(requested.current,coordinator.pageSize))void coordinator.refresh();};
    const timer=setInterval(check,pollMs);
    document.addEventListener('visibilitychange',check);
    return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',check);coordinator.cancel();};
  },[coordinator,pollMs]);

  const view=readFeedState(state,query,coordinator.pageSize);
  return {...view,...(!enabled?{pending:false,loading:false}:{}),...actions.current};
}
