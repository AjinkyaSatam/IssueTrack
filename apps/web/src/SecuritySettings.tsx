import { useEffect, useState, type FormEvent } from 'react';
import { api } from './api';
import { GoogleButton } from './GoogleButton';
import type { AuthResult } from './Auth';
export function SecuritySettings({session}:{session:(r:AuthResult)=>void}) {
 const [status,setStatus]=useState<{mfaEnabled:boolean;googleLinked:boolean;googleAvailable:boolean;recoveryCodes:number}>();
 const [password,setPassword]=useState(''),[code,setCode]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const [setup,setSetup]=useState<{secret:string;qrCode:string}>(),[codes,setCodes]=useState<string[]>([]);
 const refresh=()=>api<typeof status>('/auth/mfa').then(setStatus);
 useEffect(()=>{void refresh().catch(e=>setError(e.message));},[]);
 async function action(value:string){setBusy(true);setError('');setNotice('');try{
  const r=await api<any>('/auth/mfa/'+value,'POST',{...(password?{password}:{}),...(code?{code}:{})});
  if(value==='setup'){setSetup(r);setCode('');}
  else{session(r);setCodes(r.recoveryCodes||[]);setSetup(undefined);setPassword('');setCode('');await refresh();setNotice(value==='disable'?'Two-step verification disabled.':'Security updated. Save your recovery codes now.');}
 }catch(e){setError(e instanceof Error?e.message:'Could not update security.');}finally{setBusy(false);}}
 return <section className="security-settings"><h1>Account security</h1><p className="helper">Use an authenticator app to protect your account. Keep recovery codes somewhere safe.</p>
 {status&&<p>Two-step verification: <strong>{status.mfaEnabled?'Enabled':'Disabled'}</strong> · Google: <strong>{status.googleLinked?'Linked':'Not linked'}</strong></p>}
 <form className="dialog-form" onSubmit={(e:FormEvent)=>{e.preventDefault();void action(setup?'enable':'setup');}}>
 <label>Confirm password<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Your account password"/></label>
 {status?.googleAvailable&&<p className="helper">A Google sign-in within the last five minutes can also confirm your identity for authenticator settings. To link Google, enter your current account password.</p>}
 {setup&&<div className="mfa-setup"><img src={setup.qrCode} alt="Scan this QR code with your authenticator app" width="220" height="220"/><p>Manual setup key (shown only during setup):</p><code>{setup.secret}</code><p>Setup expires in 10 minutes.</p></div>}
 {(setup||status?.mfaEnabled)&&<label>Authenticator or recovery code<input autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value.trim())} maxLength={32} placeholder={setup?'Enter the six-digit code':'Enter an unused authenticator or recovery code'}/></label>}
 {error&&<p role="alert" className="form-error">{error}</p>}{notice&&<p role="status" className="success-message">{notice}</p>}
 {!status?.mfaEnabled&&<button className="primary" disabled={busy||!status}>{setup?'Enable two-step verification':'Set up authenticator'}</button>}
 {status?.mfaEnabled&&<div className="dialog-actions"><span>{status.recoveryCodes} recovery codes remaining</span><button type="button" className="secondary" disabled={busy} onClick={()=>void action('recovery-codes')}>Replace recovery codes</button><button type="button" className="secondary danger" disabled={busy} onClick={()=>{if(window.confirm('Disable two-step verification for this account?'))void action('disable');}}>Disable two-step verification</button></div>}
 </form>
 {codes.length>0&&<div className="recovery-codes"><h2>Save these one-time recovery codes</h2><p>They will not be shown again. Replacing codes invalidates the previous set.</p>{codes.map(c=><code key={c}>{c}</code>)}<button className="secondary" onClick={()=>setCodes([])}>I saved my codes</button></div>}
 {status?.googleAvailable&&!status.googleLinked&&<div className="invitation-panel"><h2>Link your Google account</h2><p className="helper">Use the same email as your IssueTrack account. If two-step verification is enabled, sign in again first.</p><GoogleButton linkPassword={password} done={()=>{setPassword('');setNotice('Google account linked.');void refresh();}}/></div>}
 </section>;
}
