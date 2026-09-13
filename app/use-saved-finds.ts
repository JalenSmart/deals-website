"use client";

import {useEffect,useRef,useState} from 'react';
import {createSavedFind,createSavedFindsStorage,emptySavedFinds,reduceSavedFinds,SAVED_FINDS,type SavedAction,type SavedState} from '../lib/saved-finds';

export function useSavedFinds(){
  const [state,setState]=useState<SavedState>(emptySavedFinds),stateRef=useRef(state);stateRef.current=state;
  const store=useRef<ReturnType<typeof createSavedFindsStorage>|null>(null),busyRef=useRef(false),raw=useRef<string|null>(null),resetToken=useRef<{raw:string|null}|null>(null);
  const [mode,setMode]=useState<'loading'|'device'|'tab'|'invalid'>('loading'),modeRef=useRef(mode);modeRef.current=mode;
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[resetGeneration,setResetGeneration]=useState(0);
  function load(){
    const result=store.current?.read();if(!result)return;
    resetToken.current=null;setResetGeneration(value=>value+1);
    raw.current=result.raw;
    if(result.state){stateRef.current=result.state;setState(result.state);setError('');setMode(navigator.locks?'device':'tab');}
    else{setMode(result.status==='invalid'?'invalid':'tab');setError(result.error?.message||'Saved finds could not be read.');}
  }
  useEffect(()=>{
    store.current=createSavedFindsStorage(()=>window.localStorage,{locks:navigator.locks});load();
    const changed=(event:StorageEvent)=>{if((event.key===SAVED_FINDS.storageKey||event.key===null)&&modeRef.current!=='tab')load();};
    window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);
  },[]);
  async function mutate(action:SavedAction){
    if(busyRef.current)return false;
    if(modeRef.current==='loading'||modeRef.current==='invalid'){setError('Choose how to keep this list before making changes.');return false;}
    busyRef.current=true;setBusy(true);setError('');
    try{
      const result=modeRef.current==='tab'?reduceSavedFinds(stateRef.current,action):await store.current!.mutate(action,stateRef.current.revision);
      if(!result.ok){if(result.error.code==='storage_conflict')load();setError(result.error.message);return false;}
      if(stateRef.current.revision<=result.value.revision){stateRef.current=result.value;setState(result.value);}
      setNotice(modeRef.current==='tab'?'Updated in this tab only.':'Saved on this browser.');return true;
    }finally{busyRef.current=false;setBusy(false);}
  }
  async function save(deal:unknown){const result=createSavedFind(deal);if(!result.ok){setError(result.error.message);return false;}return mutate({type:'save',item:result.value});}
  function useTab(){resetToken.current=null;setMode('tab');modeRef.current='tab';setError('');setNotice('Changes stay in this tab. Existing browser data is preserved.');}
  function prepareReset(){if(modeRef.current!=='invalid'||busyRef.current)return false;resetToken.current={raw:raw.current};return true;}
  async function reset(){
    const token=resetToken.current;resetToken.current=null;
    if(busyRef.current||!store.current||modeRef.current!=='invalid'||!token){setError('Saved data changed. Reload before resetting it.');return false;}busyRef.current=true;setBusy(true);
    try{const result=await store.current.reset(token.raw);if(!result.ok){setError(result.error.message);return false;}
      if(stateRef.current.revision>result.value.revision){setNotice('A newer saved list is already loaded.');return true;}
      stateRef.current=result.value;setState(result.value);setMode('device');modeRef.current='device';setError('');setNotice('Saved finds reset on this browser.');return true;}
    finally{busyRef.current=false;setBusy(false);}
  }
  return {state,mode,busy,error,notice,save,mutate,useTab,prepareReset,resetGeneration,reset,reload:load};
}
export type SavedFindsController=ReturnType<typeof useSavedFinds>;
