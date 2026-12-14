import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

// Local demo fixtures only. Re-running preserves existing demo edits.
const base = 'http://127.0.0.1:3001/api';
const file = new URL('../.demo-credentials.json', import.meta.url);
const fresh = !existsSync(file);
const demo = fresh ? {
  accounts: [
    { name: 'Demo Owner', email: 'demo-' + randomBytes(3).toString('hex') + '@example.test', password: 'Demo-' + randomBytes(9).toString('base64url') },
    { name: 'Asha Demo', email: 'asha-' + randomBytes(3).toString('hex') + '@example.test', password: 'Demo-' + randomBytes(9).toString('base64url') },
    { name: 'Sam Demo', email: 'sam-' + randomBytes(3).toString('hex') + '@example.test', password: 'Demo-' + randomBytes(9).toString('base64url') },
  ],
} : JSON.parse(readFileSync(file, 'utf8'));
if (fresh) writeFileSync(file, JSON.stringify(demo, null, 2));
async function api(path, method = 'GET', body, token) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(method + ' ' + path + ': ' + JSON.stringify(result.message));
  return result;
}
let ready = false;
for (let i = 0; i < 30; i++) {
  try { await api('/health'); ready = true; break; } catch { await new Promise(resolve => setTimeout(resolve, 2000)); }
}
if (!ready) throw new Error('Start the local API and PostgreSQL before creating demo data.');
const accounts = [];
for (const account of demo.accounts) {
  let auth;
  try { auth = await api('/auth/login', 'POST', { email: account.email, password: account.password }); }
  catch { auth = await api('/auth/register', 'POST', account); }
  accounts.push(auth);
}
const owner = accounts[0];
const call = (path, method, body) => api(path, method, body, owner.token);
const workspaces = await call('/workspaces');
const workspace = workspaces.find(w => w.id === demo.workspaceId || w.name === 'IssueTrack Demo') || await call('/workspaces', 'POST', { name: 'IssueTrack Demo' });
demo.workspaceId = workspace.id;
writeFileSync(file, JSON.stringify(demo, null, 2));
if (!demo.seeded) {
  await call('/workspaces/' + workspace.id + '/members', 'POST', { email: demo.accounts[1].email, role: 'MEMBER' });
  await call('/workspaces/' + workspace.id + '/members', 'POST', { email: demo.accounts[2].email, role: 'VIEWER' });
  const specs = [
    { name: 'Website launch', key: 'WEB', description: 'A clear path from idea to launch. Explore priorities, assignments, and team discussion.', issues: [
      ['Plan the next release', 'BACKLOG', 'MEDIUM', 0],
      ['Explore customer feedback', 'BACKLOG', 'LOW', 1],
      ['Design the onboarding flow', 'TODO', 'HIGH', 1],
      ['Write the launch checklist', 'TODO', 'MEDIUM', 0],
      ['Fix the mobile navigation', 'IN_PROGRESS', 'URGENT', 1],
      ['Review accessibility', 'IN_PROGRESS', 'HIGH', 0],
      ['Set up project structure', 'DONE', 'MEDIUM', 0],
      ['Create the design system', 'DONE', 'LOW', 1],
    ] },
    { name: 'Mobile companion', key: 'MOB', description: 'A second project to try project switching.', issues: [
      ['Sketch the mobile dashboard', 'TODO', 'MEDIUM', 1],
      ['Research offline workflows', 'BACKLOG', 'LOW', 0],
    ] },
  ];
  for (const spec of specs) {
    const projects = await call('/workspaces/' + workspace.id + '/projects');
    const project = projects.find(p => p.key === spec.key) || await call('/workspaces/' + workspace.id + '/projects', 'POST', { name: spec.name, key: spec.key, description: spec.description });
    const existing = await call('/projects/' + project.id + '/issues');
    for (const [title, status, priority, assignee] of spec.issues) {
      if (existing.some(i => i.title === title)) continue;
      const issue = await call('/projects/' + project.id + '/issues', 'POST', {
        title, status, priority, assigneeId: accounts[assignee].user.id,
        description: 'Sample issue for the live demo. Open this issue to edit the status, priority, description, or assignee. Add a comment to share context with the team.',
      });
      if (status === 'IN_PROGRESS') {
        await api('/issues/' + issue.id + '/comments', 'POST', { body: 'I have started working on this. The first update is ready for review.' }, accounts[1].token);
        await call('/issues/' + issue.id + '/comments', 'POST', { body: 'Thanks! Let us review the details and move this forward.' });
      }
    }
  }
  demo.seeded = true;
  writeFileSync(file, JSON.stringify(demo, null, 2));
}
const projects = await call('/workspaces/' + workspace.id + '/projects');
const counts = await Promise.all(projects.map(async p => ({ project: p.name, issues: (await call('/projects/' + p.id + '/issues')).length })));
console.log(JSON.stringify({ url: 'http://127.0.0.1:5173', email: demo.accounts[0].email, password: demo.accounts[0].password, workspace: workspace.name, projects: counts }, null, 2));
