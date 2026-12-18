const base = (import.meta as ImportMeta & { env: Record<string, string> }).env.VITE_API_URL?.replace(/\/$/, '') || '/api';
let token: string | null = null;
const sessionKey = 'issuetrack.session';
try { token = sessionStorage.getItem(sessionKey); } catch { /* Storage is disabled. */ }
export function hasSession() { return Boolean(token); }
export function setToken(value: string | null) {
  token = value;
  try {
    if (value) sessionStorage.setItem(sessionKey, value);
    else sessionStorage.removeItem(sessionKey);
  } catch { /* Keep the current page usable when storage is disabled. */ }
}
function expireSession(requestToken: string | null) {
  if (requestToken && requestToken === token) {
    setToken(null);
    window.dispatchEvent(new Event('session-expired'));
  }
}
export async function downloadReport(path: string, filename: string) {
  const requestToken = token;
  let response: Response;
  try { response = await fetch(base + path, { headers: token ? { Authorization: 'Bearer ' + token } : {} }); }
  catch { throw new Error('Cannot reach IssueTrack. Check that the API is running.'); }
  if (!response.ok) {
    if (response.status === 401) expireSession(requestToken);
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || 'Could not export this report.');
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const requestToken = token;
  let response: Response;
  try {
    response = await fetch(base + path, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch { throw new Error('Cannot reach IssueTrack. Check that the API is running.'); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && (path === '/auth/me' || !path.startsWith('/auth/'))) expireSession(requestToken);
    throw new Error(Array.isArray(data.message) ? data.message.join(' ') : data.message || 'The request could not be completed.');
  }
  return data as T;
}
