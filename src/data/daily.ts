/**
 * The daily round: the seven prompts each local date serves, in the order
 * they are played. Everyone on the same date plays the same seven, and a
 * new round unlocks at local midnight.
 *
 * A date with nothing written here draws its seven from the whole pool,
 * seeded by the date, so the game never runs dry. Write days ahead to keep
 * them hand-picked: three rank prompts and four estimates each, no prompt
 * repeated from another written day. Ids refer to SURVEYS and ESTIMATES.
 */
import { buildRound, type PromptSpec } from '../game/round';
import { ESTIMATES } from './estimates';
import { SURVEYS } from './surveys';

export type PromptRef = { readonly rank: number } | { readonly estimate: number };

const R = (rank: number): PromptRef => ({ rank });
const E = (estimate: number): PromptRef => ({ estimate });

export const DAILY: Readonly<Record<string, readonly PromptRef[]>> = {
  // #1, launch day: countries, planets, rivers.
  '2026-10-20': [E(8), R(1), E(14), R(3), E(3), R(2), E(2)],
  // #2: US cities, bones, islands.
  '2026-10-21': [E(17), R(6), E(18), R(7), E(19), R(8), E(20)],
  // #3: US states, moons, the smallest countries.
  '2026-10-22': [E(24), R(9), E(21), R(10), E(22), R(11), E(26)],
  // #4: lakes, the air, Africa.
  '2026-10-23': [E(28), R(12), E(25), R(13), E(23), R(14), E(27)],
};

/** The survey or estimate a reference names. Throws on an id that does not exist. */
export function resolvePrompt(ref: PromptRef): PromptSpec {
  if ('rank' in ref) {
    const survey = SURVEYS.find((s) => s.id === ref.rank);
    if (!survey) throw new Error(`daily: no survey ${ref.rank}`);
    return { kind: 'rank', survey };
  }
  const estimate = ESTIMATES.find((e) => e.id === ref.estimate);
  if (!estimate) throw new Error(`daily: no estimate ${ref.estimate}`);
  return { kind: 'estimate', estimate };
}

/** A stable 32-bit seed for a date key (FNV-1a), the same on every device. */
export function dateSeed(date: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < date.length; i++) {
    hash ^= date.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** The seven prompts for a local date ("YYYY-MM-DD"). */
export function dailyPrompts(date: string): PromptSpec[] {
  const written = DAILY[date];
  return written ? written.map(resolvePrompt) : buildRound(dateSeed(date), SURVEYS, ESTIMATES);
}
