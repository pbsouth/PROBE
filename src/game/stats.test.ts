import { describe, expect, it } from 'vitest';
import { createGame } from './engine';
import { EMPTY_STATS, recordResult, winRate, type Stats } from './stats';
import type { GameState, Slot, StrikeRecord } from './types';
import { SURVEYS } from '../test/fixtures';

const base = createGame(SURVEYS[0]!);
const strikes = (n: number): StrikeRecord[] => Array.from({ length: n }, (_, i) => ({ guess: i, kind: 'miss' }));
const filled = (n: number) => base.slots.map((s, i) => ({ ...s, filled: i < n ? 'x' : null })) as unknown as GameState['slots'];

const won = (used = 0): GameState => ({ ...base, status: 'won', strikes: strikes(used), slots: filled(5) });
const lost = (slots = 0): GameState => ({ ...base, status: 'lost', strikes: strikes(3), slots: filled(slots) });
const abandoned = (slots = 0): GameState => ({ ...base, status: 'abandoned', slots: filled(slots) });

function run(games: Array<[number, GameState]>, from: Stats = EMPTY_STATS): Stats {
  return games.reduce((s, [day, g]) => recordResult(s, g, day), from);
}

describe('recordResult', () => {
  it('ignores a game still in progress', () => {
    expect(recordResult(EMPTY_STATS, base, 1)).toBe(EMPTY_STATS);
  });

  it('counts a day once, and ignores days before the last one recorded', () => {
    const once = run([[5, won()]]);
    expect(recordResult(once, won(), 5)).toBe(once);
    expect(recordResult(once, lost(), 4)).toBe(once);
  });

  it('builds the win distribution by strikes used', () => {
    const s = run([
      [1, won(0)],
      [2, won(1)],
      [3, won(2)],
      [4, won(2)],
    ]);
    expect(s.winsByStrikes).toEqual([1, 1, 2]);
    expect(s.wins).toBe(4);
    expect(s.played).toBe(4);
  });

  it('builds the loss distribution by slots filled, abandons included', () => {
    const s = run([
      [1, lost(0)],
      [2, lost(4)],
      [3, abandoned(2)],
    ]);
    expect(s.lossesByFilled).toEqual([1, 0, 1, 0, 1]);
    expect(s.abandoned).toBe(1);
    expect(s.wins).toBe(0);
  });

  it('streaks across consecutive won days and keeps the best', () => {
    const s = run([
      [1, won()],
      [2, won()],
      [3, won()],
      [4, lost()],
      [5, won()],
    ]);
    expect(s.currentStreak).toBe(1);
    expect(s.bestStreak).toBe(3);
  });

  it('restarts the streak after a skipped day', () => {
    const s = run([
      [1, won()],
      [2, won()],
      [4, won()],
    ]);
    expect(s.currentStreak).toBe(1);
    expect(s.bestStreak).toBe(2);
  });

  it('ends the streak on an abandon', () => {
    expect(run([[1, won()], [2, abandoned()]]).currentStreak).toBe(0);
  });
});

describe('winRate', () => {
  it('is 0 with no games and a whole percentage otherwise', () => {
    expect(winRate(EMPTY_STATS)).toBe(0);
    expect(winRate(run([[1, won()], [2, lost()], [3, won()]]))).toBe(67);
  });
});

// Keep the fixture honest: filled() must produce real slots.
it('fixture slots are slots', () => {
  const slots: readonly Slot[] = filled(2);
  expect(slots.map((s) => s.filled)).toEqual(['x', 'x', null, null, null]);
});
