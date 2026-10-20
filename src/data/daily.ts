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
  // #5: US states by population, the brightest stars, Broadway.
  '2026-10-24': [E(42), R(15), E(13), R(16), E(38), R(17), E(11)],
  // #6: South America, the first elements, the first presidents.
  '2026-10-25': [E(29), R(18), E(16), R(19), E(35), R(20), E(5)],
  // #7: the highest mountains, surnames, the hottest planets.
  '2026-10-26': [E(44), R(5), E(33), R(21), E(4), R(22), E(31)],
  // #8: Canada, the Mohs scale, the first Olympics.
  '2026-10-27': [E(40), R(23), E(43), R(24), E(1), R(25), E(30)],
  // #9: Africa by population, the Great Lakes, Grand Slams.
  '2026-10-28': [E(37), R(26), E(10), R(27), E(15), R(28), E(6)],
  // #10: the smallest states, Europe's rivers, dwarf planets.
  '2026-10-29': [E(34), R(29), E(39), R(30), E(12), R(31), E(41)],
  // #11: the most populous countries, each continent's summit, the first states.
  '2026-10-30': [E(7), R(4), E(36), R(32), E(32), R(33), E(9)],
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
