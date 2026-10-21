import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPlayer, savePlayer } from '../storage';

const NOW = 1_800_000_000_000;
const fetchMock = vi.fn<typeof fetch>();
const credentials = { localId: 'anonymous-player', idToken: 'access-token', refreshToken: 'refresh-token', expiresIn: '3600' };
let firebase: typeof import('./firebase');

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status });
}

beforeEach(async () => {
  vi.resetModules();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  const values = new Map<string, string>();
  vi.stubGlobal('window', { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  } });
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  firebase = await import('./firebase');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('anonymous authentication', () => {
  it('joins concurrent sign-ins and caches a valid access token without persisting it', async () => {
    fetchMock.mockResolvedValue(json(credentials));
    const first = firebase.signIn();
    expect(firebase.signIn()).toBe(first);
    const session = await first;
    expect(session).toEqual({ uid: credentials.localId, idToken: credentials.idToken, expires: NOW + 3_600_000 });
    expect(await firebase.signIn()).toBe(session);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]).toEqual([
      expect.stringContaining('identitytoolkit.googleapis.com/v1/accounts:signUp?key='),
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ returnSecureToken: true }), signal: expect.any(AbortSignal) }),
    ]);
    expect(loadPlayer()).toEqual({ uid: credentials.localId, refreshToken: credentials.refreshToken });
  });

  it('refreshes a saved identity and stores the rotated refresh token', async () => {
    savePlayer({ uid: 'saved-player', refreshToken: 'saved-refresh' });
    fetchMock.mockResolvedValue(json({ user_id: 'saved-player', id_token: 'renewed-access', refresh_token: 'rotated-refresh', expires_in: '1800' }));
    await expect(firebase.signIn()).resolves.toEqual({ uid: 'saved-player', idToken: 'renewed-access', expires: NOW + 1_800_000 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain('securetoken.googleapis.com/v1/token?key=');
    expect(init?.headers).toEqual({ 'Content-Type': 'application/x-www-form-urlencoded' });
    expect(String(init?.body)).toBe('grant_type=refresh_token&refresh_token=saved-refresh');
    expect(loadPlayer()).toEqual({ uid: 'saved-player', refreshToken: 'rotated-refresh' });
  });

  it('refreshes before the cached access token expires', async () => {
    fetchMock.mockResolvedValueOnce(json(credentials)).mockResolvedValueOnce(json({
      user_id: credentials.localId, id_token: 'next-access', refresh_token: 'next-refresh', expires_in: '3600',
    }));
    await firebase.signIn();
    vi.mocked(Date.now).mockReturnValue(NOW + 3_540_000);
    await expect(firebase.signIn()).resolves.toMatchObject({ idToken: 'next-access' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('creates another anonymous session when the service rejects a saved refresh token', async () => {
    savePlayer({ uid: 'expired-player', refreshToken: 'invalid-refresh' });
    fetchMock.mockResolvedValueOnce(json({ error: { message: 'INVALID_REFRESH_TOKEN' } }, 400))
      .mockResolvedValueOnce(json(credentials));
    await expect(firebase.signIn()).resolves.toMatchObject({ uid: credentials.localId });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(loadPlayer()?.uid).toBe(credentials.localId);
  });

  it('retains a saved identity after a temporary service failure and allows another attempt', async () => {
    const player = { uid: 'saved-player', refreshToken: 'saved-refresh' };
    savePlayer(player);
    fetchMock.mockResolvedValueOnce(json({ error: { status: 'UNAVAILABLE' } }, 503))
      .mockResolvedValueOnce(json({ user_id: player.uid, id_token: 'access', refresh_token: player.refreshToken, expires_in: '3600' }));
    await expect(firebase.signIn()).rejects.toMatchObject({ status: 503, code: 'UNAVAILABLE' });
    expect(loadPlayer()).toEqual(player);
    await expect(firebase.signIn()).resolves.toMatchObject({ uid: player.uid });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('Firestore transport', () => {
  it('returns null only for a missing document', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { status: 'NOT_FOUND' } }, 404))
      .mockResolvedValueOnce(json({ fields: { s100: { integerValue: '1' } } }));
    await expect(firebase.readDocument('distributions/2026-10-21')).resolves.toBeNull();
    await expect(firebase.readDocument('roundReceipts/round-id', 'access')).resolves.toEqual({ fields: { s100: { integerValue: '1' } } });
    expect(fetchMock.mock.calls[1]?.[1]?.headers).toEqual({ Authorization: 'Bearer access' });
  });

  it('sends a bounded authenticated atomic commit', async () => {
    fetchMock.mockResolvedValue(json({ writeResults: [] }));
    const writes = [{ update: { name: 'test-document' } }];
    await expect(firebase.commit('access', writes)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      `https://firestore.googleapis.com/v1/${firebase.DOCUMENTS}:commit`,
      expect.objectContaining({
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer access' },
        body: JSON.stringify({ writes }), signal: expect.any(AbortSignal),
      }),
    );
  });

  it.each([400, 403, 409, 503])('preserves HTTP status when an error body is not JSON (%i)', async (status) => {
    fetchMock.mockResolvedValue(new Response('Service temporarily unavailable', { status }));
    await expect(firebase.commit('access', [])).rejects.toMatchObject({ status, code: 'UNAVAILABLE' });
  });

  it('recognizes a non-JSON missing-document response', async () => {
    fetchMock.mockResolvedValue(new Response('Not found', { status: 404 }));
    await expect(firebase.readDocument('roundReceipts/missing', 'access')).resolves.toBeNull();
  });

  it('rejects malformed success responses rather than accepting unreadable data', async () => {
    fetchMock.mockResolvedValue(new Response('not-json', { status: 200 }));
    await expect(firebase.readDocument('distributions/2026-10-21')).rejects.toBeInstanceOf(SyntaxError);
  });

  it('leaves network failures intact', async () => {
    const failure = new TypeError('Connection lost');
    fetchMock.mockRejectedValue(failure);
    await expect(firebase.readDocument('distributions/2026-10-21')).rejects.toBe(failure);
  });
});
