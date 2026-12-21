// @vitest-environment jsdom
import { act, createElement, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Counts } from '../game/distribution';
import { loadRounds, saveRounds, STORAGE_KEYS, type CompletedRound, type StoredRound } from '../storage';
import { useRoundScores } from './useRoundScores';

const online = vi.hoisted(() => ({
  canSubmitScores: vi.fn(),
  fetchCounts: vi.fn(),
  syncPendingRounds: vi.fn(),
}));

vi.mock('../online/scores', () => online);

interface Snapshot {
  scores: { status: 'loading' | 'error' | 'ready'; counts?: Counts };
  mine: number | null;
}

const DAY = '2026-10-21';

function Probe({ completed, active, date = DAY }: { completed: CompletedRound | null; active: boolean; date?: string }) {
  const { scores, mine, pending, retry } = useRoundScores(date, completed, active);
  return createElement('div', null,
    createElement('output', { 'data-pending': String(pending) }, JSON.stringify({ scores, mine })),
    createElement('button', { onClick: retry }, 'Retry'),
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

let host: HTMLDivElement;
let root: Root;
let mounted = false;

function snapshot(): Snapshot {
  return JSON.parse(host.querySelector('output')!.textContent!);
}

/** True while the day's latest round is recorded on this device but not yet sent. */
function pending(): boolean {
  return host.querySelector('output')!.getAttribute('data-pending') === 'true';
}

async function render(completed: CompletedRound | null, active: boolean, strict = false) {
  await act(async () => {
    const probe = createElement(Probe, { completed, active });
    root.render(strict ? createElement(StrictMode, null, probe) : probe);
  });
}

async function retry() {
  await act(async () => {
    host.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // Node's experimental localStorage can shadow jsdom's Storage implementation.
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  });
  saveRounds([]);
  vi.resetAllMocks();
  online.canSubmitScores.mockReturnValue(false);
  online.fetchCounts.mockResolvedValue({});
  online.syncPendingRounds.mockImplementation(async () => {
    const rounds = loadRounds().map((round) => ({ ...round, sent: true }));
    saveRounds(rounds);
    return rounds;
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  mounted = true;
});

afterEach(async () => {
  if (mounted) await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('completed-round recording', () => {
  it('records one UUID once despite StrictMode, copied props, retries and reopening Stats', async () => {
    const completed = { id: 'round-one', date: DAY, score: 2350 };
    await render(completed, false, true);
    expect(loadRounds()).toEqual([{ ...completed, sent: false }]);

    await render({ ...completed }, true, true);
    await retry();
    await render({ ...completed }, false, true);
    await render({ ...completed }, true, true);
    expect(loadRounds()).toEqual([{ ...completed, sent: false }]);
    expect(snapshot().mine).toBeNull();
  });

  it('keeps separate rounds with equal scores rather than deduplicating a day or score', async () => {
    await render({ id: 'same-day-one', date: DAY, score: 0 }, false);
    await render({ id: 'same-day-two', date: DAY, score: 0 }, false);
    expect(loadRounds()).toEqual([
      { id: 'same-day-one', date: DAY, score: 0, sent: false },
      { id: 'same-day-two', date: DAY, score: 0, sent: false },
    ]);
    expect(online.fetchCounts).not.toHaveBeenCalled();
  });

  it('writes nothing before App supplies a completed round, and saves only its ID and final score', async () => {
    await render(null, true);
    expect(loadRounds()).toEqual([]);
    expect(snapshot()).toEqual({ scores: { status: 'ready', counts: {} }, mine: null });

    await render({ id: 'finished', date: DAY, score: 7000 }, false);
    expect(loadRounds()).toEqual([{ id: 'finished', date: DAY, score: 7000, sent: false }]);
    expect(online.canSubmitScores).toHaveBeenCalled();
  });
});

describe('real score loading and outbox recovery', () => {
  it('recovers a persisted pending round while closed, then fetches its distribution when Stats opens', async () => {
    const previous: StoredRound[] = [
      { id: 'previous', date: DAY, score: 400, sent: true },
      { id: 'offline-round', date: DAY, score: 3100, sent: false },
    ];
    saveRounds(previous);
    online.canSubmitScores.mockReturnValue(true);
    online.fetchCounts.mockResolvedValue({ 400: 1, 3100: 1 });

    await render(null, false);
    expect(loadRounds().every((round) => round.sent)).toBe(true);
    expect(snapshot().mine).toBe(3100);
    expect(online.fetchCounts).not.toHaveBeenCalled();

    await render(null, true);
    expect(snapshot()).toEqual({ scores: { status: 'ready', counts: { 400: 1, 3100: 1 } }, mine: 3100 });
    expect(loadRounds()).toHaveLength(2);
  });

  it('shows the chart and the You marker when the outbox leaves an old round unsent', async () => {
    const stale: StoredRound = { id: 'stale', date: '2026-09-01', score: 900, sent: false };
    const completed = { id: 'today', date: DAY, score: 2600 };
    saveRounds([stale]);
    online.canSubmitScores.mockReturnValue(true);
    online.syncPendingRounds.mockImplementation(async () => {
      const rounds = loadRounds().map((round) => (round.id === stale.id ? round : { ...round, sent: true }));
      saveRounds(rounds);
      return rounds;
    });
    online.fetchCounts.mockResolvedValue({ 2600: 1 });

    await render(completed, true);
    expect(snapshot()).toEqual({ scores: { status: 'ready', counts: { 2600: 1 } }, mine: 2600 });
    expect(loadRounds()).toEqual([stale, { ...completed, sent: true }]);
  });

  it("compares with the day's own distribution, never another day's round", async () => {
    saveRounds([{ id: 'yesterday', date: '2026-10-20', score: 6000, sent: true }]);
    online.fetchCounts.mockResolvedValue({ 1200: 3 });
    await render(null, true);
    expect(online.fetchCounts).toHaveBeenCalledWith(DAY);
    expect(snapshot()).toEqual({ scores: { status: 'ready', counts: { 1200: 3 } }, mine: null });
  });

  it('shows the distribution when the upload fails, keeps the round pending and sends it on retry', async () => {
    online.canSubmitScores.mockReturnValue(true);
    online.syncPendingRounds.mockRejectedValueOnce(new Error('Sign-in blocked'));
    online.fetchCounts.mockResolvedValue({ 2100: 1 });
    const completed = { id: 'unsent', date: DAY, score: 2100 };

    await render(completed, true);
    expect(snapshot()).toEqual({ scores: { status: 'ready', counts: { 2100: 1 } }, mine: null });
    expect(pending()).toBe(true);
    expect(loadRounds()).toEqual([{ ...completed, sent: false }]);

    await retry();
    expect(snapshot()).toEqual({ scores: { status: 'ready', counts: { 2100: 1 } }, mine: 2100 });
    expect(pending()).toBe(false);
    expect(loadRounds()).toEqual([{ ...completed, sent: true }]);
  });

  it('reports nothing pending for a player who has not finished the day', async () => {
    online.canSubmitScores.mockReturnValue(true);
    online.fetchCounts.mockResolvedValue({ 2100: 1 });

    await render(null, true);
    expect(snapshot()).toEqual({ scores: { status: 'ready', counts: { 2100: 1 } }, mine: null });
    expect(pending()).toBe(false);
  });

  it('reports nothing pending where uploads are off, so a preview does not offer a Retry that cannot send', async () => {
    online.fetchCounts.mockResolvedValue({ 2100: 1 });
    const completed = { id: 'preview-round', date: DAY, score: 2100 };

    await render(completed, true);
    expect(snapshot()).toEqual({ scores: { status: 'ready', counts: { 2100: 1 } }, mine: null });
    expect(pending()).toBe(false);
    expect(loadRounds()).toEqual([{ ...completed, sent: false }]);
    expect(online.syncPendingRounds).not.toHaveBeenCalled();
  });

  it('shows the error state when the upload and the distribution read both fail', async () => {
    online.canSubmitScores.mockReturnValue(true);
    online.syncPendingRounds.mockRejectedValueOnce(new Error('Offline'));
    online.fetchCounts.mockRejectedValueOnce(new Error('Offline'));
    const completed = { id: 'offline', date: DAY, score: 2100 };

    await render(completed, true);
    expect(snapshot()).toEqual({ scores: { status: 'error' }, mine: null });
    expect(loadRounds()).toEqual([{ ...completed, sent: false }]);
  });

  it('handles a failed distribution read and retries on browser reconnection', async () => {
    const recovered = deferred<Counts>();
    online.fetchCounts.mockRejectedValueOnce(new Error('Read failed')).mockReturnValueOnce(recovered.promise);
    await render(null, true);
    expect(snapshot().scores.status).toBe('error');

    await act(async () => window.dispatchEvent(new Event('online')));
    expect(snapshot().scores.status).toBe('loading');
    await act(async () => recovered.resolve({ 1800: 2 }));
    expect(snapshot()).toEqual({ scores: { status: 'ready', counts: { 1800: 2 } }, mine: null });
    expect(loadRounds()).toEqual([]);
  });

  it('reloads persisted scores from another tab without reposting an already recorded round', async () => {
    const completed = { id: 'this-tab', date: DAY, score: 1000 };
    saveRounds([{ ...completed, sent: true }]);
    await render(completed, true);
    saveRounds([{ ...completed, sent: true }, { id: 'other-tab', date: DAY, score: 3200, sent: true }]);
    online.fetchCounts.mockResolvedValue({ 1000: 1, 3200: 1 });

    await act(async () => window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEYS.rounds })));
    expect(snapshot()).toEqual({ scores: { status: 'ready', counts: { 1000: 1, 3200: 1 } }, mine: 3200 });
    expect(loadRounds()).toHaveLength(2);
    expect(online.syncPendingRounds).not.toHaveBeenCalled();
  });

  it("ignores another tab's writes to other saved data", async () => {
    await render(null, true);
    expect(online.fetchCounts).toHaveBeenCalledTimes(1);

    await act(async () => window.dispatchEvent(new StorageEvent('storage', { key: 'probe.other-data' })));
    expect(online.fetchCounts).toHaveBeenCalledTimes(1);

    await act(async () => window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEYS.rounds })));
    expect(online.fetchCounts).toHaveBeenCalledTimes(2);

    // A cleared store reports no key.
    await act(async () => window.dispatchEvent(new StorageEvent('storage', { key: null })));
    expect(online.fetchCounts).toHaveBeenCalledTimes(3);
  });
});

describe('async cleanup', () => {
  it('ignores an earlier count response after a new request has completed', async () => {
    const earlier = deferred<Counts>();
    online.fetchCounts.mockReturnValueOnce(earlier.promise).mockResolvedValueOnce({ 2000: 2 });
    await render(null, true);
    expect(snapshot().scores.status).toBe('loading');
    await retry();
    expect(snapshot().scores).toEqual({ status: 'ready', counts: { 2000: 2 } });

    await act(async () => earlier.resolve({ 0: 1 }));
    expect(snapshot().scores).toEqual({ status: 'ready', counts: { 2000: 2 } });
  });

  it('does not fetch or replace the latest score when an old outbox request finishes after closing', async () => {
    const pending = deferred<StoredRound[]>();
    online.canSubmitScores.mockReturnValue(true);
    online.syncPendingRounds.mockReturnValueOnce(pending.promise);
    await render({ id: 'pending-old', date: DAY, score: 700 }, true);
    online.canSubmitScores.mockReturnValue(false);
    await render({ id: 'new-round', date: DAY, score: 2400 }, false);

    await act(async () => pending.resolve([{ id: 'pending-old', date: DAY, score: 700, sent: true }]));
    expect(online.fetchCounts).not.toHaveBeenCalled();
    expect(snapshot().mine).toBeNull();
    expect(loadRounds().map((round) => round.id)).toEqual(['pending-old', 'new-round']);
  });

  it('removes retry listeners on unmount and ignores a late response', async () => {
    const pending = deferred<Counts>();
    online.fetchCounts.mockReturnValueOnce(pending.promise);
    await render(null, true);
    await act(async () => root.unmount());
    mounted = false;
    await act(async () => {
      pending.resolve({ 7000: 1 });
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('storage'));
    });
    expect(host.textContent).toBe('');
    expect(online.fetchCounts).toHaveBeenCalledTimes(1);
    expect(loadRounds()).toEqual([]);
  });
});
