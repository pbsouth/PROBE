/** Lifetime stats, folded one finished game at a time. */
import { filledCount } from './engine';
import type { GameState } from './types';

export interface Stats {
  readonly version: 1;
  readonly played: number;
  readonly wins: number;
  readonly abandoned: number;
  readonly currentStreak: number;
  readonly bestStreak: number;
  /** Wins by strikes used: [0, 1, 2]. */
  readonly winsByStrikes: readonly [number, number, number];
  /** Losses (including abandons) by slots filled: [0, 1, 2, 3, 4]. */
  readonly lossesByFilled: readonly [number, number, number, number, number];
  /** Last day number recorded; a day is only ever counted once. */
  readonly lastDay: number | null;
  readonly lastWinDay: number | null;
}

export const EMPTY_STATS: Stats = {
  version: 1,
  played: 0,
  wins: 0,
  abandoned: 0,
  currentStreak: 0,
  bestStreak: 0,
  winsByStrikes: [0, 0, 0],
  lossesByFilled: [0, 0, 0, 0, 0],
  lastDay: null,
  lastWinDay: null,
};

/**
 * Adds a finished game played on `day`. Returns the same object for a game
 * still in progress, or for a day already recorded (or earlier than the last).
 * The streak counts consecutive days won; a loss, an abandon or a skipped day
 * ends it.
 */
export function recordResult(stats: Stats, state: GameState, day: number): Stats {
  if (state.status === 'playing') return stats;
  if (stats.lastDay !== null && day <= stats.lastDay) return stats;

  if (state.status === 'won') {
    const used = Math.min(state.strikes.length, 2) as 0 | 1 | 2;
    const winsByStrikes = stats.winsByStrikes.map((n, i) => (i === used ? n + 1 : n)) as unknown as Stats['winsByStrikes'];
    const currentStreak = stats.lastWinDay === day - 1 ? stats.currentStreak + 1 : 1;
    return {
      ...stats,
      played: stats.played + 1,
      wins: stats.wins + 1,
      winsByStrikes,
      currentStreak,
      bestStreak: Math.max(stats.bestStreak, currentStreak),
      lastDay: day,
      lastWinDay: day,
    };
  }

  const filled = Math.min(filledCount(state), 4);
  const lossesByFilled = stats.lossesByFilled.map((n, i) => (i === filled ? n + 1 : n)) as unknown as Stats['lossesByFilled'];
  return {
    ...stats,
    played: stats.played + 1,
    abandoned: stats.abandoned + (state.status === 'abandoned' ? 1 : 0),
    lossesByFilled,
    currentStreak: 0,
    lastDay: day,
  };
}

/** Whole-number percentage of games won. */
export function winRate(stats: Stats): number {
  return stats.played ? Math.round((stats.wins / stats.played) * 100) : 0;
}
