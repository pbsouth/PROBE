/**
 * A round: seven prompts, always three rank and four estimate, in a seeded
 * random order. Rank and estimate each top out at 1000 points, so neither
 * kind decides a round on its own.
 */
import { filledCount } from './engine';
import { pickDistinct, mulberry32, shuffle } from './random';
import type { Estimate, GameState, Survey } from './types';

export const RANK_PROMPTS = 3;
export const ESTIMATE_PROMPTS = 4;
export const ROUND_SIZE = RANK_PROMPTS + ESTIMATE_PROMPTS;
export const PROMPT_MAX = 1000;
export const ROUND_MAX = PROMPT_MAX * ROUND_SIZE;
/** Points for each slot locked on a rank prompt. Five slots make the 1000. */
export const POINTS_PER_SLOT = 200;
/** Seconds on the clock. */
export const RANK_SECONDS = 60;
export const ESTIMATE_SECONDS = 30;
/** How fast estimate points fall away with distance, in orders of magnitude. */
export const ESTIMATE_FALLOFF = 0.35;
/** Within this ratio of the truth, closeness is said as a percentage. */
export const PERCENT_BAND = 1.1;
/** An estimate worth at least this many points counts as near: the slider glows green and the visitor cheers. Anything less glows red. */
export const ESTIMATE_CHEER_FROM = 500;

export type PromptSpec =
  | { readonly kind: 'rank'; readonly survey: Survey }
  | { readonly kind: 'estimate'; readonly estimate: Estimate };

export type PromptKind = PromptSpec['kind'];

/** How a rank prompt came to an end. */
export type RankEnding = 'complete' | 'struck-out' | 'time' | 'skipped';

export type PromptResult =
  | {
      readonly kind: 'rank';
      readonly surveyId: number;
      readonly points: number;
      readonly locked: number;
      /** The player's slots in rank order: the locked name, or null. */
      readonly slots: readonly (string | null)[];
      readonly ended: RankEnding;
    }
  | {
      readonly kind: 'estimate';
      readonly estimateId: number;
      readonly points: number;
      /** What was submitted, or null for nothing usable. */
      readonly guess: number | null;
      readonly answer: number;
      /** Larger over smaller of guess and answer; null without a positive guess. */
      readonly ratio: number | null;
    };

export function secondsFor(kind: PromptKind): number {
  return kind === 'rank' ? RANK_SECONDS : ESTIMATE_SECONDS;
}

/** Exactly three different surveys and four different estimates, shuffled together. */
export function buildRound(seed: number, surveys: readonly Survey[], estimates: readonly Estimate[]): PromptSpec[] {
  const rand = mulberry32(seed);
  const rank = pickDistinct(surveys, RANK_PROMPTS, rand).map((survey): PromptSpec => ({ kind: 'rank', survey }));
  const est = pickDistinct(estimates, ESTIMATE_PROMPTS, rand).map((estimate): PromptSpec => ({ kind: 'estimate', estimate }));
  return shuffle([...rank, ...est], rand);
}

/** 200 per locked slot. Strikes cost nothing here; they only end the prompt. */
export function rankScore(game: GameState): number {
  return POINTS_PER_SLOT * filledCount(game);
}

/** Larger over smaller, or null when there is no positive guess to compare. */
export function ratio(guess: number | null, actual: number): number | null {
  if (guess === null || !(guess > 0) || !(actual > 0)) return null;
  return Math.max(guess, actual) / Math.min(guess, actual);
}

/**
 * 1000 * exp(-|log10(guess / actual)| / 0.35), rounded and clamped. The same
 * curve at every magnitude: being twice too big costs what being half too
 * big costs. Empty, zero and negative guesses score 0.
 */
export function estimateScore(guess: number | null, actual: number): number {
  const r = ratio(guess, actual);
  if (r === null) return 0;
  const points = Math.round(PROMPT_MAX * Math.exp(-Math.log10(r) / ESTIMATE_FALLOFF));
  return Math.max(0, Math.min(PROMPT_MAX, points));
}

/** Closeness in words, from the same ratio: a percentage when within 10%, otherwise "2.3x off" (or "88x off" once it is that far). */
export function closeness(guess: number | null, actual: number): string {
  const r = ratio(guess, actual);
  if (r === null) return 'No estimate';
  if (r === 1) return 'Exact';
  if (r <= PERCENT_BAND) {
    const pct = Math.round((r - 1) * 100);
    return pct === 0 ? 'Under 1% off' : `${pct}% off`;
  }
  const tenths = r.toFixed(1);
  return Number(tenths) < 10 ? `${tenths}x off` : `${Math.round(r).toLocaleString('en-US')}x off`;
}

/**
 * Reads the estimate field: digits, optional thousands commas, one decimal
 * point. Anything else (empty, letters, a minus sign) is null and scores 0.
 */
export function parseEstimate(text: string): number | null {
  const t = text.trim().replace(/,/g, '');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Positions on the estimate slider: 0 at its min, 1 at its max. */
export const SLIDER_STEPS = 1000;

/** The value at slider position `t` (0-1), on a log scale between `min` and `max`. */
export function sliderValue(t: number, min: number, max: number): number {
  const c = Math.min(1, Math.max(0, t));
  return 10 ** (Math.log10(min) + c * (Math.log10(max) - Math.log10(min)));
}

/** Where `value` sits on the slider (0-1), clamped to its ends; null for nothing usable. */
export function sliderPosition(value: number | null, min: number, max: number): number | null {
  if (value === null || !(value > 0)) return null;
  const t = (Math.log10(value) - Math.log10(min)) / (Math.log10(max) - Math.log10(min));
  return Math.min(1, Math.max(0, t));
}

/** The widest an estimate slider may run, max over min. */
export const SCALE_SPAN_MAX = 1000;
/** The narrowest, so a range never pins its answer down on its own. */
export const SCALE_SPAN_MIN = 20;
/** Whole counts under 100 (hearts, teeth, time zones) people can bound, so their sliders stay narrower. */
export const SMALL_COUNT_SPAN_MAX = 100;
/** How far along the slider the answer may sit: never within this of either end. */
export const ANSWER_EDGE = 0.2;
/** The most a guess left on the slider's middle or either end may score. */
export const PARKED_MAX = 500;

/**
 * Why an estimate's slider range breaks the scale rules; empty when it is
 * fine. Each end must also be a guess a person might make and never past a
 * hard limit (pH 14, 24 hours, the 195 countries there are). That part is
 * judgement, so it is checked in review rather than here.
 */
export function scaleProblems({ answer, decimals, min, max }: Pick<Estimate, 'answer' | 'decimals' | 'min' | 'max'>): string[] {
  if (!(min > 0 && min < answer && answer < max)) return ['the answer must sit inside the range'];
  const out: string[] = [];
  const span = max / min;
  const widest = decimals === 0 && answer < 100 ? SMALL_COUNT_SPAN_MAX : SCALE_SPAN_MAX;
  if (span < SCALE_SPAN_MIN || span > widest) out.push(`spans x${formatNumber(niceNumber(span))}, outside x${SCALE_SPAN_MIN} to x${widest}`);
  for (const end of [min, max]) {
    if (Number(end.toPrecision(2)) !== end) out.push(`end ${formatNumber(end)} is not a round number (two significant figures at most)`);
    if (roundTo(end, decimals) !== end) out.push(`end ${formatNumber(end)} has more decimals than a guess may (${decimals})`);
  }
  const t = sliderPosition(answer, min, max) as number;
  if (t < ANSWER_EDGE || t > 1 - ANSWER_EDGE) out.push(`answer sits ${Math.round(t * 100)}% along, outside ${ANSWER_EDGE * 100}-${100 - ANSWER_EDGE * 100}%`);
  const parked: [string, number][] = [['middle', sliderValue(0.5, min, max)], ['low end', min], ['high end', max]];
  for (const [where, guess] of parked) {
    const points = estimateScore(guess, answer);
    if (points > PARKED_MAX) out.push(`a guess left on the ${where} scores ${points}, over ${PARKED_MAX}`);
  }
  return out;
}

/**
 * A slider value tidied to three significant figures, so dragging offers
 * numbers a person would say, and to no more decimal places than the
 * question allows.
 */
export function niceNumber(value: number, decimals = 3): number {
  return roundTo(Number(value.toPrecision(3)), decimals);
}

/** `value` rounded to `decimals` places. */
export function roundTo(value: number, decimals: number): number {
  const scale = 10 ** Math.max(0, Math.floor(decimals));
  const scaled = value * scale;
  // At this magnitude a finite number has no fractional precision left to round.
  if (Number.isFinite(value) && !Number.isFinite(scaled)) return value;
  return Math.round(scaled) / scale;
}

/**
 * What the estimate field counts as: the typed number, rounded to the
 * places the question allows (so "75.5" keys counts as 76), or null.
 */
export function readEstimate(text: string, decimals: number): number | null {
  const n = parseEstimate(text);
  return n === null ? null : roundTo(n, decimals);
}

/** Thousands separated, decimals only where they matter: 384400 -> "384,400", 13.8 -> "13.8". */
export function formatNumber(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 3 });
}

/** The player's slots and score at the end of a rank prompt. */
export function rankResult(survey: Survey, game: GameState, ended: RankEnding): PromptResult {
  return {
    kind: 'rank',
    surveyId: survey.id,
    points: rankScore(game),
    locked: filledCount(game),
    slots: game.slots.map((s) => s.filled),
    ended,
  };
}

export function estimateResult(estimate: Estimate, guess: number | null): PromptResult {
  return {
    kind: 'estimate',
    estimateId: estimate.id,
    points: estimateScore(guess, estimate.answer),
    guess,
    answer: estimate.answer,
    ratio: ratio(guess, estimate.answer),
  };
}

export function roundTotal(results: readonly PromptResult[]): number {
  return results.reduce((sum, r) => sum + r.points, 0);
}

/** Index of the estimate with the closest ratio, or null when none had a usable guess. */
export function bestEstimate(results: readonly PromptResult[]): number | null {
  let best: number | null = null;
  let bestRatio = Infinity;
  results.forEach((r, i) => {
    if (r.kind === 'estimate' && r.ratio !== null && r.ratio < bestRatio) {
      bestRatio = r.ratio;
      best = i;
    }
  });
  return best;
}

/** Index of the rank prompt with the most slots locked (the first, on a tie), or null when there were none. */
export function bestRank(results: readonly PromptResult[]): number | null {
  let best: number | null = null;
  let most = -1;
  results.forEach((r, i) => {
    if (r.kind === 'rank' && r.locked > most) {
      most = r.locked;
      best = i;
    }
  });
  return best;
}
