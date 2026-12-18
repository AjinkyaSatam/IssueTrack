import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Activity, Check, CheckCheck, ChevronDown, Circle, CircleDot, FolderKanban, LayoutDashboard, LayoutGrid, List, LoaderCircle, LogOut, MessageSquare, Plus, Search, SlidersHorizontal, Trash2, Users, X } from 'lucide-react';
import { api, hasSession, setToken, downloadReport } from './api';
import { Invitations, AcceptInvitation, IncomingInvitations } from './Invitations';
import { Auth } from './Auth';
import { Profile } from './Profile';
import { SecuritySettings } from './SecuritySettings';
import { Modal } from './Modal';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import { IssueDetail } from './IssueDetail';
import { initials, priorities, statuses, statusName, type Issue, type Member, type Project, type Status, type User, type Workspace } from './types';

type View = 'overview' | 'board' | 'team' | 'security' | 'profile';
type Dialog = 'workspace' | 'project' | 'issue' | 'member' | null;
const statusIcon = (s: Status) => s === 'DONE' ? <CheckCheck size={16} /> : s === 'IN_PROGRESS' ? <CircleDot size={16} /> : <Circle size={16} />;
const message = (e: unknown) => e instanceof Error ? e.message : 'Something went wrong.';
const date = (v: string) => new Date(v).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const actionLink = new URLSearchParams(window.location.hash.slice(1));
const initialReset = actionLink.get('reset') || '';
const initialInvite = actionLink.get('invite') || '';
if (initialReset || initialInvite) window.history.replaceState(null, '', window.location.pathname + window.location.search);

export default function App() {
  const [resetToken, setResetToken] = useState(initialReset);
  const [inviteToken, setInviteToken] = useState(initialInvite);
  const [exporting, setExporting] = useState('');
  const [user, setUser] = useState<User | null>(null);
  const [restore, setRestore] = useState<'checking' | 'failed' | 'done'>(() =>
    !initialReset && hasSession() ? 'checking' : 'done');
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState('');
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [issues, setIssues] = useState<Issue[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [view, setView] = useState<View>('overview');
  const [layout, setLayout] = useState<'board' | 'list'>('board');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [selected, setSelected] = useState<Issue | null>(null);
  const [search, setSearch] = useState('');
  const [priority, setPriority] = useState('');
  const [mine, setMine] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const workspace = workspaces.find(x => x.id === workspaceId);
  const project = projects.find(x => x.id === projectId);
  const role = workspace?.memberships[0]?.role;
  const canWrite = !!role && role !== 'VIEWER';
  const canManage = role === 'OWNER' || role === 'ADMIN';
  const generation = useRef(0);
  const issueGeneration = useRef(0);
  const invitedWorkspace = useRef('');
  const logout = useCallback(() => {
    setRestore('done'); setView('overview');
    generation.current++; issueGeneration.current++;
    setToken(null); setUser(null); setWorkspaceId(''); setProjectId(''); setWorkspaces([]);
    setProjects([]); setIssues([]); setMembers([]); setSelected(null); setDialog(null); setError('');
    setSearch(''); setPriority(''); setMine(false);
  }, []);
  useEffect(() => { window.addEventListener('session-expired', logout); return () => window.removeEventListener('session-expired', logout); }, [logout]);
  useEffect(() => {
    if (restore !== 'checking') return;
    let active = true;
    api<User>('/auth/me').then(account => {
      if (active && hasSession()) {
        setUser(account);
        setRestore('done');
      }
    }).catch(() => {
      if (active) setRestore(hasSession() ? 'failed' : 'done');
    });
    return () => { active = false; };
  }, [restore]);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(''), 3500); return () => clearTimeout(timer); }, [notice]);
  async function loadWorkspaces() {
    const data = await api<Workspace[]>('/workspaces');
    setWorkspaces(data);
    setWorkspaceId(id => data.some(x => x.id === id) ? id : data[0]?.id || '');
  }
  useEffect(() => {
    if (!user) return;
    let alive = true;
    api<Workspace[]>('/workspaces').then(data => {
      if (alive) { setWorkspaces(data); setWorkspaceId(data.some(w => w.id === invitedWorkspace.current) ? invitedWorkspace.current : data[0]?.id || ''); invitedWorkspace.current = ''; }
    }).catch(e => { if (alive) setError(message(e)); });
    return () => { alive = false; };
  }, [user]);
  useEffect(() => {
    const request = ++generation.current;
    issueGeneration.current++;
    setProjects([]); setMembers([]); setProjectId(''); setIssues([]); setSelected(null); setError('');
    if (!workspaceId) return;
    setLoading(true);
    Promise.all([api<Project[]>('/workspaces/' + workspaceId + '/projects'), api<Member[]>('/workspaces/' + workspaceId + '/members')])
      .then(([p, m]) => {
        if (request === generation.current) { setProjects(p); setMembers(m); setProjectId(p[0]?.id || ''); }
      }).catch(e => { if (request === generation.current) setError(message(e)); })
      .finally(() => { if (request === generation.current) setLoading(false); });
  }, [workspaceId]);
  useEffect(() => {
    const request = ++issueGeneration.current;
    setIssues([]); setSelected(null); setSearch(''); setPriority(''); setMine(false);
    if (!projectId) return;
    setLoading(true);
    api<Issue[]>('/projects/' + projectId + '/issues')
      .then(data => { if (request === issueGeneration.current) setIssues(data); })
      .catch(e => { if (request === issueGeneration.current) setError(message(e)); })
      .finally(() => { if (request === issueGeneration.current) setLoading(false); });
  }, [projectId]);
  async function refreshIssues() {
    const request = issueGeneration.current;
    const data = await api<Issue[]>('/projects/' + projectId + '/issues');
    if (request === issueGeneration.current) { setIssues(data); setSelected(current => current ? data.find(x => x.id === current.id) || null : null); }
  }
  function open(value: Dialog) { setFormError(''); setDialog(value); }
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setFormError('');
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (dialog === 'workspace') {
        const result = await api<Workspace>('/workspaces', 'POST', fields);
        await loadWorkspaces(); setWorkspaceId(result.id); setView('overview');
      } else if (dialog === 'project') {
        const result = await api<Project>('/workspaces/' + workspaceId + '/projects', 'POST', fields);
        setProjects(await api<Project[]>('/workspaces/' + workspaceId + '/projects'));
        setProjectId(result.id); setView('board');
      } else if (dialog === 'issue') {
        await api('/projects/' + projectId + '/issues', 'POST', { ...fields, assigneeId: fields.assigneeId || null });
        await refreshIssues();
      } else if (dialog === 'member') {
        await api('/workspaces/' + workspaceId + '/members', 'POST', fields);
        setMembers(await api<Member[]>('/workspaces/' + workspaceId + '/members'));
      }
      setDialog(null); setNotice('Saved. A little more progress.');
    } catch (e) { setFormError(message(e)); } finally { setBusy(false); }
  }
  async function moveIssue(issue: Issue, status: Status) {
    if (!canWrite || issue.status === status) return;
    try {
      const updated = await api<Issue>('/issues/' + issue.id, 'PATCH', { status });
      setIssues(current => current.map(x => x.id === updated.id ? updated : x));
      setSelected(current => current?.id === updated.id ? updated : current);
    } catch (e) { setError(message(e)); }
  }
  async function removeMember(member: Member) {
    if (!window.confirm('Remove ' + member.user.name + ' from this workspace?')) return;
    try {
      await api('/workspaces/' + workspaceId + '/members/' + member.userId, 'DELETE');
      if (member.userId === user?.id) await loadWorkspaces();
      else setMembers(await api<Member[]>('/workspaces/' + workspaceId + '/members'));
    } catch (e) { setError(message(e)); }
  }
  async function exportReport(format: 'pdf' | 'csv') {
    if (!project) return;
    setExporting(format); setError('');
    const query = new URLSearchParams();
    if (search) query.set('q', search);
    if (priority) query.set('priority', priority);
    if (mine && user) query.set('assigneeId', user.id);
    try { await downloadReport('/projects/' + project.id + '/reports/' + format + '?' + query, project.key + '-issues.' + format); }
    catch (e) { setError(message(e)); } finally { setExporting(''); }
  }
  if (restore === 'checking') return <main className="invitation-gate"><p role="status">Restoring your session…</p></main>;
  if (restore === 'failed') return <main className="invitation-gate"><section>
    <p role="alert">We couldn’t check your session. Check your connection and try again.</p>
    <button className="primary" onClick={() => setRestore('checking')}>Try again</button>
    <button className="secondary" onClick={logout}>Sign out</button>
  </section></main>;
  if (!user || resetToken) return <Auth onLogin={result => { setToken(result.token); setUser(result.user); }} resetToken={resetToken || undefined} resetComplete={() => { setResetToken(''); setToken(null); setUser(null); }} invited={!!inviteToken} />;
  if (inviteToken) return <AcceptInvitation token={inviteToken} user={user} accepted={id => { invitedWorkspace.current = id; setInviteToken(''); setUser({ ...user }); setNotice('Welcome to your new workspace.'); }} signOut={logout} cancel={() => setInviteToken('')} />;
  const filtered = issues.filter(x =>
    (x.title.toLowerCase().includes(search.toLowerCase()) || (project?.key + '-' + x.number).toLowerCase().includes(search.toLowerCase())) &&
    (!priority || x.priority === priority) && (!mine || x.assigneeId === user.id));
  const done = issues.filter(x => x.status === 'DONE').length;
  const progress = issues.length ? Math.round(done / issues.length * 100) : 0;
  const active = issues.filter(x => x.status === 'IN_PROGRESS').length;
  const urgent = issues.filter(x => x.priority === 'URGENT' && x.status !== 'DONE').length;
  function card(issue: Issue) {
    return <button key={issue.id} className="issue-card" draggable={canWrite} onDragStart={e => e.dataTransfer.setData('text/plain', issue.id)} onClick={() => setSelected(issue)}>
      <div className="card-top"><span className="issue-key">{project?.key}-{issue.number}</span><span className={'priority ' + issue.priority.toLowerCase()}>{issue.priority.toLowerCase()}</span></div>
      <h3>{issue.title}</h3>{issue.description && <p>{issue.description}</p>}
      <div className="card-bottom"><span className="comment-count"><MessageSquare size={14} />{issue._count.comments}</span><span className="card-date">{date(issue.createdAt)}</span>{issue.assignee ? <span className="avatar tiny" title={issue.assignee.name}>{initials(issue.assignee.name)}</span> : <span className="unassigned" title="Unassigned"><Users size={15} /></span>}</div>
    </button>;
  }
  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand" href="#" onClick={e => { e.preventDefault(); setView('overview'); }}><span className="brand-mark"><Check size={21} strokeWidth={3} /></span>IssueTrack</a>
      <WorkspaceSwitcher items={workspaces} current={workspace} select={setWorkspaceId} create={() => open('workspace')} />
      <div className="nav-caption">WORKSPACE</div>
      <nav><button className={view === 'overview' ? 'active' : ''} onClick={() => setView('overview')}><LayoutDashboard size={18} /> Overview</button><button className={view === 'board' ? 'active' : ''} onClick={() => setView('board')}><FolderKanban size={18} /> Issue board <span className="nav-count">{issues.length}</span></button><button className={view === 'team' ? 'active' : ''} onClick={() => setView('team')}><Users size={18} /> Team members</button><button onClick={() => setView('security')}>Account security</button></nav>
      <div className="nav-caption projects-caption">PROJECTS{canManage && <button className="icon-button" onClick={() => open('project')} aria-label="New project"><Plus size={16} /></button>}</div>
      <div className="project-nav">{projects.map((p, i) => <button className={p.id === projectId ? 'selected' : ''} key={p.id} onClick={() => { setProjectId(p.id); setView('board'); }}><span className={'project-color color-' + i % 4} />{p.name}</button>)}{!projects.length && <p className="sidebar-empty">Your projects will live here.</p>}</div>
      <div className="sidebar-note"><span className="note-icon"><Activity size={18} /></span><strong>Small steps. Big things.</strong><p>Keep your next move in focus.</p></div>
      <div className="profile"><button className="profile-open" aria-label="Profile" title="Profile" aria-current={view === 'profile' ? 'page' : undefined} onClick={() => setView('profile')}><span className="avatar">{initials(user.name)}</span><div><strong>{user.name}</strong><span>{role?.toLowerCase() || 'Personal account'}</span></div></button><button className="icon-button" onClick={logout} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button></div>
    </aside>
    <main>{view === 'profile' ? <Profile user={user} security={() => setView('security')} saved={(updated, token) => {
      if (!hasSession()) return;
      if (token) setToken(token);
      invitedWorkspace.current = workspaceId;
      setUser(updated);
      setMembers(list => list.map(m => m.userId === updated.id ? { ...m, user: updated } : m));
      setIssues(list => list.map(issue => ({ ...issue,
        assignee: issue.assignee?.id === updated.id ? updated : issue.assignee,
        reporter: issue.reporter.id === updated.id ? updated : issue.reporter,
      })));
    }} /> : view === 'security' ? <SecuritySettings session={r=>{setToken(r.token);setUser(r.user);}}/> : <>
      <header className="topbar"><div><span>Workspace</span><span className="breadcrumb">/</span><strong>{view === 'overview' ? 'Overview' : view === 'team' ? 'Team members' : project?.name || 'Issue board'}</strong></div><span className="topbar-note"><span className="live-dot" /> Your team's next chapter</span></header>
      <div className="page-content">
        <IncomingInvitations key={user.email} accepted={id => {
          invitedWorkspace.current = id;
          setUser({ ...user });
          setView('overview');
          setNotice('Welcome to your new workspace.');
        }} />
        {error && <div className="error-banner" role="alert">{error}<button className="icon-button" onClick={() => setError('')} aria-label="Dismiss error"><X size={16} /></button></div>}
        <div className="page-heading"><div><span className="eyebrow">{view === 'team' ? 'BETTER, TOGETHER' : view === 'board' ? 'FROM IDEA TO DONE' : 'LET’S MAKE THINGS HAPPEN'}</span><h1>{view === 'overview' ? 'Your work, in focus' : view === 'team' ? 'The people behind the progress' : project?.name || 'Your issue board'}<span className="heading-dot">.</span></h1><p>{view === 'overview' ? 'A clear view of what’s moving, what’s next, and what needs you.' : view === 'team' ? 'Give everyone the right space to contribute.' : project?.description || 'Every issue has a next step. Make yours count.'}</p></div>
          {view === 'team' && canManage ? <button className="primary" onClick={() => open('member')}><Plus size={17} />Add member</button> : projectId && canWrite ? <button className="primary" onClick={() => open('issue')}><Plus size={17} />New issue</button> : null}
        </div>
        {!workspaceId ? <div className="welcome-empty"><span className="empty-icon"><LayoutGrid size={32} /></span><h2>A fresh space for great work.</h2><p>Create your first workspace. Then bring in your projects and the people who make them happen.</p><button className="primary" onClick={() => open('workspace')}><Plus size={17} />Create workspace</button></div>
        : view === 'team' ? <>
          <div className="section-heading"><h2>Workspace members <span className="pill">{members.length}</span></h2><span>Roles keep responsibilities clear.</span></div>
          <div className="table-wrap"><table><thead><tr><th>MEMBER</th><th>EMAIL</th><th>ROLE</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{members.map(member => <tr key={member.userId}><td><span className="member-cell"><span className="avatar">{initials(member.user.name)}</span><strong>{member.user.name}{member.userId === user.id && <small> (you)</small>}</strong></span></td><td>{member.user.email}</td><td><span className="role-badge">{member.role.toLowerCase()}</span></td><td>{canManage && member.role !== 'OWNER' && (role === 'OWNER' || member.role !== 'ADMIN') && <button className="icon-button danger" aria-label={'Remove ' + member.user.name} onClick={() => void removeMember(member)}><Trash2 size={16} /></button>}</td></tr>)}</tbody></table></div>
          <p className="helper">Members need an existing account. Use “Add member” to update a role. Viewers have read-only access.</p>
          {canManage && <Invitations key={workspaceId} workspaceId={workspaceId} owner={role === 'OWNER'} />}
        </> : !projectId ? <div className="welcome-empty"><span className="empty-icon"><FolderKanban size={32} /></span><h2>Start with a project.</h2><p>Give your work a home, then break it down into clear, achievable issues.</p>{canManage ? <button className="primary" onClick={() => open('project')}><Plus size={17} />Create project</button> : <p>Ask an owner or admin to create a project.</p>}</div>
        : <>
          <div className="report-actions"><span>Export matching issues</span><button className="secondary" disabled={!!exporting || loading} onClick={() => void exportReport('pdf')}>{exporting === 'pdf' && <LoaderCircle size={16} className="spin" />}Export PDF</button><button className="secondary" disabled={!!exporting || loading} onClick={() => void exportReport('csv')}>{exporting === 'csv' && <LoaderCircle size={16} className="spin" />}Export CSV</button></div>
          {view === 'overview' && <>
            <div className="project-context"><span className="project-badge">{project?.key}</span><select aria-label="Overview project" value={projectId} onChange={e => setProjectId(e.target.value)}>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select><ChevronDown size={15} /><span>Project overview</span></div>
            <div className="stats-grid">{[
              { label: 'Total issues', value: issues.length, note: 'Every step accounted for', icon: <LayoutGrid size={20} />, cls: 'neutral' },
              { label: 'In progress', value: active, note: 'Ideas turning into action', icon: <CircleDot size={20} />, cls: 'purple' },
              { label: 'Completed', value: done, note: 'A little closer to the goal', icon: <CheckCheck size={20} />, cls: 'green' },
              { label: 'Needs attention', value: urgent, note: 'Open issues marked urgent', icon: <Activity size={20} />, cls: 'orange' },
            ].map(s => <div className="stat-card" key={s.label}><div><span>{s.label}</span><span className={'stat-icon ' + s.cls}>{s.icon}</span></div><strong>{s.value}</strong><p>{s.note}</p></div>)}</div>
            <div className="overview-grid"><section className="progress-panel"><div className="section-heading"><h2>Project momentum</h2><span className="subtle-tag">LIVE OVERVIEW</span></div><div className="progress-body"><div className="progress-ring" style={{ background: 'conic-gradient(#7761e9 ' + progress + '%, #ecebf3 0)' }}><div><strong>{progress}<small>%</small></strong><span>completed</span></div></div><div className="progress-legend">{statuses.map(s => <div key={s}><span className={'status-dot ' + s.toLowerCase()} /><span>{statusName[s]}</span><strong>{issues.filter(i => i.status === s).length}</strong></div>)}</div></div></section><section className="focus-panel"><span className="focus-spark">✳</span><span className="eyebrow">A LITTLE FOCUS GOES A LONG WAY</span><h2>{active ? 'Keep the good work moving.' : 'Your next move starts here.'}</h2><p>{active ? active + ' issues are in motion. Clear a blocker, leave a comment, or take one across the finish line.' : 'Turn a big idea into a small next step. Your first issue is a great place to begin.'}</p><button className="light-button" onClick={() => setView('board')}>Open issue board <FolderKanban size={16} /></button></section></div>
          </>}
          <div className="section-heading issue-section-heading"><h2>{view === 'overview' ? 'Project issues' : 'All issues'} <span className="pill">{filtered.length}</span></h2><div className="layout-toggle"><button aria-label="Board view" aria-pressed={layout === 'board'} className={layout === 'board' ? 'selected' : ''} onClick={() => setLayout('board')}><LayoutGrid size={16} />Board</button><button aria-label="List view" aria-pressed={layout === 'list'} className={layout === 'list' ? 'selected' : ''} onClick={() => setLayout('list')}><List size={17} />List</button></div></div>
          <div className="toolbar"><label className="search-field"><Search size={17} /><input aria-label="Search issues" placeholder="Search issues or ID…" value={search} onChange={e => setSearch(e.target.value)} /></label><label className="filter-select"><SlidersHorizontal size={16} /><select aria-label="Filter by priority" value={priority} onChange={e => setPriority(e.target.value)}><option value="">All priorities</option>{priorities.map(p => <option key={p} value={p}>{p[0] + p.slice(1).toLowerCase()}</option>)}</select><ChevronDown size={14} /></label><button className={'secondary my-issues ' + (mine ? 'toggled' : '')} aria-pressed={mine} onClick={() => setMine(!mine)}><Users size={16} />Assigned to me</button><span className="toolbar-count">{filtered.length} issues</span></div>
          {loading ? <div className="loading"><LoaderCircle className="spin" size={22} /> Loading your workspace…</div> : layout === 'board' ? <div className="kanban">{statuses.map(s => <section className="kanban-column" key={s} onDragOver={e => { if (canWrite) e.preventDefault(); }} onDrop={e => { e.preventDefault(); const issue = issues.find(x => x.id === e.dataTransfer.getData('text/plain')); if (issue) void moveIssue(issue, s); }}><div className="column-heading"><span className={'status-icon ' + s.toLowerCase()}>{statusIcon(s)}</span><h3>{statusName[s]}</h3><span>{filtered.filter(x => x.status === s).length}</span></div><div className="column-cards">{filtered.filter(x => x.status === s).map(card)}{!filtered.some(x => x.status === s) && <div className="column-empty">{search || priority || mine ? 'No matching issues' : 'Room for what’s next'}</div>}</div></section>)}</div> : <div className="table-wrap"><table className="issue-table"><thead><tr><th>ISSUE</th><th>STATUS</th><th>PRIORITY</th><th>ASSIGNEE</th></tr></thead><tbody>{filtered.map(issue => <tr key={issue.id}><td><button className="issue-link" onClick={() => setSelected(issue)}><span className="issue-key">{project?.key}-{issue.number}</span>{issue.title}</button></td><td><span className={'status-label ' + issue.status.toLowerCase()}>{statusIcon(issue.status)}{statusName[issue.status]}</span></td><td><span className={'priority ' + issue.priority.toLowerCase()}>{issue.priority.toLowerCase()}</span></td><td>{issue.assignee?.name || 'Unassigned'}</td></tr>)}</tbody></table>{!filtered.length && <div className="column-empty">No issues match your filters.</div>}</div>}
          <div className="board-footer"><span>{canWrite ? 'Drag an issue between columns, or open it to change its status.' : 'You have read-only access to this workspace.'}</span><span>Built for a little more clarity.</span></div>
        </>}
        <footer className="page-footer"><span>IssueTrack</span><span>Make progress visible.</span></footer>
      </div>
    </>}</main>
    {notice && <div className="toast" role="status"><Check size={17} />{notice}</div>}
    {dialog && <Modal title={dialog === 'workspace' ? 'Create a workspace' : dialog === 'project' ? 'Create a project' : dialog === 'member' ? 'Add or update a member' : 'Create an issue'} close={() => { if (!busy) setDialog(null); }}><form onSubmit={create} className="dialog-form">
      {(dialog === 'workspace' || dialog === 'project') && <label>Name<input name="name" autoFocus required minLength={2} maxLength={dialog === 'workspace' ? 80 : 100} placeholder={dialog === 'workspace' ? 'e.g. Acme Studio' : 'e.g. Customer platform'} /></label>}
      {dialog === 'project' && <><label>Project key<input name="key" placeholder="e.g. WEB" pattern="[A-Z][A-Z0-9]{1,7}" title="2–8 uppercase letters or digits, starting with a letter" required minLength={2} maxLength={8} onInput={e => { e.currentTarget.value = e.currentTarget.value.toUpperCase(); }} /></label><label>Description<textarea name="description" maxLength={2000} placeholder="What are we building?" /></label></>}
      {dialog === 'issue' && <><label>Issue title<input name="title" autoFocus required maxLength={200} placeholder="What needs to happen?" /></label><label>Description<textarea name="description" maxLength={10000} rows={4} placeholder="Add the context your team needs…" /></label><div className="form-row"><label>Status<select aria-label="Status" name="status" defaultValue="TODO">{statuses.map(s => <option key={s} value={s}>{statusName[s]}</option>)}</select></label><label>Priority<select aria-label="Priority" name="priority" defaultValue="MEDIUM">{priorities.map(p => <option key={p} value={p}>{p}</option>)}</select></label></div><label>Assignee<select aria-label="Assignee" name="assigneeId"><option value="">Unassigned</option>{members.map(m => <option key={m.userId} value={m.userId}>{m.user.name}</option>)}</select></label></>}
      {dialog === 'member' && <><p className="helper">Enter an existing account’s email. An existing member’s role will be updated.</p><label>Email<input name="email" type="email" required maxLength={254} autoFocus placeholder="teammate@company.com" /></label><label>Role<select aria-label="Role" name="role" defaultValue="MEMBER"><option value="MEMBER">Member — create and update issues</option><option value="VIEWER">Viewer — read only</option>{role === 'OWNER' && <option value="ADMIN">Admin — manage projects and members</option>}</select></label></>}
      {formError && <p className="form-error" role="alert">{formError}</p>}<div className="dialog-actions"><button type="button" className="secondary" onClick={() => setDialog(null)} disabled={busy}>Cancel</button><button className="primary" disabled={busy}>{busy && <LoaderCircle size={16} className="spin" />}{dialog === 'member' ? 'Save member' : 'Create ' + dialog}</button></div>
    </form></Modal>}
    {selected && project && <IssueDetail key={selected.id} issue={selected} project={project} members={members} canWrite={canWrite} canManage={canManage} close={() => setSelected(null)} refresh={refreshIssues} onError={setError} />}
  </div>;
}
