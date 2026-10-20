import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loadPlayer,
  loadRounds,
  MAX_STORED_ROUNDS,
  savePlayer,
  saveRounds,
  STORAGE_KEYS,
  type StoragePort,
  type StoredRound,
} from './storage';

function disk(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  let failReads = false;
  let failWrites = false;
  const storage: StoragePort = {
    getItem(key) {
      if (failReads) throw new Error('Storage blocked');
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      if (failWrites) throw new Error('Storage full');
      values.set(key, value);
    },
  };
  return {
    values,
    storage,
    blockReads: () => { failReads = true; },
    blockWrites: () => { failWrites = true; },
    allowWrites: () => { failWrites = false; },
  };
}

const round = (id: string, score = 1200, sent = false): StoredRound => ({ id, score, sent });

beforeEach(() => {
  saveRounds([], null);
  savePlayer(null, null);
});

afterEach(() => vi.unstubAllGlobals());

describe('completed-round storage', () => {
  it('persists independent same-day rounds, including zero and perfect scores', () => {
    const { storage, values } = disk();
    const rounds = [round('a', 0), round('b', 7000, true)];
    saveRounds(rounds, storage);
    expect(loadRounds(storage)).toEqual(rounds);
    expect(values.has('probe.round-scores.v1')).toBe(true);
    expect(values.has('probe.player.v1')).toBe(false);
  });

  it('deduplicates one round ID, preserves its score, and never downgrades its sent status', () => {
    const { storage } = disk();
    saveRounds([round('a', 1200), round('a', 1200, true), round('a', 1200), round('a', 7000)], storage);
    expect(loadRounds(storage)).toEqual([round('a', 1200, true)]);
  });

  it('keeps valid entries and strips fields that are not needed for score delivery', () => {
    const mixed: unknown[] = [
      { id: 'valid_round-1', score: 0, sent: false, guesses: ['secret'], other: 'discard' },
      { id: '550e8400-e29b-41d4-a716-446655440000', score: 7000, sent: true },
      { id: '../unsafe', score: 100, sent: false },
      { id: '', score: 100, sent: false },
      { id: 'x'.repeat(81), score: 100, sent: false },
      { id: 'bad-score', score: '100', sent: false },
      { id: 'fraction', score: 10.5, sent: false },
      { id: 'too-high', score: 7001, sent: false },
      { id: 'negative', score: -1, sent: false },
      { id: 'no-sent', score: 100 },
      { id: 'truthy-sent', score: 100, sent: 1 },
      null,
      [],
    ];
    const { storage } = disk({ [STORAGE_KEYS.rounds]: JSON.stringify(mixed) });
    expect(loadRounds(storage)).toEqual([
      round('valid_round-1', 0),
      round('550e8400-e29b-41d4-a716-446655440000', 7000, true),
    ]);
  });

  it.each(['{invalid', 'null', '"text"', '{}', '{"version":2,"rounds":[]}'])('ignores malformed or incompatible data: %s', (value) => {
    expect(loadRounds(disk({ [STORAGE_KEYS.rounds]: value }).storage)).toEqual([]);
  });

  it('bounds sent history while preserving pending uploads and the latest completed result', () => {
    const { storage } = disk();
    const rounds = Array.from({ length: 150 }, (_, i) => round(`round-${i}`, i, i !== 0));
    saveRounds(rounds, storage);
    const loaded = loadRounds(storage);
    expect(loaded).toHaveLength(MAX_STORED_ROUNDS);
    expect(loaded[0]).toEqual(round('round-0', 0));
    expect(loaded.at(-1)).toEqual(round('round-149', 149, true));
    expect(loaded.map((entry) => entry.score)).toEqual([0, ...Array.from({ length: 99 }, (_, i) => i + 51)]);
  });

  it('uses the newest pending rounds if the outbox itself exceeds its bound', () => {
    const { storage } = disk();
    saveRounds(Array.from({ length: 110 }, (_, i) => round(`pending-${i}`, i)), storage);
    const loaded = loadRounds(storage);
    expect(loaded).toHaveLength(MAX_STORED_ROUNDS);
    expect(loaded[0]?.id).toBe('pending-10');
    expect(loaded.at(-1)?.id).toBe('pending-109');
  });
});

describe('anonymous player storage', () => {
  it('saves only the session needed for anonymous submissions and supports clearing it', () => {
    const { storage, values } = disk();
    const player = { uid: 'anon-user_1', refreshToken: 'refresh.token-123' };
    savePlayer(player, storage);
    expect(loadPlayer(storage)).toEqual(player);
    expect(values.has(STORAGE_KEYS.player)).toBe(true);
    savePlayer(null, storage);
    expect(loadPlayer(storage)).toBeNull();
  });

  it.each([
    { uid: '../invalid', refreshToken: 'token' },
    { uid: 'u'.repeat(129), refreshToken: 'token' },
    { uid: 'user', refreshToken: '' },
    { uid: 'user', refreshToken: 'a\nb' },
    { uid: 'user', refreshToken: 'a b' },
    { uid: 'user', refreshToken: 'a'.repeat(8193) },
    { uid: 'user' },
    null,
  ])('rejects an unusable session without throwing', (value) => {
    const { storage } = disk({ [STORAGE_KEYS.player]: JSON.stringify(value) });
    expect(loadPlayer(storage)).toBeNull();
  });

  it('strips unrelated profile and token fields on load', () => {
    const { storage } = disk({ [STORAGE_KEYS.player]: JSON.stringify({ uid: 'user', refreshToken: 'token', email: 'discard', idToken: 'discard' }) });
    expect(loadPlayer(storage)).toEqual({ uid: 'user', refreshToken: 'token' });
  });
});

describe('storage failure recovery', () => {
  it('keeps a newly finished round in memory when a write fails over stale disk data', () => {
    const target = disk();
    saveRounds([round('old', 400, true)], target.storage);
    target.blockWrites();
    const current = [round('old', 400, true), round('new', 2000)];
    expect(() => saveRounds(current, target.storage)).not.toThrow();
    expect(loadRounds(target.storage)).toEqual(current);
    expect(JSON.parse(target.values.get(STORAGE_KEYS.rounds)!)).toEqual([round('old', 400, true)]);

    target.allowWrites();
    saveRounds(current, target.storage);
    expect(JSON.parse(target.values.get(STORAGE_KEYS.rounds)!)).toEqual(current);
  });

  it('returns the last known value if reading storage becomes blocked', () => {
    const target = disk({ [STORAGE_KEYS.rounds]: JSON.stringify([round('cached')]) });
    expect(loadRounds(target.storage)).toEqual([round('cached')]);
    target.blockReads();
    expect(loadRounds(target.storage)).toEqual([round('cached')]);
  });

  it('does not mix the fallback caches of different storage providers', () => {
    const first = disk();
    const second = disk();
    first.blockWrites();
    second.blockReads();
    saveRounds([round('only-first')], first.storage);
    expect(loadRounds(first.storage)).toEqual([round('only-first')]);
    expect(loadRounds(second.storage)).toEqual([]);
  });

  it('stays usable when localStorage itself cannot be accessed', () => {
    vi.stubGlobal('window', Object.defineProperty({}, 'localStorage', { get() { throw new Error('Denied'); } }));
    expect(loadRounds()).toEqual([]);
    expect(loadPlayer()).toBeNull();
    saveRounds([round('in-memory')]);
    savePlayer({ uid: 'memory-user', refreshToken: 'token' });
    expect(loadRounds()).toEqual([round('in-memory')]);
    expect(loadPlayer()).toEqual({ uid: 'memory-user', refreshToken: 'token' });
  });
});
