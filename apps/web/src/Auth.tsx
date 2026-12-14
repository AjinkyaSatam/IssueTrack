import { useState, type FormEvent } from 'react';
import { Check, CheckCheck, LoaderCircle, ShieldCheck } from 'lucide-react';
import { api } from './api';
import type { User } from './types';
export type AuthResult = { token: string; user: User };
export function Auth({ onLogin }: { onLogin: (result: AuthResult) => void }) {
  const [register, setRegister] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    try { onLogin(await api<AuthResult>('/auth/' + (register ? 'register' : 'login'), 'POST', fields)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Sign in failed.'); } finally { setBusy(false); }
  }
  return <div className="auth-shell">
    <section className="auth-story">
      <div className="brand"><span className="brand-mark"><Check size={24} strokeWidth={3} /></span>IssueTrack<span className="brand-label">WORKSPACE</span></div>
      <div className="story-copy"><span className="eyebrow">LESS FRICTION. MORE MOMENTUM.</span><h1>Great work<br />moves together<span>.</span></h1><p>A little clarity goes a long way. Bring your team, projects, and next big ideas into one focused workspace.</p>
        <div className="story-board"><div className="story-board-head"><span className="status-dot in_progress" /> In progress <span>2</span></div><div className="story-card"><span className="issue-key">PRODUCT · 12</span><strong>Make every next step clear</strong><div><span className="priority medium">Medium</span><span className="avatar tiny">YOU</span></div></div><div className="story-card"><span className="issue-key">PRODUCT · 13</span><strong>Build something that matters</strong><div><span className="priority high">High</span><CheckCheck size={17} /></div></div></div>
      </div><div className="story-footer"><ShieldCheck size={17} /> A focused space for the way your team works.</div>
    </section>
    <section className="auth-form-wrap"><form className="auth-form" onSubmit={submit}>
      <span className="eyebrow purple">YOUR NEXT CHAPTER</span><h2>{register ? 'Make room for progress.' : 'Welcome back.'}</h2><p>{register ? 'Create your account and start your first workspace.' : 'Sign in to pick up where your team left off.'}</p>
      {register && <label>Your name<input name="name" autoComplete="name" placeholder="Alex Morgan" minLength={2} maxLength={80} required /></label>}
      <label>Email address<input name="email" type="email" autoComplete="email" placeholder="you@company.com" maxLength={254} required /></label>
      <label>Password<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} placeholder="At least 12 characters" minLength={12} maxLength={128} required /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary auth-submit" disabled={busy}>{busy ? <LoaderCircle className="spin" size={18} /> : null}{register ? 'Create account' : 'Sign in'}</button>
      <p className="auth-switch">{register ? 'Already have an account?' : 'New to IssueTrack?'} <button type="button" className="text-button" onClick={() => { setRegister(!register); setError(''); }}>{register ? 'Sign in' : 'Create an account'}</button></p>
      <small>Sessions stay in memory. Sign in again after refreshing.</small>
    </form></section>
  </div>;
}
