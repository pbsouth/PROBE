/**
 * The daily round: the seven prompts each local date serves, in the order
 * they are played. Everyone on the same date plays the same seven, and a
 * new round unlocks at local midnight.
 *
 * The lineup lives in schedule.json. Its first days were picked by hand;
 * the rest are written by the scheduler (npm run schedule), which plays each
 * prompt once and keeps every day a healthy mix. Refs are "r" + a survey id
 * or "e" + an estimate id. A date past the end of the schedule draws its
 * seven from the whole pool, seeded by the date, so the game never runs dry.
 */
import { buildRound, type PromptSpec } from '../game/round';
import { stringSeed } from '../game/random';
import type { Candidate, Schedule } from '../game/scheduler';
import { ESTIMATES } from './estimates';
import SCHEDULE from './schedule.json';
import { SURVEYS } from './surveys';

export const DAILY: Schedule = SCHEDULE;

/** Mix rules hold from this day on. Most days before it were picked by hand, before themes existed. */
export const FIRST_SCHEDULED = '2026-10-31';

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

/** Every prompt, as the scheduler sees it. */
export function candidates(): Candidate[] {
  return [
    ...SURVEYS.map((s): Candidate => ({ ref: `r${s.id}`, kind: 'rank', theme: s.theme, difficulty: s.difficulty })),
    ...ESTIMATES.map((e): Candidate => ({ ref: `e${e.id}`, kind: 'estimate', theme: e.theme, difficulty: e.difficulty })),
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
  return written ? written.map(resolvePrompt) : buildRound(dateSeed(date), SURVEYS, ESTIMATES);
}
