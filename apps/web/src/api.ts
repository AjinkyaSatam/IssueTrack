const base = (import.meta as ImportMeta & { env: Record<string, string> }).env.VITE_API_URL?.replace(/\/$/, '') || '/api';
let token: string | null = null;
export function setToken(value: string | null) { token = value; }
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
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
    if (response.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('session-expired'));
    throw new Error(Array.isArray(data.message) ? data.message.join(' ') : data.message || 'The request could not be completed.');
  }
  return data as T;
}
