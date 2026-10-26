/**
 * The daily round: the seven prompts each local date serves, in the order
 * they are played. Everyone on the same date plays the same seven, and a
 * new round unlocks at midnight in New York.
 *
 * Lineups live in schedule.json. 20-23 October 2026 were hand-mixed; after
 * that, `npm run tomorrow` picks each next day from the unplayed prompts the
 * afternoon before, for review before it goes live. Refs are "r" + a survey
 * id or "e" + an estimate id. A date without a written lineup draws its seven
 * from every prompt still in rotation, seeded by the date, so it stays the
 * same for everyone that day. Retired prompts (retired.json, ref -> why) are
 * never picked or drawn again; days already written keep them.
 */
import { buildRound, type PromptSpec } from '../game/round';
import { stringSeed } from '../game/random';
import type { Candidate, Schedule } from '../game/scheduler';
import { ESTIMATES } from './estimates';
import RETIRED_WHY from './retired.json';
import SCHEDULE from './schedule.json';
import { SURVEYS } from './surveys';

export const DAILY: Schedule = SCHEDULE;

/** Refs pulled from rotation, with why. */
export const RETIRED: Readonly<Record<string, string>> = RETIRED_WHY;
const retired = (ref: string) => Object.hasOwn(RETIRED, ref);

/** The survey or estimate a ref ("r12", "e40") names. Throws on one that does not exist. */
export function resolvePrompt(ref: string): PromptSpec {
  const m = /^([re])(\d+)$/.exec(ref);
  const id = Number(m?.[2]);
  if (m?.[1] === 'r') {
    const survey = SURVEYS.find((s) => s.id === id);
    if (survey) return { kind: 'rank', survey };
  } else if (m?.[1] === 'e') {
    const estimate = ESTIMATES.find((e) => e.id === id);
    if (estimate) return { kind: 'estimate', estimate };
  }
  throw new Error(`daily: no prompt ${ref}`);
}

/** Every prompt, retired ones included and marked, as the scheduler sees it. */
export function candidates(): Candidate[] {
  const mark = (ref: string) => (retired(ref) ? { retired: true } : {});
  return [
    ...SURVEYS.map((s): Candidate => ({ ref: `r${s.id}`, kind: 'rank', theme: s.theme, difficulty: s.difficulty, ...mark(`r${s.id}`) })),
    ...ESTIMATES.map((e): Candidate => ({ ref: `e${e.id}`, kind: 'estimate', theme: e.theme, difficulty: e.difficulty, ...mark(`e${e.id}`) })),
  ];
}

/** A stable seed for a date key, the same on every device. */
export const dateSeed = stringSeed;

/** A lineup as refs ("e17 r6 ..."): what a save checks it still belongs to. */
export function lineupKey(prompts: readonly PromptSpec[]): string {
  return prompts.map((p) => (p.kind === 'rank' ? `r${p.survey.id}` : `e${p.estimate.id}`)).join(' ');
}

/** The seven prompts for a local date ("YYYY-MM-DD"). */
export function dailyPrompts(date: string): PromptSpec[] {
  const written = DAILY[date];
  if (written) return written.map(resolvePrompt);
  return buildRound(
    dateSeed(date),
    SURVEYS.filter((s) => !retired(`r${s.id}`)),
    ESTIMATES.filter((e) => !retired(`e${e.id}`)),
  );
}
