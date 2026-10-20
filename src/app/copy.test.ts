import { describe, expect, it } from 'vitest';
import type { GuessOutcome } from '../game/types';
import { ESTIMATE_HINT, HOW_TO, KIND_LABEL, RANK_ENDING, RANK_HINT, rankHint } from './copy';

/** Words that would teach direction or membership on a rank prompt. */
const LEAKS = /higher|lower|on the list/i;

const OUTCOMES: GuessOutcome[] = [
  { kind: 'locked', rank: 1, text: 'Russia' },
  { kind: 'misplaced', rank: 3, actualRank: 1, direction: 'higher', text: 'Russia' },
  { kind: 'misplaced', rank: 1, actualRank: 4, direction: 'lower', text: 'Canada' },
  { kind: 'miss', rank: 2, text: 'Peru' },
  { kind: 'duplicate', rank: 2, text: 'Peru' },
  { kind: 'ignored', reason: 'ambiguous' },
  { kind: 'ignored', reason: 'no-rank' },
  { kind: 'ignored', reason: 'finished' },
  { kind: 'ignored', reason: 'empty' },
];

const flatten = (v: unknown): string[] =>
  typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(flatten) : v && typeof v === 'object' ? Object.values(v).flatMap(flatten) : [];

describe('rank-prompt copy', () => {
  it.each(OUTCOMES.map((o) => [JSON.stringify(o), o] as const))('never leaks direction for %s', (_name, outcome) => {
    expect(rankHint(outcome).text).not.toMatch(LEAKS);
  });

  it('reads a misplaced guess exactly like a miss, whichever way it was wrong', () => {
    const miss = rankHint({ kind: 'miss', rank: 2, text: 'Peru' });
    expect(rankHint({ kind: 'misplaced', rank: 3, actualRank: 1, direction: 'higher', text: 'Russia' })).toEqual(miss);
    expect(rankHint({ kind: 'misplaced', rank: 1, actualRank: 4, direction: 'lower', text: 'Canada' })).toEqual(miss);
  });

  it('keeps the free outcomes as they were', () => {
    expect(rankHint({ kind: 'duplicate', rank: 2, text: 'Peru' }).text).toBe('Already probed.');
    expect(rankHint({ kind: 'ignored', reason: 'ambiguous' }).text).toBe('Signal unclear. Be more specific.');
    expect(rankHint(null).text).toBe(RANK_HINT.idle);
  });

  it('holds every line of round copy, the how-to included, to the same rule', () => {
    for (const text of flatten([RANK_HINT, ESTIMATE_HINT, HOW_TO, RANK_ENDING, KIND_LABEL])) expect(text).not.toMatch(LEAKS);
  });
});
