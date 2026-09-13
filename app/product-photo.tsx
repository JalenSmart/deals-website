"use client";
import {useState,type ReactNode} from "react";

export function ProductPhoto({candidates,title,children,eager=false}:{candidates:readonly string[];title:string;children:ReactNode;eager?:boolean}){
  return <PhotoAttempt key={JSON.stringify(candidates)} candidates={candidates} title={title} eager={eager}>{children}</PhotoAttempt>;
}
function PhotoAttempt({candidates,title,children,eager}:{candidates:readonly string[];title:string;children:ReactNode;eager:boolean}){
  const [attempt,setAttempt]=useState(0);
  const advance=()=>setAttempt(current=>current===attempt?current+1:current);
  if(!candidates[attempt])return <>{children}</>;
  return <img key={candidates[attempt]} src={candidates[attempt]} alt={title} loading={eager?"eager":"lazy"} decoding="async" referrerPolicy="no-referrer" onError={advance} onLoad={event=>{if(event.currentTarget.naturalWidth<=2||event.currentTarget.naturalHeight<=2)advance();}}/>;
}
