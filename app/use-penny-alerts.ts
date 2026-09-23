"use client";

import {useCallback,useEffect,useRef,useState} from 'react';

export type PennyAlertCandidate={key:string;title:string;retailer:string;observedAt:string;discoveredAt:string;expiresAt:number;evidence:'advertised'|'local-report';onOpen?:()=>void};
export type PennyAlertPermission=NotificationPermission|'unsupported'|'loading';
type SeenState={version:1;entries:[string,number][]};
const SEEN_KEY='pd-penny-seen-v1',ENABLED_KEY='pd-penny-alerts-v1';
const SEEN_TTL=7*24*60*60*1000,ALERT_WINDOW=10*60*1000,MAX_SEEN=2000;

export function readPennySeen(raw:string|null,now:number):Map<string,number>{
  try{
    const value=JSON.parse(raw||'null') as SeenState;
    if(value?.version!==1||!Array.isArray(value.entries))return new Map();
    return new Map(value.entries.filter((row):row is [string,number]=>Array.isArray(row)&&row.length===2&&typeof row[0]==='string'&&row[0].length>0&&row[0].length<=1000&&Number.isSafeInteger(row[1])&&row[1]<=now&&row[1]>now-SEEN_TTL).slice(-MAX_SEEN));
  }catch{return new Map();}
}

export function newPennyAlerts(rows:readonly PennyAlertCandidate[],seen:ReadonlyMap<string,number>,now:number):PennyAlertCandidate[]{
  const found=new Set<string>();
  return rows.filter(row=>{
    const observed=Date.parse(row.observedAt),discovered=Date.parse(row.discoveredAt);
    if(found.has(row.key)||seen.has(row.key)||!Number.isFinite(observed)||observed>now||observed<now-ALERT_WINDOW||!Number.isFinite(discovered)||discovered>now||discovered<now-ALERT_WINDOW||row.expiresAt<=now)return false;
    found.add(row.key);return true;
  });
}

export function pennySeenJSON(seen:ReadonlyMap<string,number>,now:number):string{
  return JSON.stringify({version:1,entries:[...seen].filter(([,at])=>at<=now&&at>now-SEEN_TTL).sort((a,b)=>a[1]-b[1]).slice(-MAX_SEEN)} satisfies SeenState);
}

export function usePennyAlerts(rows:readonly PennyAlertCandidate[],ready:boolean,scopeKey:string){
  const [permission,setPermission]=useState<PennyAlertPermission>('loading');
  const [enabled,setEnabled]=useState(false),[requesting,setRequesting]=useState(false),[message,setMessage]=useState('');
  const seen=useRef(new Map<string,number>()),current=useRef(rows),scope=useRef(''),initialized=useRef(false),mounted=useRef(false);
  useEffect(()=>{current.current=rows;},[rows]);
  const storageAvailable=useRef(true),activeNotifications=useRef(new Set<Notification>());

  const persist=useCallback(()=>{
    try{localStorage.setItem(SEEN_KEY,pennySeenJSON(seen.current,Date.now()));}
    catch{storageAvailable.current=false;queueMicrotask(()=>{if(mounted.current)setMessage('Alerts work in this tab. Browser storage is unavailable, so alert history cannot be saved.');});}
  },[]);
  const baseline=useCallback(()=>{for(const row of current.current)seen.current.set(row.key,Date.now());persist();},[persist]);

  useEffect(()=>{
    mounted.current=true;
    const supported=window.isSecureContext&&'Notification' in window;
    let active=true;
    const notifications=activeNotifications.current;
    queueMicrotask(()=>{
      if(!active)return;
      setPermission(supported?Notification.permission:'unsupported');
      try{seen.current=readPennySeen(localStorage.getItem(SEEN_KEY),Date.now());setEnabled(supported&&Notification.permission==='granted'&&localStorage.getItem(ENABLED_KEY)==='on');}
      catch{storageAvailable.current=false;}
    });
    const sync=(event:StorageEvent)=>{
      if(event.key===SEEN_KEY||event.key===null){const stored=readPennySeen(event.newValue,Date.now());for(const [key,at] of stored)seen.current.set(key,at);}
      if(event.key===ENABLED_KEY||event.key===null)setEnabled(supported&&Notification.permission==='granted'&&event.newValue==='on');
    };
    const visible=()=>{if(supported){setPermission(Notification.permission);if(Notification.permission!=='granted')setEnabled(false);}};
    window.addEventListener('storage',sync);document.addEventListener('visibilitychange',visible);
    return()=>{active=false;mounted.current=false;window.removeEventListener('storage',sync);document.removeEventListener('visibilitychange',visible);for(const notification of notifications)notification.close();notifications.clear();};
  },[]);

  useEffect(()=>{
    if(!ready||permission==='loading')return;
    if(!initialized.current||scope.current!==scopeKey){
      initialized.current=true;scope.current=scopeKey;baseline();return;
    }
    if(!enabled||permission!=='granted'){baseline();return;}
    let cancelled=false;
    const publish=async()=>{
      if(cancelled||!mounted.current||Notification.permission!=='granted')return;
      if(storageAvailable.current){try{for(const [key,at] of readPennySeen(localStorage.getItem(SEEN_KEY),Date.now()))seen.current.set(key,at);}catch{storageAvailable.current=false;}}
      const candidates=newPennyAlerts(current.current,seen.current,Date.now());
      // The initial page is the baseline; only observations arriving later are eligible.
      baseline();
      if(!candidates.length)return;
      const first=candidates[0];
      try{
        const notification=new Notification(candidates.length===1?`$0.01 observed · ${first.retailer}`:`${candidates.length} new $0.01 observations`,{
          body:candidates.length===1?`${first.title}\nObserved ${new Date(first.observedAt).toLocaleTimeString()}. ${first.evidence==='local-report'?'Reviewed local report; availability can change.':'Advertised price; local stock unverified.'}`:`${first.title} and ${candidates.length-1} more. Open the penny section for observation times and store details.`,
          tag:`pd-penny-${first.key}`,
        });
        activeNotifications.current.add(notification);
        notification.onclick=()=>{window.focus();first.onOpen?.();notification.close();};
        notification.onclose=()=>activeNotifications.current.delete(notification);
        notification.onerror=()=>{if(mounted.current)setMessage('This browser could not display an alert. New finds still appear in the penny section.');};
        if(mounted.current)setMessage(candidates.length===1?'A new penny find triggered a browser alert.':`${candidates.length} new penny finds triggered a browser alert.`);
      }catch{if(mounted.current)setMessage('Notifications could not be displayed here. Check this site’s browser notification settings.');}
    };
    // A browser-wide lock prevents simultaneous tabs from notifying about the same find.
    if(navigator.locks)void navigator.locks.request('pd-penny-alert-publish',publish).catch(()=>{});else void publish();
    return()=>{cancelled=true;};
  },[rows,ready,scopeKey,enabled,permission,baseline]);

  async function enable(){
    if(requesting||permission==='unsupported'||permission==='loading')return;
    setRequesting(true);setMessage('');
    try{
      const result=Notification.permission==='default'?await Notification.requestPermission():Notification.permission;
      if(!mounted.current)return;
      setPermission(result);
      if(result==='granted'){
        baseline();setEnabled(true);try{localStorage.setItem(ENABLED_KEY,'on');}catch{storageAvailable.current=false;}
        setMessage(storageAvailable.current?'Alerts enabled for new penny observations across all stores while this page is open.':'Alerts enabled for this tab. Browser storage is unavailable.');
      }else setMessage(result==='denied'?'Notifications are blocked. Allow notifications for this site in your browser settings to enable alerts.':'Notification permission was not granted. You can enable it when you are ready.');
    }catch{setMessage('This browser could not request notifications. Penny finds will continue to update on this page.');}
    finally{if(mounted.current)setRequesting(false);}
  }
  function disable(){setEnabled(false);try{localStorage.setItem(ENABLED_KEY,'off');}catch{}setMessage('Penny notifications are off. The feed keeps updating.');}
  return {permission,enabled,requesting,message,enable,disable};
}
