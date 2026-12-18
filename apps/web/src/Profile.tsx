import { useState, type FormEvent } from 'react';
import { LockKeyhole, UserRound } from 'lucide-react';
import { api } from './api';
import type { AuthResult } from './Auth';
import { initials, type User } from './types';
import './Profile.css';

type Props = {
  user: User;
  saved: (user: User, token?: string) => void;
  security: () => void;
};

export function Profile({ user, saved, security }: Props) {
  const [name, setName] = useState(user.name);
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState({ section: '', error: false, text: '' });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const section = form.name;
    setBusy(section);
    setFeedback({ section, error: false, text: '' });
    try {
      if (section === 'details') {
        const updated = await api<User>('/auth/me', 'PATCH', { name: name.trim() });
        setName(updated.name);
        saved(updated);
        setFeedback({ section, error: false, text: 'Display name saved.' });
      } else {
        const fields = new FormData(form);
        const newPassword = fields.get('newPassword');
        if (newPassword !== fields.get('confirm')) throw new Error('The new passwords do not match.');
        const result = await api<AuthResult>('/auth/change-password', 'POST', {
          currentPassword: fields.get('currentPassword'), newPassword,
        });
        form.reset();
        saved(result.user, result.token);
        setFeedback({ section, error: false, text: 'Password changed. Your other sessions have been signed out.' });
      }
    } catch (e) {
      setFeedback({ section, error: true, text: e instanceof Error ? e.message : 'Could not save changes.' });
    } finally { setBusy(''); }
  }
  const status = (section: string) => feedback.section === section && feedback.text &&
    <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'form-error' : 'profile-success'}>{feedback.text}</p>;
  return <section className="page-content profile-page">
    <div className="page-heading"><div><span className="eyebrow">MY ACCOUNT</span><h1>Profile<span className="heading-dot">.</span></h1></div></div>
    <div className="profile-grid">
      <form className="dialog-form" name="details" onSubmit={submit}>
        <h2><UserRound size={19} /> Personal details</h2>
        <div className="profile-identity"><span className="avatar">{initials(user.name)}</span>
          <div><strong>{user.name}</strong><span>{user.email}</span></div>
        </div>
        <label>Display name<input autoComplete="name" required minLength={2} maxLength={80} value={name} disabled={!!busy} onChange={e => setName(e.target.value)} /></label>
        <p className="helper">This name appears in your workspaces, issues and comments.</p>
        {status('details')}
        <button className="primary" disabled={!!busy || name.trim() === user.name || name.trim().length < 2}>{busy === 'details' ? 'Saving…' : 'Save changes'}</button>
      </form>
      <form className="dialog-form" name="password" onSubmit={submit}>
        <h2><LockKeyhole size={19} /> Change password</h2>
        <input type="hidden" autoComplete="username" value={user.email} readOnly />
        <label>Current password<input name="currentPassword" type="password" autoComplete="current-password" required maxLength={128} /></label>
        <label>New password<input name="newPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={128} placeholder="At least 12 characters" /></label>
        <label>Confirm new password<input name="confirm" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /></label>
        <p className="helper">Changing your password signs you out of other sessions.</p>
        {status('password')}
        <button className="primary" disabled={!!busy}>{busy === 'password' ? 'Updating…' : 'Update password'}</button>
        <button className="text-button" type="button" onClick={security}>Manage two-step verification</button>
      </form>
    </div>
  </section>;
}
