import { useEffect, useRef, useState } from 'react';
import { api } from './api';
type GIS = { initialize(options:Record<string,unknown>):void; renderButton(element:HTMLElement,options:Record<string,unknown>):void };
declare global { interface Window { google?:{accounts:{id:GIS}} } }
let script:Promise<void>|undefined;
function load() {
  if(window.google)return Promise.resolve();
  if(!script)script=new Promise<void>((resolve,reject)=>{
    const el=document.createElement('script');el.src='https://accounts.google.com/gsi/client';el.async=true;el.onload=()=>resolve();el.onerror=()=>{script=undefined;reject(new Error('Could not load Google sign-in.'));};document.head.append(el);
  });
  return script;
}
export function GoogleButton({done, linkPassword}:{done:(result:any)=>void;linkPassword?:string}) {
 const target=useRef<HTMLDivElement>(null),callback=useRef(done),password=useRef(linkPassword);
 callback.current=done;password.current=linkPassword;
 const [error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{let alive=true;
  (async()=>{
   const config=await api<{googleClientId:string|null}>('/auth/config');if(!config.googleClientId)return;
   await load();const start=await api<{nonce:string;clientId:string}>('/auth/google/start','POST',{});
   if(!alive||!target.current)return;
   window.google!.accounts.id.initialize({client_id:start.clientId,nonce:start.nonce,auto_select:false,callback:async(result:{credential:string})=>{
    try{const data=await api(password.current===undefined?'/auth/google':'/auth/google/link','POST',{credential:result.credential,nonce:start.nonce,...(password.current===undefined?{}:{password:password.current})});if(alive)callback.current(data);}
    catch(e){if(alive)setError(e instanceof Error?e.message:'Google sign-in failed.');}
   }});
   target.current.replaceChildren();window.google!.accounts.id.renderButton(target.current,{type:'standard',theme:'outline',size:'large',text:password.current===undefined?'signin_with':'continue_with'});
  })().catch(e=>{if(alive)setError(e.message);});
  return()=>{alive=false;};},[retry]);
 return <div className="google-control"><div ref={target}/>{error&&<><p className="form-error" role="alert">{error}</p><button type="button" className="text-button" onClick={()=>{setError('');setRetry(retry+1);}}>Try Google again</button></>}</div>;
}
