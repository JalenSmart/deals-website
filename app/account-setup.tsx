"use client";
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowRight,Check,Mail,ShieldCheck,Smartphone,UserRound,X} from 'lucide-react';
import Modal from './modal';
import AccountCaptcha from './account-captcha';
import {retailerDirectory,nearbyBrands} from '../lib/stores';
import {accountRequest,AccountRequestError} from '../lib/account-request';
import type {Account,AccountReadiness,AccountResponse} from '../lib/account-types';
export type {Account} from '../lib/account-types';

export default function AccountSetup({current,onClose,onAccount,onAlerts,onActivity}:{current:Account|null;onClose:()=>void;onAccount:(account:Account|null)=>void;onAlerts:()=>void;onActivity?:()=>void}){
  const [account,setAccount]=useState(current),[step,setStep]=useState(current?'profile':'start'),[configured,setConfigured]=useState(false),[checking,setChecking]=useState(true),[readiness,setReadiness]=useState<AccountReadiness|null>(null),[connectionAttempt,setConnectionAttempt]=useState(0);
  const [email,setEmail]=useState(current?.email||''),[username,setUsername]=useState(current?.profile?.username||''),[phone,setPhone]=useState(current?.profile?.phone||'');
  const [phoneOpen,setPhoneOpen]=useState(!!phone),[favorites,setFavorites]=useState<string[]>(current?.profile?.favoriteStores||[]),[search,setSearch]=useState('');
  const [code,setCode]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[failed,setFailed]=useState(false),[retryAt,setRetryAt]=useState(0),[clock,setClock]=useState(Date.now());
  const [captchaToken,setCaptchaToken]=useState<string|null>(null),[captchaReset,setCaptchaReset]=useState(0);
  const active=useRef(false),serial=useRef(0),busyRef=useRef(false),request=useRef<AbortController|null>(null),token=useRef<string|null>(null),cooldownUntil=useRef(0);
  const callbacks=useRef({onAccount,onActivity});callbacks.current={onAccount,onActivity};
  function restore(next:Account|null){setAccount(next);callbacks.current.onAccount(next);setUsername(next?.profile?.username||'');setFavorites(next?.profile?.favoriteStores||[]);setPhone(next?.profile?.phone||'');setPhoneOpen(!!next?.profile?.phone);setEmail(next?.email||'');setStep(next?'profile':'start');}
  function clearCaptcha(){token.current=null;setCaptchaToken(null);setCaptchaReset(n=>n+1);}
  function receiveToken(value:string|null){const next=!busyRef.current&&value&&value.length<=2048&&!/[\u0000-\u0020\u007f]/.test(value)?value:null;token.current=next;setCaptchaToken(next);}
  function waitUntil(at:number){cooldownUntil.current=Math.max(cooldownUntil.current,at);setRetryAt(cooldownUntil.current);setClock(Date.now());}
  useEffect(()=>{
    active.current=true;const controller=new AbortController(),id=++serial.current;request.current=controller;busyRef.current=true;setChecking(true);setConfigured(false);setReadiness(null);setFailed(false);setMessage('');callbacks.current.onActivity?.();
    const terminal=(error:unknown)=>{
      if(active.current&&serial.current===id&&!controller.signal.aborted&&error instanceof AccountRequestError&&error.code==='ACCOUNTS_NOT_CONFIGURED'){
        controller.abort();setConfigured(false);setChecking(false);busyRef.current=false;setFailed(true);setMessage(error.message);
      }
      throw error;
    };
    const receive=(data:AccountResponse&Partial<AccountReadiness>)=>{
      if(data.configured===false&&active.current&&serial.current===id&&!controller.signal.aborted){
        controller.abort();setConfigured(false);setChecking(false);busyRef.current=false;setReadiness(data as AccountReadiness);restore(null);setFailed(false);setMessage(data.message||'Account sign-in is not enabled yet. Browsing deals is available.');
      }
      return data;
    };
    const ready=accountRequest('readiness',{signal:controller.signal}).then(receive).catch(terminal);
    void Promise.allSettled([ready,accountRequest('session',{signal:controller.signal}).then(receive).catch(terminal)]).then(([ready,session])=>{
      if(!active.current||serial.current!==id||controller.signal.aborted)return;
      if(ready.status==='fulfilled')setReadiness(ready.value as AccountReadiness);
      if(session.status==='fulfilled'){setConfigured(true);restore(session.value.account||null);}
      const problem=session.status==='rejected'?session.reason:ready.status==='rejected'?ready.reason:null;
      if(problem){setFailed(true);setMessage(problem instanceof Error?problem.message:'Could not reach the account service.');}
      setChecking(false);busyRef.current=false;
    });
    return()=>{active.current=false;serial.current++;busyRef.current=false;token.current=null;controller.abort();request.current?.abort();};
  },[connectionAttempt]);
  useEffect(()=>{if(retryAt<=Date.now())return;const timer=setInterval(()=>{const now=Date.now();setClock(now);if(now>=retryAt)clearInterval(timer);},1000);return()=>clearInterval(timer);},[retryAt]);
  const cooldown=Math.max(0,Math.ceil((retryAt-clock)/1000)),locked=checking||busy;
  const challenge=readiness?.captcha,canSignIn=configured&&readiness?.signInAvailable===true;
  const canRequest=canSignIn&&!locked&&!cooldown&&(!challenge?.required||!!captchaToken);
  async function submit(path:'start'|'verify'|'profile'|'logout',body:unknown,success:(data:AccountResponse)=>void){
    if(!active.current||busyRef.current||checking)return;
    busyRef.current=true;setBusy(true);setMessage('');setFailed(false);request.current?.abort();const controller=new AbortController(),id=++serial.current;request.current=controller;callbacks.current.onActivity?.();
    try{const data=await accountRequest(path,{signal:controller.signal,body});if(active.current&&serial.current===id&&!controller.signal.aborted)success(data);}
    catch(error){if(!active.current||serial.current!==id||controller.signal.aborted)return;setFailed(true);setMessage(error instanceof Error?error.message:'Please try again.');if(error instanceof AccountRequestError&&error.retryAt)waitUntil(error.retryAt);}
    finally{if(active.current&&serial.current===id){busyRef.current=false;setBusy(false);if(path==='start')clearCaptcha();}}
  }
  function start(event?:FormEvent){
    event?.preventDefault();if(!canSignIn||locked||busyRef.current||Date.now()<cooldownUntil.current||challenge?.required&&!token.current)return;
    const captcha=token.current;clearCaptcha();waitUntil(Date.now()+60000);
    void submit('start',{email,website:'',...(captcha?{captchaToken:captcha}:{})},data=>{setStep('verify');setCode('');waitUntil(Date.now()+(data.resendAfter||60)*1000);setMessage(data.message||'If sign-in is available for that address, a six-digit code is on its way.');});
  }
  function verify(event:FormEvent){event.preventDefault();if(!configured||locked||!/^\d{6}$/.test(code))return;void submit('verify',{token:code},data=>{restore(data.account!);clearCaptcha();setMessage('Email verified. Finish your preferences below.');});}
  function save(event:FormEvent){event.preventDefault();if(!configured||locked)return;void submit('profile',{username,favoriteStores:favorites,phone:phoneOpen?phone:null},data=>{restore(data.account!);setMessage('Your account preferences are saved.');});}
  function close(){active.current=false;serial.current++;token.current=null;request.current?.abort();onClose();}
  const choices=[...retailerDirectory,...nearbyBrands].filter((s,index,stores)=>stores.findIndex(other=>other.id===s.id)===index).filter(s=>s.name.toLowerCase().includes(search.toLowerCase()));
  const verification=challenge?.required&&challenge.provider==='turnstile'&&challenge.siteKey?<AccountCaptcha siteKey={challenge.siteKey} onToken={receiveToken} resetKey={captchaReset}/>:null;
  return <Modal title={account?'Your account':'Create your account'} className="account-modal" onClose={close}>
    <button className="modal-close icon-button" aria-label="Close account" onClick={close}><X size={22}/></button><span className="alert-hero-icon"><UserRound size={25}/></span><div className="eyebrow">YOUR NEXT GOOD FIND</div><h2>{account?'Make it yours.':'Good deals, your way.'}</h2><p className="alert-intro">Keep your favorite stores together and make room for your next good find.</p>
    {checking&&<p role="status">Checking account connection…</p>}
    {!checking&&(!configured||!readiness)&&<div className="alert-setup-banner"><ShieldCheck size={20}/><div><strong>{readiness?.configured===false?'Accounts are being connected':'Account connection unavailable'}</strong><p>{readiness?.configured===false?'You can keep browsing and saving deals in this browser.':'Email sign-in and saved preferences need an active account connection.'}</p><button type="button" className="secondary-cta" disabled={busy} onClick={()=>setConnectionAttempt(n=>n+1)}>{readiness?.configured===false?'Check availability':'Retry connection'}</button></div></div>}
    {!checking&&configured&&readiness&&!readiness.signInAvailable&&step!=='profile'&&<div className="alert-setup-banner"><ShieldCheck size={20}/><div><strong>Email verification is being connected</strong><p>Please try again later. Browsing deals is still available.</p></div></div>}
    {step==='start'&&<form onSubmit={start} aria-busy={locked}><label className="alert-field">Email address<input type="email" autoComplete="email" value={email} onChange={e=>{setEmail(e.target.value);if(token.current)clearCaptcha();}} disabled={locked} required maxLength={254} placeholder="you@example.com"/></label>{verification}<button className="primary-cta" disabled={!canRequest}>{busy?'Sending…':cooldown?`Try again in ${cooldown}s`:'Continue with email'}<ArrowRight size={17}/></button><p className="account-note"><Mail size={15}/> We send a six-digit sign-in code. No password to remember.</p></form>}
    {step==='verify'&&<form onSubmit={verify} aria-busy={locked}><p className="account-note account-code-destination">Check <strong>{email}</strong> for your sign-in code.</p><label className="alert-field">Six-digit code<input className="code-input" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,''))} disabled={locked} required/></label><button className="primary-cta" disabled={locked||!configured||code.length!==6}>{busy?'Verifying…':'Verify email'}<ShieldCheck size={17}/></button>{!cooldown&&verification}<div className="account-actions"><button type="button" onClick={()=>{clearCaptcha();setStep('start');setCode('');setMessage('');}} disabled={locked}>Change email</button><button type="button" onClick={()=>start()} disabled={!canRequest}>{cooldown?`Resend in ${cooldown}s`:'Resend code'}</button></div></form>}
    {step==='profile'&&<form onSubmit={save} aria-busy={locked}>
      <div className="account-email"><Mail size={16}/><span>{account?.email}</span><span><Check size={14}/> Verified</span></div><label className="alert-field">Username<input value={username} onChange={e=>setUsername(e.target.value.toLowerCase())} pattern="[a-z0-9_]{3,24}" minLength={3} maxLength={24} autoComplete="username" required disabled={locked} placeholder="your_good_find"/><small>3–24 letters, numbers or underscores.</small></label>
      <fieldset disabled={locked}><legend>Which stores are you into? <small>{favorites.length}/30</small></legend><label className="alert-field"><span className="sr-only">Find favorite stores</span><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Find a store…" disabled={locked}/></label><div className="favorite-stores">{choices.map(s=><button type="button" key={s.id} aria-pressed={favorites.includes(s.id)} disabled={locked||!favorites.includes(s.id)&&favorites.length>=30} className={favorites.includes(s.id)?'selected':''} onClick={()=>setFavorites(v=>v.includes(s.id)?v.filter(x=>x!==s.id):[...v,s.id])}>{favorites.includes(s.id)&&<Check size={13}/>} {s.name}{s.kind==='nearby'&&<small>Nearby</small>}</button>)}{choices.length===0&&<p className="account-note">No stores match that search.</p>}</div></fieldset>
      <button type="button" className="optional-phone" aria-expanded={phoneOpen} disabled={locked} onClick={()=>setPhoneOpen(v=>!v)}><Smartphone size={16}/>{phoneOpen?'Remove optional phone':'Add a phone number (optional)'}</button>{phoneOpen&&<label className="alert-field">Phone number with country code<input type="tel" autoComplete="tel" maxLength={24} value={phone} onChange={e=>setPhone(e.target.value)} disabled={locked} placeholder="+1 555 123 4567"/><small>Phone verification and SMS delivery will be connected separately.</small></label>}
      <button className="primary-cta" disabled={locked||!configured}>{busy?'Saving…':'Save preferences'}<Check size={17}/></button>{account?.profile&&<button type="button" className="secondary-cta" disabled={locked} onClick={onAlerts}>Preview deal alerts <ArrowRight size={16}/></button>}<button type="button" className="account-signout" disabled={locked} onClick={()=>void submit('logout',{},data=>{restore(null);setCode('');clearCaptcha();setMessage(data.message||'Signed out.');})}>Sign out</button>
    </form>}
    {message&&<p className={`alert-response ${failed?'is-error':''}`} role={failed?'alert':'status'}>{message}</p>}<p className="alert-privacy"><ShieldCheck size={14}/> Your contact details stay private. Alert delivery is still being connected.</p>
  </Modal>;
}
