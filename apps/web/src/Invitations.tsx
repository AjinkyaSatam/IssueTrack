import { useEffect, useState, type FormEvent } from 'react';
import { Mail, LoaderCircle } from 'lucide-react';
import { api } from './api';
import type { User } from './types';
const message = (e: unknown) => e instanceof Error ? e.message : 'Unable to complete this request.';
type Invitation = { id: string; email: string; role: string; expiresAt: string; delivery: string };
type Incoming = { id: string; mailId: string; role: string; workspace: { name: string } };
export function IncomingInvitations({ accepted }: { accepted: (id: string) => void }) {
  const [data, setData] = useState<{ count: number; items: Incoming[] }>({ count: 0, items: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const path = '/invitations/incoming';
  useEffect(() => {
    let alive = true;
    let sequence = 0;
    const refresh = async () => {
      if (document.hidden || busy) return;
      const current = ++sequence;
      try {
        const result = await api<typeof data>(path);
        if (alive && sequence === current) setData(result);
      } catch { /* Retry on the next refresh without interrupting workspace activity. */ }
    };
    void refresh();
    const timer = window.setInterval(refresh, 20000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [busy]);
  async function join(item: Incoming) {
    setBusy(true);
    setError('');
    try {
      const result = await api<{ workspaceId: string }>(path + '/' + item.id + '/' + item.mailId + '/accept', 'POST');
      setData(prev => ({ count: prev.count - 1, items: prev.items.filter(i => i.id !== item.id) }));
      accepted(result.workspaceId);
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  if (!data.count && !error) return null;
  return <section aria-label="Incoming invitations" aria-live="polite" style={{ marginBottom: 20 }}>
    <div className="section-heading"><h2><Mail size={18} /> Workspace invitations ({data.count})</h2></div>
    {data.count > 0 && !data.items.length && <p className="helper">Open the invitation in your email to join. If it’s missing, sign out and use “Forgot password” to sign in with an email code. You can then accept here.</p>}
    {data.items.map(item => <div className="section-heading" key={item.mailId}>
      <span><strong>{item.workspace.name}</strong> · {item.role.toLowerCase()}</span>
      <button className="primary" disabled={busy} onClick={() => void join(item)}>Accept invitation</button>
    </div>)}
    {error && <p role="alert" className="form-error">{error}</p>}
  </section>;
}
export function Invitations({ workspaceId, owner }: { workspaceId: string; owner: boolean }) {
  const [items, setItems] = useState<Invitation[]>([]);
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  const path = '/workspaces/' + workspaceId + '/invitations';
  const load = async () => setItems(await api<Invitation[]>(path));
  useEffect(() => {
    let alive = true;
    const refresh = () => api<Invitation[]>(path).then(data => { if (alive) setItems(data); }).catch(e => { if (alive) setError(message(e)); });
    void refresh(); const timer = setInterval(() => void refresh(), 10000);
    return () => { alive = false; clearInterval(timer); };
  }, [path]);
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError(''); setNotice(''); const form = e.currentTarget;
    try { const result = await api<{ message: string }>(path, 'POST', Object.fromEntries(new FormData(form))); setNotice(result.message); form.reset(); await load(); }
    catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  async function action(invite: Invitation, revoke: boolean) {
    setBusy(true); setError(''); setNotice('');
    try { await api(revoke ? path + '/' + invite.id : path, revoke ? 'DELETE' : 'POST', revoke ? undefined : { email: invite.email, role: invite.role }); await load(); setNotice(revoke ? 'Invitation revoked.' : 'A new invitation email has been queued. Previous links no longer work.'); }
    catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  return <section className="invitation-panel"><div className="section-heading"><h2><Mail size={18} />Email invitations</h2></div><p className="helper">Invite someone by email. They can create an account and accept to join. Invitations expire after 7 days.</p>
    <form className="invite-form" onSubmit={send}><label>Invitee email<input name="email" type="email" maxLength={254} placeholder="teammate@company.com" required /></label><label>Invitation role<select name="role" aria-label="Invitation role" defaultValue="MEMBER"><option value="MEMBER">Member</option><option value="VIEWER">Viewer</option>{owner && <option value="ADMIN">Admin</option>}</select></label><button className="primary" disabled={busy}>{busy && <LoaderCircle size={16} className="spin" />}Send invitation</button></form>
    {error && <p role="alert" className="form-error">{error}</p>}{notice && <p role="status" className="success-message">{notice}</p>}
    {items.length > 0 && <div className="table-wrap"><table><thead><tr><th>INVITEE</th><th>ROLE</th><th>EMAIL / EXPIRY</th><th>ACTIONS</th></tr></thead><tbody>{items.map(i => <tr key={i.id}><td>{i.email}</td><td>{i.role.toLowerCase()}</td><td>{new Date(i.expiresAt) < new Date() ? 'Expired' : i.delivery === 'SENT' ? 'Sent to mail server' : i.delivery === 'FAILED' ? 'Delivery failed' : 'Queued'}<br /><small>{new Date(i.expiresAt).toLocaleDateString()}</small></td><td><div className="invitation-actions">{(owner || i.role !== 'ADMIN') && <><button className="text-button" disabled={busy} onClick={() => void action(i, false)}>Resend</button><button className="text-button danger" disabled={busy} onClick={() => void action(i, true)}>Revoke</button></>}</div></td></tr>)}</tbody></table></div>}
  </section>;
}
export function AcceptInvitation({ token, user, accepted, signOut, cancel }: { token: string; user: User; accepted: (workspaceId: string) => void; signOut: () => void; cancel: () => void }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function accept() { setBusy(true); setError(''); try { const result = await api<{ workspaceId: string }>('/invitations/accept', 'POST', { token }); accepted(result.workspaceId); } catch (e) { setError(message(e)); } finally { setBusy(false); } }
  return <main className="invitation-gate"><section><Mail size={35} className="purple" /><h1>Join your team’s workspace.</h1><p>You are signed in as <strong>{user.email}</strong>. Accept using the account that received the invitation.</p>{error && <p role="alert" className="form-error">{error}</p>}<button className="primary" disabled={busy} onClick={() => void accept()}>{busy && <LoaderCircle size={17} className="spin" />}Accept invitation</button><button className="secondary" disabled={busy} onClick={signOut}>Use another account</button><button className="text-button" disabled={busy} onClick={cancel}>Continue without accepting</button></section></main>;
}
