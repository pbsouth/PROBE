import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '../game/schedule';
import { loadRounds, saveRounds } from '../storage';
import { commit, DOCUMENTS, readDocument, RemoteError, signIn } from './firebase';
import { canSubmitScores, distributionPath, fetchCounts, submitRound, syncPendingRounds } from './scores';

vi.mock('./firebase', () => ({
  DOCUMENTS: 'projects/test-project/databases/(default)/documents',
  commit: vi.fn(),
  readDocument: vi.fn(),
  signIn: vi.fn(),
  RemoteError: class RemoteError extends Error {
    constructor(readonly status: number, readonly code: string) {
      super(`${status} ${code}`);
    }
  },
}));

const commitMock = vi.mocked(commit);
const readMock = vi.mocked(readDocument);
const signInMock = vi.mocked(signIn);
const player = { uid: 'anonymous-player', idToken: 'test-token', expires: 9999999999999 };
const DAY = '2026-10-21';
/** Noon in New York on DAY: the device's UTC date is DAY too. */
const NOON = new Date('2026-10-21T16:00:00Z');
const DISTRIBUTION = distributionPath(DAY);
const round = { id: 'round_123-abc', date: DAY, score: 4200 };
const receipt = (uid: string = player.uid, score: number = round.score, date: string = DAY) => ({
  fields: { uid: { stringValue: uid }, date: { stringValue: date }, score: { integerValue: String(score) } },
});

/** The receipt's round ID in each batch sent so far, in order. */
function sentIds(): string[] {
  return commitMock.mock.calls.map((call) => (call[1][0] as { update: { name: string } }).update.name.split('/').at(-1)!);
}

/** Answers like `writableDate` in firestore.rules: a date outside the server's window is refused. */
function refuseOutsideWindow(serverDay: string = DAY): void {
  commitMock.mockImplementation(async (_token, writes) => {
    const date = (writes[0] as { update: { fields: { date: { stringValue: string } } } }).update.fields.date.stringValue;
    if (date < addDays(serverDay, -30) || date > addDays(serverDay, 1)) throw new RemoteError(403, 'PERMISSION_DENIED');
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.setSystemTime(NOON);
  const saved = new Map<string, string>();
  vi.stubGlobal('window', { localStorage: {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => { saved.set(key, value); },
  } });
  saveRounds([]);
  signInMock.mockResolvedValue(player);
  commitMock.mockResolvedValue(undefined);
  readMock.mockResolvedValue(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('fetchCounts', () => {
  it('returns an empty population when no distribution has been recorded', async () => {
    await expect(fetchCounts(DAY)).resolves.toEqual({});
    expect(readMock).toHaveBeenCalledWith(DISTRIBUTION);
    expect(signInMock).not.toHaveBeenCalled();
  });

  it('reads only bounded exact scores with positive safe integer counts', async () => {
    readMock.mockResolvedValue({
      fields: {
        s0: { integerValue: '1' },
        s499: { integerValue: '7' },
        s7000: { integerValue: '2' },
        s1: { integerValue: '0' },
        s2: { integerValue: '-1' },
        s3: { integerValue: '1.5' },
        s4: { stringValue: '20' },
        s5: { integerValue: 'not-a-number' },
        s6: { integerValue: '9007199254740992' },
        s7: { integerValue: 'Infinity' },
        s0420: { integerValue: '10' },
        s7001: { integerValue: '10' },
        s10000: { integerValue: '10' },
        's-1': { integerValue: '10' },
        lastRoundId: { stringValue: 'round-one' },
      },
    });
    await expect(fetchCounts(DAY)).resolves.toEqual({ 0: 1, 499: 7, 7000: 2 });
  });

  it('does not replace an unavailable shared population with invented counts', async () => {
    const failure = new TypeError('Network unavailable');
    readMock.mockRejectedValue(failure);
    await expect(fetchCounts(DAY)).rejects.toBe(failure);
  });
});

describe('submitRound', () => {
  it('atomically creates one private receipt and increments only its exact score', async () => {
    await submitRound(round);
    expect(commitMock).toHaveBeenCalledExactlyOnceWith(player.idToken, [
      {
        update: {
          name: `${DOCUMENTS}/roundReceipts/${round.id}`,
          fields: { uid: { stringValue: player.uid }, date: { stringValue: DAY }, score: { integerValue: '4200' } },
        },
        currentDocument: { exists: false },
      },
      {
        update: {
          name: `${DOCUMENTS}/${DISTRIBUTION}`,
          fields: { lastRoundId: { stringValue: round.id } },
        },
        updateMask: { fieldPaths: ['lastRoundId'] },
        updateTransforms: [{ fieldPath: 's4200', increment: { integerValue: '1' } }],
      },
    ]);
    expect(readMock).not.toHaveBeenCalled();
  });

  it.each([0, 7000])('submits the valid boundary score %i', async (score) => {
    await expect(submitRound({ ...round, score })).resolves.toBeUndefined();
    expect(commitMock.mock.calls[0]?.[1][1]).toMatchObject({
      updateTransforms: [{ fieldPath: `s${score}`, increment: { integerValue: '1' } }],
    });
  });

  it.each([
    { ...round, score: -1 },
    { ...round, score: 7001 },
    { ...round, score: 3.5 },
    { ...round, score: NaN },
    { ...round, score: Infinity },
    { ...round, id: '' },
    { ...round, id: '../other-document' },
    { ...round, id: 'round with spaces' },
    { ...round, id: 'a'.repeat(81) },
    { ...round, date: '' },
    { ...round, date: '2026-02-30' },
    { ...round, date: 'round-v1' },
  ])('rejects an invalid round before signing in: %j', async (invalid) => {
    await expect(submitRound(invalid)).rejects.toThrow('Invalid round');
    expect(signInMock).not.toHaveBeenCalled();
    expect(commitMock).not.toHaveBeenCalled();
  });

  it.each([400, 403, 409])('settles a refused retry only after confirming its own receipt (%i)', async (status) => {
    commitMock.mockRejectedValue(new RemoteError(status, 'REFUSED'));
    readMock.mockResolvedValue(receipt());
    await expect(submitRound(round)).resolves.toBeUndefined();
    expect(readMock).toHaveBeenCalledExactlyOnceWith(`roundReceipts/${round.id}`, player.idToken);
    expect(commitMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['absent', null],
    ['different player', receipt('someone-else')],
    ['different score', receipt(player.uid, 4000)],
    ['for a different date', receipt(player.uid, round.score, '2026-10-22')],
    ['missing score', { fields: { uid: { stringValue: player.uid } } }],
  ] as const)('never acknowledges a receipt that is %s', async (_description, saved) => {
    const failure = new RemoteError(403, 'PERMISSION_DENIED');
    commitMock.mockRejectedValue(failure);
    readMock.mockResolvedValue(saved);
    await expect(submitRound(round)).rejects.toBe(failure);
  });

  it.each([
    new TypeError('Connection lost'),
    new RemoteError(500, 'INTERNAL'),
    new RemoteError(429, 'RESOURCE_EXHAUSTED'),
  ])('keeps transport/server failures retryable instead of assuming a duplicate', async (failure) => {
    commitMock.mockRejectedValue(failure);
    await expect(submitRound(round)).rejects.toBe(failure);
    expect(readMock).not.toHaveBeenCalled();
  });

  it('does not acknowledge a duplicate when its receipt cannot be read', async () => {
    commitMock.mockRejectedValue(new RemoteError(409, 'ALREADY_EXISTS'));
    const failure = new TypeError('Receipt unavailable');
    readMock.mockRejectedValue(failure);
    await expect(submitRound(round)).rejects.toBe(failure);
  });
});

describe('syncPendingRounds', () => {
  it('deduplicates repeated stored round IDs before sending', async () => {
    const pending = { ...round, sent: false };
    saveRounds([pending, pending, pending]);
    await expect(syncPendingRounds()).resolves.toEqual([{ ...round, sent: true }]);
    expect(commitMock).toHaveBeenCalledTimes(1);
  });

  it('joins concurrent drains, skips sent results, and includes a round added during upload', async () => {
    const old = { id: 'old-round', date: DAY, score: 1000, sent: true };
    const first = { ...round, sent: false };
    const next = { id: 'next-round', date: DAY, score: 5000, sent: false };
    saveRounds([old, first]);
    let release!: () => void;
    commitMock.mockReturnValueOnce(new Promise<void>((resolve) => { release = resolve; }));
    const one = syncPendingRounds();
    const two = syncPendingRounds();
    expect(two).toBe(one);
    await vi.waitFor(() => expect(commitMock).toHaveBeenCalledTimes(1));
    saveRounds([...loadRounds(), next]);
    release();
    const settled = await one;
    expect(await two).toEqual(settled);
    expect(settled).toEqual([old, { ...first, sent: true }, { ...next, sent: true }]);
    expect(commitMock).toHaveBeenCalledTimes(2);
    await syncPendingRounds();
    expect(commitMock).toHaveBeenCalledTimes(2);
  });

  it('leaves a failed round pending and retries it on the next drain', async () => {
    saveRounds([{ ...round, sent: false }]);
    const failure = new TypeError('Offline');
    commitMock.mockRejectedValueOnce(failure);
    await expect(syncPendingRounds()).rejects.toBe(failure);
    expect(loadRounds()).toEqual([{ ...round, sent: false }]);
    await expect(syncPendingRounds()).resolves.toEqual([{ ...round, sent: true }]);
    expect(commitMock).toHaveBeenCalledTimes(2);
  });

  it('keeps already-uploaded rounds settled when a later outbox entry fails', async () => {
    const next = { id: 'later-round', date: DAY, score: 2000, sent: false };
    saveRounds([{ ...round, sent: false }, next]);
    commitMock.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new TypeError('Offline'));
    await expect(syncPendingRounds()).rejects.toThrow('Offline');
    expect(loadRounds()).toEqual([{ ...round, sent: true }, next]);
    await expect(syncPendingRounds()).resolves.toEqual([{ ...round, sent: true }, { ...next, sent: true }]);
    const receiptPaths = commitMock.mock.calls.map((call) => (call[1][0] as { update: { name: string } }).update.name);
    expect(receiptPaths).toEqual([
      `${DOCUMENTS}/roundReceipts/${round.id}`,
      `${DOCUMENTS}/roundReceipts/${next.id}`,
      `${DOCUMENTS}/roundReceipts/${next.id}`,
    ]);
  });

  it('marks an idempotent retry sent after the server confirms its matching receipt', async () => {
    saveRounds([{ ...round, sent: false }]);
    commitMock.mockRejectedValue(new RemoteError(409, 'ALREADY_EXISTS'));
    readMock.mockResolvedValue(receipt());
    await expect(syncPendingRounds()).resolves.toEqual([{ ...round, sent: true }]);
  });

  it('retains the outbox on a configuration/rules rejection with no matching receipt', async () => {
    saveRounds([{ ...round, sent: false }]);
    const failure = new RemoteError(403, 'PERMISSION_DENIED');
    commitMock.mockRejectedValue(failure);
    readMock.mockResolvedValue(null);
    await expect(syncPendingRounds()).rejects.toBe(failure);
    expect(loadRounds()).toEqual([{ ...round, sent: false }]);
  });

  it('retries a refused round inside the window on the next drain, ahead of later rounds', async () => {
    const next = { id: 'later-round', date: DAY, score: 2000, sent: false };
    saveRounds([{ ...round, sent: false }, next]);
    const failure = new RemoteError(403, 'PERMISSION_DENIED');
    commitMock.mockRejectedValueOnce(failure);
    await expect(syncPendingRounds()).rejects.toBe(failure);
    expect(loadRounds()).toEqual([{ ...round, sent: false }, next]);
    await expect(syncPendingRounds()).resolves.toEqual([{ ...round, sent: true }, { ...next, sent: true }]);
    expect(sentIds()).toEqual([round.id, round.id, next.id]);
  });

  it('passes over a round too old for the rules to accept, and still uploads a later one', async () => {
    const stale = { id: 'stale-round', date: addDays(DAY, -45), score: 1000, sent: false };
    const fresh = { ...round, sent: false };
    saveRounds([stale, fresh]);
    refuseOutsideWindow();
    await expect(syncPendingRounds()).resolves.toEqual([stale, { ...fresh, sent: true }]);
    expect(sentIds()).toEqual([fresh.id]);
  });

  it('keeps a passed-over round stored and unsent, and never offers it again', async () => {
    const stale = { id: 'stale-round', date: addDays(DAY, -45), score: 1000, sent: false };
    saveRounds([stale]);
    refuseOutsideWindow();
    await expect(syncPendingRounds()).resolves.toEqual([stale]);
    await expect(syncPendingRounds()).resolves.toEqual([stale]);
    expect(loadRounds()).toEqual([stale]);
    expect(signInMock).not.toHaveBeenCalled();
    expect(commitMock).not.toHaveBeenCalled();
  });

  it.each([
    ['29 days back, the oldest the outbox offers', -29, true],
    ['30 days back, the last day the rules keep open', -30, false],
    ['31 days back', -31, false],
    ['the device date itself, the newest the outbox offers', 0, true],
    ['one day ahead, the newest the rules accept', 1, false],
    ['two days ahead', 2, false],
  ] as const)('decides by the round date against the device UTC date: %s', async (_description, offset, offered) => {
    const edge = { id: 'edge-round', date: addDays(DAY, offset), score: 1000, sent: false };
    const fresh = { ...round, sent: false };
    saveRounds([edge, fresh]);
    refuseOutsideWindow();
    await expect(syncPendingRounds()).resolves.toEqual([{ ...edge, sent: offered }, { ...fresh, sent: true }]);
    expect(sentIds()).toEqual(offered ? [edge.id, fresh.id] : [fresh.id]);
  });

  it('stops a day short of the rules, so a device clock a day slow cannot jam the outbox', async () => {
    // The server is already on the next UTC date; this device still reads DAY.
    const edge = { id: 'edge-round', date: addDays(DAY, -30), score: 1000, sent: false };
    const fresh = { ...round, sent: false };
    saveRounds([edge, fresh]);
    refuseOutsideWindow(addDays(DAY, 1));
    await expect(syncPendingRounds()).resolves.toEqual([edge, { ...fresh, sent: true }]);
  });

  it('offers nothing past the device date, so a device clock a day fast cannot jam the outbox', async () => {
    // This device already reads the next UTC date; the server is still on DAY.
    vi.setSystemTime(new Date('2026-10-22T16:00:00Z'));
    const ahead = { id: 'ahead-round', date: addDays(DAY, 2), score: 1000, sent: false };
    const fresh = { id: 'fresh-round', date: addDays(DAY, 1), score: 4200, sent: false };
    saveRounds([ahead, fresh]);
    refuseOutsideWindow(DAY);
    await expect(syncPendingRounds()).resolves.toEqual([ahead, { ...fresh, sent: true }]);
    expect(sentIds()).toEqual([fresh.id]);
  });

  it('uploads a passed-over round once the device clock puts it back inside the window', async () => {
    saveRounds([{ ...round, sent: false }]);
    vi.setSystemTime(new Date('2027-03-01T16:00:00Z'));
    await expect(syncPendingRounds()).resolves.toEqual([{ ...round, sent: false }]);
    expect(commitMock).not.toHaveBeenCalled();
    vi.setSystemTime(NOON);
    await expect(syncPendingRounds()).resolves.toEqual([{ ...round, sent: true }]);
  });

  it('keeps the score pending when anonymous sign-in is unavailable', async () => {
    saveRounds([{ ...round, sent: false }]);
    const failure = new RemoteError(400, 'OPERATION_NOT_ALLOWED');
    signInMock.mockRejectedValue(failure);
    await expect(syncPendingRounds()).rejects.toBe(failure);
    expect(commitMock).not.toHaveBeenCalled();
    expect(loadRounds()).toEqual([{ ...round, sent: false }]);
  });
});

describe('canSubmitScores', () => {
  it.each(['probedaily.com', 'probe-ee546.web.app', 'probe-ee546.firebaseapp.com'])('permits production results on %s', (hostname) => {
    vi.stubEnv('PROD', true);
    vi.stubGlobal('location', { hostname });
    expect(canSubmitScores()).toBe(true);
  });

  it.each(['localhost', '127.0.0.1', 'preview.web.app', 'probe-ee546.web.app.example.com', 'probedaily.com.example.com'])('never adds preview/test scores from %s', (hostname) => {
    vi.stubEnv('PROD', true);
    vi.stubGlobal('location', { hostname });
    expect(canSubmitScores()).toBe(false);
  });

  it('never sends development results, even when using a production hostname', () => {
    vi.stubEnv('PROD', false);
    vi.stubGlobal('location', { hostname: 'probe-ee546.web.app' });
    expect(canSubmitScores()).toBe(false);
  });

  it('stays disabled outside a browser', () => {
    vi.stubEnv('PROD', true);
    vi.stubGlobal('location', undefined);
    expect(canSubmitScores()).toBe(false);
  });
});
