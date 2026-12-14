import { useEffect, useState, type FormEvent } from 'react';
import { LoaderCircle, Trash2 } from 'lucide-react';
import { api } from './api';
import { Modal } from './Modal';
import { initials, priorities, statuses, statusName, type Comment, type Issue, type Member, type Project } from './types';
const message = (e: unknown) => e instanceof Error ? e.message : 'Something went wrong.';
const date = (v: string) => new Date(v).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
export function IssueDetail({ issue, project, members, canWrite, canManage, close, refresh, onError }: { issue: Issue; project: Project; members: Member[]; canWrite: boolean; canManage: boolean; close: () => void; refresh: () => Promise<void>; onError: (value: string) => void }) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [commentBusy, setCommentBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    api<Comment[]>('/issues/' + issue.id + '/comments').then(data => { if (alive) setComments(data); }).catch(e => { if (alive) setError(message(e)); });
    return () => { alive = false; };
  }, [issue.id]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try { await api('/issues/' + issue.id, 'PATCH', { ...values, assigneeId: values.assigneeId || null }); await refresh(); close(); }
    catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  async function comment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setCommentBusy(true); setError('');
    const form = event.currentTarget;
    try {
      const result = await api<Comment>('/issues/' + issue.id + '/comments', 'POST', Object.fromEntries(new FormData(form)));
      setComments(current => [...current, result]); form.reset(); await refresh();
    } catch (e) { setError(message(e)); } finally { setCommentBusy(false); }
  }
  async function remove() {
    if (!window.confirm('Permanently delete ' + project.key + '-' + issue.number + ' and its comments?')) return;
    setBusy(true);
    try { await api('/issues/' + issue.id, 'DELETE'); await refresh(); close(); }
    catch (e) { onError(message(e)); } finally { setBusy(false); }
  }
  return <Modal title={project.key + '-' + issue.number} close={() => { if (!busy && !commentBusy) close(); }} wide>
    <form className="dialog-form issue-edit" onSubmit={save}>
      <label>Title<input name="title" defaultValue={issue.title} required maxLength={200} readOnly={!canWrite} /></label>
      <label>Description<textarea name="description" rows={4} defaultValue={issue.description} maxLength={10000} readOnly={!canWrite} placeholder="No description yet." /></label>
      <div className="form-row"><label>Status<select aria-label="Status" name="status" defaultValue={issue.status} disabled={!canWrite}>{statuses.map(s => <option key={s} value={s}>{statusName[s]}</option>)}</select></label><label>Priority<select aria-label="Priority" name="priority" defaultValue={issue.priority} disabled={!canWrite}>{priorities.map(p => <option key={p} value={p}>{p}</option>)}</select></label></div>
      <label>Assignee<select aria-label="Assignee" name="assigneeId" defaultValue={issue.assigneeId || ''} disabled={!canWrite}><option value="">Unassigned</option>{members.map(m => <option key={m.userId} value={m.userId}>{m.user.name}</option>)}</select></label>
      <p className="helper">Created by {issue.reporter.name} on {date(issue.createdAt)}</p>
      {canWrite && <div className="dialog-actions">{canManage && <button type="button" className="text-button danger" onClick={() => void remove()} disabled={busy || commentBusy}><Trash2 size={15} />Delete issue</button>}<button className="primary" disabled={busy || commentBusy}>{busy && <LoaderCircle className="spin" size={16} />}Save changes</button></div>}
    </form>
    <section className="comments"><h3>Conversation <span className="pill">{comments.length}</span></h3>{comments.map(c => <div className="comment" key={c.id}><span className="avatar tiny">{initials(c.author.name)}</span><div><div className="comment-meta"><strong>{c.author.name}</strong><time>{date(c.createdAt)}</time></div><p>{c.body}</p></div></div>)}{!comments.length && <p className="helper">No comments yet. A little context can unblock a lot.</p>}{canWrite && <form onSubmit={comment}><label className="sr-only" htmlFor="comment-body">Add a comment</label><textarea id="comment-body" name="body" placeholder="Add context, ask a question, or share an update…" required maxLength={4000} rows={3} /><button className="secondary" disabled={commentBusy || busy}>{commentBusy && <LoaderCircle size={16} className="spin" />}Post comment</button></form>}</section>
    {error && <p className="form-error" role="alert">{error}</p>}
  </Modal>;
}
