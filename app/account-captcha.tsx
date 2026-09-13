"use client";
import {useEffect,useRef,useState} from 'react';

type WidgetApi={render:(element:HTMLElement,options:Record<string,unknown>)=>string;remove:(id:string)=>void};
type WidgetWindow=Window&{turnstile?:WidgetApi};
let loading:Promise<WidgetApi>|null=null;
const source='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
function loadWidget():Promise<WidgetApi>{
  const win=window as WidgetWindow;
  if(win.turnstile)return Promise.resolve(win.turnstile);
  if(loading)return loading;
  loading=new Promise((resolve,reject)=>{
    const script=document.createElement('script');let done=false;
    const finish=(error?:Error)=>{if(done)return;done=true;clearTimeout(timer);script.onload=null;script.onerror=null;if(error){script.remove();loading=null;reject(error);}else if(win.turnstile)resolve(win.turnstile);else{script.remove();loading=null;reject(new Error('Verification could not load.'));}};
    const timer=setTimeout(()=>finish(new Error('Verification took too long to load.')),12000);
    script.src=source;script.async=true;script.defer=true;
    script.onload=()=>finish(win.turnstile?undefined:new Error('Verification could not load.'));
    script.onerror=()=>finish(new Error('Verification could not load. Check your connection and try again.'));
    document.head.appendChild(script);
  });
  return loading;
}
export default function AccountCaptcha({siteKey,onToken,resetKey}:{siteKey:string;onToken:(token:string|null)=>void;resetKey:number}){
  const container=useRef<HTMLDivElement>(null),callback=useRef(onToken);callback.current=onToken;
  const [attempt,setAttempt]=useState(0),[status,setStatus]=useState('Loading verification…'),[retry,setRetry]=useState(false);
  useEffect(()=>{
    let active=true,invalidated=false,widget:string|undefined,api:WidgetApi|undefined,watchdog:ReturnType<typeof setTimeout>|undefined;
    callback.current(null);setRetry(false);setStatus('Loading verification…');
    const fail=(message:string,retryable=true)=>{if(!active||invalidated)return;invalidated=true;clearTimeout(watchdog);callback.current(null);setStatus(message);setRetry(retryable);};
    void loadWidget().then(loaded=>{
      if(!active||!container.current)return;api=loaded;
      setStatus('Complete the verification check below.');
      watchdog=setTimeout(()=>fail('Verification timed out. Please try again.'),300000);
      widget=api.render(container.current,{sitekey:siteKey,theme:document.documentElement.dataset.theme==='light'?'light':'dark',size:'compact','response-field':false,retry:'never','refresh-expired':'manual','refresh-timeout':'manual',
        callback:(token:string)=>{if(!active||invalidated)return;clearTimeout(watchdog);if(typeof token!=='string'||!token||token.length>2048||/[\u0000-\u0020\u007f]/.test(token)){fail('Verification could not be completed. Try again.');return;}callback.current(token);setStatus('Verification complete.');setRetry(false);},
        'expired-callback':()=>fail('Verification expired. Please verify again.'),
        'timeout-callback':()=>fail('Verification timed out. Please try again.'),
        'unsupported-callback':()=>fail('This browser cannot complete verification. Try an updated browser.',false),
        'error-callback':(code:string)=>{const setup=['110100','110110','110200','400020','400070'].includes(String(code));fail(setup?'Verification configuration needs attention. Please try again later.':'Verification could not be completed. Check your connection and try again.',!setup);return true;}
      });
    }).catch(error=>fail(error instanceof Error?error.message:'Verification could not load.'));
    return()=>{active=false;clearTimeout(watchdog);if(widget!==undefined)try{api?.remove(widget);}catch{/* A removed frame needs no further cleanup. */}};
  },[siteKey,resetKey,attempt]);
  return <div className="account-captcha"><p role="status">{status}</p><div className="account-captcha-widget" ref={container}/>{retry&&<button type="button" className="secondary-cta" onClick={()=>setAttempt(n=>n+1)}>Retry verification</button>}</div>;
}
