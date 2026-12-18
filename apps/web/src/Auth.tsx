import { useEffect, useState, type FormEvent } from 'react';
import { Check, CheckCheck, LoaderCircle, ShieldCheck } from 'lucide-react';
import { api } from './api';
import type { User } from './types';
export type AuthResult = { token: string; user: User };
export function Auth({ onLogin, resetToken, resetComplete, invited = false }: { onLogin: (result: AuthResult) => void; resetToken?: string; resetComplete?: () => void; invited?: boolean }) {
  const [register, setRegister] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState('');
  const [otpEmail, setOtpEmail] = useState('');
  const [resendSeconds, setResendSeconds] = useState(0);
  useEffect(() => {
    if (!resendSeconds) return;
    const timer = window.setTimeout(() => setResendSeconds(s => Math.max(0,s-1)),1000);
    return () => window.clearTimeout(timer);
  },[resendSeconds]);
  async function sendCode(email:string) {
    const result = await api<{message:string}>('/auth/forgot-password','POST',{email});
    setOtpEmail(email); setNotice(result.message); setResendSeconds(60);
  }
  function backToSignIn() { resetComplete?.(); setForgot(false); setOtpEmail(''); setError(''); setNotice(''); }
  function received(result: AuthResult | {mfaRequired:true;challenge:string}) { if ('mfaRequired' in result) setChallenge(result.challenge); else onLogin(result); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (resetToken) {
        if (fields.password !== fields.confirmPassword) throw new Error('Passwords do not match.');
        const result = await api<{ message: string }>('/auth/reset-password', 'POST', { token: resetToken, password: fields.password });
        setNotice(result.message); resetComplete?.();
      } else if (forgot) {
        if (otpEmail) received(await api<AuthResult | {mfaRequired:true;challenge:string}>('/auth/verify-email-code','POST',{email:otpEmail,code:fields.code}));
        else await sendCode(String(fields.email).trim());
      } else received(await api<AuthResult | {mfaRequired:true;challenge:string}>('/auth/' + (register ? 'register' : 'login'), 'POST', fields));
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Sign in failed.'); } finally { setBusy(false); }
  }
  if (challenge) return <main className="invitation-gate"><form className="dialog-form" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');const code=String(new FormData(e.currentTarget).get('code'));try{onLogin(await api<AuthResult>('/auth/mfa/verify','POST',{challenge,code}));}catch(e){setError(e instanceof Error?e.message:'Verification failed.');}finally{setBusy(false);}}}><h1>Two-step verification</h1><p>Enter an unused authenticator code or a saved recovery code. This sign-in expires in three minutes.</p><label>Verification code<input name="code" autoComplete="one-time-code" required maxLength={32} autoFocus/></label>{error&&<p role="alert" className="form-error">{error}</p>}<button className="primary" disabled={busy}>Verify and sign in</button><button className="secondary" type="button" onClick={()=>{setChallenge('');setError('');}}>Back to sign in</button></form></main>;
  return <div className="auth-shell">
    <section className="auth-story">
      <div className="brand"><span className="brand-mark"><Check size={24} strokeWidth={3} /></span>IssueTrack<span className="brand-label">WORKSPACE</span></div>
      <div className="story-copy"><span className="eyebrow">LESS FRICTION. MORE MOMENTUM.</span><h1>Great work<br />moves together<span>.</span></h1><p>A little clarity goes a long way. Bring your team, projects, and next big ideas into one focused workspace.</p>
        <div className="story-board"><div className="story-board-head"><span className="status-dot in_progress" /> In progress <span>2</span></div><div className="story-card"><span className="issue-key">PRODUCT · 12</span><strong>Make every next step clear</strong><div><span className="priority medium">Medium</span><span className="avatar tiny">YOU</span></div></div><div className="story-card"><span className="issue-key">PRODUCT · 13</span><strong>Build something that matters</strong><div><span className="priority high">High</span><CheckCheck size={17} /></div></div></div>
      </div><div className="story-footer"><ShieldCheck size={17} /> A focused space for the way your team works.</div>
    </section>
    <section className="auth-form-wrap"><form className="auth-form" onSubmit={submit}>
      <span className="eyebrow purple">YOUR NEXT CHAPTER</span><h2>{resetToken ? 'Choose a new password.' : otpEmail ? 'Check your inbox.' : forgot ? 'Sign in with a code.' : register ? 'Make room for progress.' : 'Welcome back.'}</h2><p>{resetToken ? 'Choose at least 12 characters. Existing sessions will be signed out.' : otpEmail ? 'Enter the six-digit code sent to ' + otpEmail + '. Your password stays the same.' : forgot ? 'Forgot your password? Enter your account email and we will send a one-time sign-in code.' : invited ? 'Sign in or create an account using the email address that received your invitation.' : register ? 'Create your account and start your first workspace.' : 'Sign in to pick up where your team left off.'}</p>
      {register && <label>Your name<input name="name" autoComplete="name" placeholder="Alex Morgan" minLength={2} maxLength={80} required /></label>}
      {!resetToken && !otpEmail && <label>Email address<input name="email" type="email" autoComplete="email" placeholder="you@company.com" maxLength={254} required /></label>}
      {otpEmail && <label>Email sign-in code<input key={otpEmail} name="code" type="text" inputMode="numeric" autoComplete="one-time-code" placeholder="Six-digit code" pattern="[0-9]{6}" minLength={6} maxLength={6} required autoFocus /></label>}
      {!forgot && <label>Password<input name="password" type="password" autoComplete={register || resetToken ? 'new-password' : 'current-password'} placeholder="At least 12 characters" minLength={12} maxLength={128} required /></label>}
      {resetToken && <label>Confirm password<input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>}
      {notice && <p className="success-message" role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary auth-submit" disabled={busy}>{busy ? <LoaderCircle className="spin" size={18} /> : null}{resetToken ? 'Save new password' : otpEmail ? 'Verify code and sign in' : forgot ? 'Email me a sign-in code' : register ? 'Create account' : 'Sign in'}</button>
      {otpEmail&&<><button type="button" className="text-button" disabled={busy||resendSeconds>0} onClick={async()=>{setBusy(true);setError('');try{await sendCode(otpEmail);}catch(e){setError(e instanceof Error?e.message:'Could not send a code.');}finally{setBusy(false);}}}>{resendSeconds>0?'Send another code in '+resendSeconds+'s':'Send another code'}</button><button type="button" className="text-button" disabled={busy} onClick={()=>{setOtpEmail('');setNotice('');setError('');}}>Use a different email</button></>}
      {resetToken || forgot ? <button type="button" className="text-button" onClick={backToSignIn}>Back to sign in</button> : <>
      {!register && <button type="button" className="text-button forgot-button" onClick={() => { setForgot(true); setError(''); setNotice(''); }}>Forgot password?</button>}
      <p className="auth-switch">{register ? 'Already have an account?' : 'New to IssueTrack?'} <button type="button" className="text-button" onClick={() => { setRegister(!register); setError(''); setNotice(''); }}>{register ? 'Sign in' : 'Create an account'}</button></p></>}
      <small>Sessions stay in memory. Sign in again after refreshing.</small>
    </form></section>
  </div>;
}
