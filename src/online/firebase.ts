import { loadPlayer, savePlayer } from '../storage';

// Public web-app identifiers; access is constrained by firestore.rules, never by this key.
export const PROJECT_ID = 'probe-ee546';
const API_KEY = 'AIzaSyDYrh9E4nlxW18NIdlQtd8F2xohHYmvyCs';
export const DOCUMENTS = `projects/${PROJECT_ID}/databases/(default)/documents`;
const FIRESTORE = `https://firestore.googleapis.com/v1/${DOCUMENTS}`;

export class RemoteError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(`Score service: ${status} ${code}`);
  }
}

interface Session { uid: string; idToken: string; expires: number }
let session: Session | null = null;
let signingIn: Promise<Session> | null = null;

/** Bounded requests keep an unavailable score service from stalling the interface. */
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(12_000) });
  const body = await response.json().catch((error: unknown) => {
    // Proxies and outages can return text. Keep the HTTP status for retry handling.
    if (response.ok) throw error;
    return null;
  });
  if (!response.ok) throw new RemoteError(response.status, body?.error?.status ?? body?.error?.message ?? 'UNAVAILABLE');
  return body as T;
}

function remember(uid: string, idToken: string, refreshToken: string, expiresIn: string): Session {
  savePlayer({ uid, refreshToken });
  session = { uid, idToken, expires: Date.now() + Number(expiresIn) * 1000 };
  return session;
}

async function authenticate(): Promise<Session> {
  const saved = loadPlayer();
  if (saved) {
    try {
      const data = await request<{ user_id: string; id_token: string; refresh_token: string; expires_in: string }>(
        `https://securetoken.googleapis.com/v1/token?key=${API_KEY}`,
        { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: saved.refreshToken }) },
      );
      return remember(data.user_id, data.id_token, data.refresh_token, data.expires_in);
    } catch (error) {
      if (!(error instanceof RemoteError) || error.status !== 400) throw error;
      savePlayer(null);
    }
  }
  const data = await request<{ localId: string; idToken: string; refreshToken: string; expiresIn: string }>(
    `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${API_KEY}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }) },
  );
  return remember(data.localId, data.idToken, data.refreshToken, data.expiresIn);
}

export function signIn(): Promise<Session> {
  if (session && session.expires > Date.now() + 60_000) return Promise.resolve(session);
  if (!signingIn) signingIn = authenticate().finally(() => { signingIn = null; });
  return signingIn;
}

export interface Field { integerValue?: string; stringValue?: string }
export interface Document { fields?: Record<string, Field> }

export async function readDocument(path: string, token?: string): Promise<Document | null> {
  try {
    return await request<Document>(`${FIRESTORE}/${path}`, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
  } catch (error) {
    if (error instanceof RemoteError && error.status === 404) return null;
    throw error;
  }
}

export async function commit(token: string, writes: unknown[]): Promise<void> {
  await request(`${FIRESTORE}:commit`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ writes }) });
}
