/**
 * View models. Components render these and never compute a rule themselves.
 */
import { isFinished, remainingStrikes } from '../game/engine';
import {
  closeness,
  formatNumber,
  readEstimate,
  roundTotal,
  sliderPosition,
  ESTIMATE_CHEER_FROM,
  PROMPT_MAX,
  ROUND_MAX,
  ROUND_SIZE,
  type PromptResult,
  type PromptSpec,
} from '../game/round';
import type { RankEnding } from '../game/round';
import { MAX_STRIKES, type Rank } from '../game/types';
import { SALUTE_ABOVE } from '../motion/tokens';
import { fullNumber, readUnit } from './magnitude';
import { estimateHint, KIND_LABEL, RANK_ENDING, RANK_HINT, rankHint, resultsStamp, type HintView } from './copy';
import { currentPrompt, type AppState } from './reducer';

export type { HintTone, HintView } from './copy';

/* --------------------------------------------------------------- header */

export interface HeaderView {
  readonly kind: string;
  /** "3 / 7" */
  readonly position: string;
  /** Points banked so far this round. */
  readonly total: number;
}

export function selectHeader(state: AppState): HeaderView {
  return {
    kind: KIND_LABEL[currentPrompt(state).kind],
    position: `${state.index + 1} / ${ROUND_SIZE}`,
    total: roundTotal(state.results),
  };
}

/* ----------------------------------------------------------- rank prompt */

/** A slot on the form. Display only: guesses find their own slot. */
export interface SlotView {
  readonly rank: Rank;
  /** Locked answer, or null. */
  readonly name: string | null;
  readonly locked: boolean;
  /** Rank 1 wears the rare accent. */
  readonly rare: boolean;
  readonly label: string;
}

export function selectSlots(state: AppState): SlotView[] {
  const { game } = state;
  if (!game) return [];
  return game.slots.map((slot) => ({
    rank: slot.rank,
    name: slot.filled,
    locked: slot.filled !== null,
    rare: slot.rank === 1,
    label: slot.filled !== null ? `Rank ${slot.rank}, verified: ${slot.filled}` : `Rank ${slot.rank}, empty`,
  }));
}

export type LampState = 'lit' | 'dead';

export interface StrikesView {
  readonly lamps: readonly LampState[];
  readonly left: number;
  readonly label: string;
}

/** Lamps are lit while the strike is still available; they die left to right as strikes are spent. */
export function selectStrikes(state: AppState): StrikesView {
  const left = state.game ? remainingStrikes(state.game) : MAX_STRIKES;
  const used = MAX_STRIKES - left;
  return {
    lamps: Array.from({ length: MAX_STRIKES }, (_, i) => (i < used ? 'dead' : 'lit')),
    left,
    label: `${left} of ${MAX_STRIKES} strikes left`,
  };
}

export function selectHint(state: AppState): HintView {
  if (currentPrompt(state).kind !== 'rank') return estimateHint(state.refused);
  if (state.game?.status === 'won') return { text: RANK_HINT.complete, tone: 'ok' };
  return rankHint(state.last?.outcome ?? null);
}

/** The rank prompt's one search bar. */
export interface GuessFieldView {
  readonly enabled: boolean;
  readonly submitLabel: string;
  readonly fieldLabel: string;
}

export function selectGuessField(state: AppState): GuessFieldView {
  const live = state.phase === 'prompt' && state.game !== null && !isFinished(state.game);
  return {
    enabled: live,
    submitLabel: 'Probe',
    fieldLabel: 'Search the top five',
  };
}

/* ------------------------------------------------------- estimate prompt */

export interface EstimateView {
  readonly question: string;
  /** What is counted, without any magnitude: "people". */
  readonly unit: string;
  /** "million" when guesses are typed in millions, or null. */
  readonly magnitude: string | null;
  /** What the magnitude multiplies a guess by to write it in full; 1 without one. */
  readonly factor: number;
  readonly min: number;
  readonly max: number;
  readonly minLabel: string;
  readonly maxLabel: string;
  /** What the field currently reads as, or null. */
  readonly value: number | null;
  /** That value written out in full ("800,000,000"), or null. */
  readonly readout: string | null;
  /** Where the slider's thumb sits, 0-1. Mid-scale until the player gives a number. */
  readonly position: number;
  /** Slider positions of each power of ten inside the range, for tick marks. */
  readonly marks: readonly number[];
  /** The most decimal places a guess can carry: 0 for things counted whole. */
  readonly decimals: number;
  readonly enabled: boolean;
  /** Once the estimate is locked in: the true answer, shown on the slider. Null while the clock runs. */
  readonly reveal: EstimateReveal | null;
}

export interface EstimateReveal {
  /** Where the true answer sits on the slider, 0-1. */
  readonly at: number;
  /** Written out in full: "8,849". */
  readonly answer: string;
  /** Worth ESTIMATE_CHEER_FROM or more: the answer glows green rather than red. */
  readonly near: boolean;
}

export function selectEstimate(state: AppState): EstimateView | null {
  const spec = currentPrompt(state);
  if (spec.kind !== 'estimate') return null;
  const e = spec.estimate;
  const value = readEstimate(state.draft, e.decimals);
  const { word, factor, noun } = readUnit(e.unit);
  const live = state.phase === 'prompt';
  const result = state.results[state.index];
  return {
    question: e.question,
    unit: noun,
    magnitude: word,
    factor,
    min: e.min,
    max: e.max,
    minLabel: fullNumber(e.min, factor),
    maxLabel: fullNumber(e.max, factor),
    value,
    readout: value === null ? null : fullNumber(value, factor),
    position: sliderPosition(value, e.min, e.max) ?? 0.5,
    marks: decades(e.min, e.max),
    decimals: e.decimals,
    enabled: live,
    reveal:
      result?.kind === 'estimate'
        ? { at: sliderPosition(e.answer, e.min, e.max) ?? 0.5, answer: fullNumber(e.answer, factor), near: result.points >= ESTIMATE_CHEER_FROM }
        : null,
  };
}

/** Slider positions of the powers of ten strictly inside min-max. */
export function decades(min: number, max: number): number[] {
  const out: number[] = [];
  for (let k = Math.floor(Math.log10(min)) + 1; 10 ** k < max; k++) {
    const t = sliderPosition(10 ** k, min, max);
    if (t !== null) out.push(t);
  }
  return out;
}

/* ------------------------------------------------------------ score card */

export interface RankRow {
  readonly rank: Rank;
  /** The true item at this rank. */
  readonly name: string;
  readonly value: string | null;
  /** The player locked it. */
  readonly found: boolean;
}

interface CardBase {
  readonly question: string;
  readonly points: number;
  readonly max: number;
  /** Round points so far, this prompt included. */
  readonly total: number;
  readonly totalMax: number;
  /** "3 / 7" */
  readonly position: string;
  /** The seventh prompt: Finish plays the departure before round results. */
  readonly last: boolean;
  /** A perfect score, or an estimate within CLOSE_RATIO: the card celebrates it. */
  readonly fanfare: Fanfare | null;
  /** How the card carries the score: its colour, its scale, and the world's reaction. */
  readonly tier: ScoreTier;
}

export type ScoreTier = 'zero' | 'low' | 'mid' | 'max';

export function scoreTier(points: number, max: number): ScoreTier {
  if (points <= 0) return 'zero';
  if (points >= max) return 'max';
  return points * 2 >= max ? 'mid' : 'low';
}

export type Fanfare = 'max' | 'close';

/** An estimate this near the answer (5% either way) is close enough to celebrate. */
export const CLOSE_RATIO = 1.05;

export function fanfareFor(result: PromptResult): Fanfare | null {
  if (result.points >= PROMPT_MAX) return 'max';
  if (result.kind === 'estimate' && result.ratio !== null && result.ratio <= CLOSE_RATIO) return 'close';
  return null;
}

export type ScoreCardView =
  | (CardBase & {
      readonly kind: 'rank';
      readonly locked: string;
      readonly ending: string;
      /** How the prompt ended: the stamp's colour. */
      readonly ended: RankEnding;
      readonly unit: string | null;
      readonly rows: readonly RankRow[];
    })
  | (CardBase & {
      readonly kind: 'estimate';
      readonly guess: string;
      readonly answer: string;
      readonly unit: string;
      readonly closeness: string;
      readonly hasGuess: boolean;
      /** Where the guess and the truth sit along the slider, 0-1, for the echo under the facts. */
      readonly guessAt: number | null;
      readonly answerAt: number | null;
    });

function rankRows(spec: PromptSpec, result: PromptResult): RankRow[] {
  if (spec.kind !== 'rank' || result.kind !== 'rank') return [];
  return spec.survey.items.map((item, i) => ({
    rank: (i + 1) as Rank,
    name: item.name,
    value: item.value ?? null,
    found: result.slots[i] !== null && result.slots[i] !== undefined,
  }));
}

export function selectScoreCard(state: AppState): ScoreCardView | null {
  const result = state.results[state.index];
  if (!result || !['score', 'ending', 'finish'].includes(state.phase)) return null;
  const spec = currentPrompt(state);
  const base: CardBase = {
    question: spec.kind === 'rank' ? spec.survey.question : spec.estimate.question,
    points: result.points,
    max: PROMPT_MAX,
    total: roundTotal(state.results),
    totalMax: ROUND_MAX,
    position: `${state.index + 1} / ${ROUND_SIZE}`,
    last: state.index + 1 >= ROUND_SIZE,
    fanfare: fanfareFor(result),
    tier: scoreTier(result.points, PROMPT_MAX),
  };
  if (spec.kind === 'rank' && result.kind === 'rank') {
    return {
      ...base,
      kind: 'rank',
      locked: `${result.locked} / 5`,
      ending: RANK_ENDING[result.ended],
      ended: result.ended,
      unit: spec.survey.unit ?? null,
      rows: rankRows(spec, result),
    };
  }
  if (spec.kind === 'estimate' && result.kind === 'estimate') {
    const e = spec.estimate;
    return {
      ...base,
      kind: 'estimate',
      guess: result.guess === null ? 'No estimate' : formatNumber(result.guess),
      answer: formatNumber(e.answer),
      unit: e.unit,
      closeness: closeness(result.guess, e.answer),
      hasGuess: result.guess !== null,
      guessAt: result.guess === null ? null : sliderPosition(result.guess, e.min, e.max),
      answerAt: sliderPosition(e.answer, e.min, e.max),
    };
  }
  return null;
}

/* ------------------------------------------------------------- progress */

/** One lamp per prompt on the ship's rim: unlit ahead, blinking on the prompt in play, and its score's tier once filed. */
export type ProgressLamp = 'off' | 'live' | ScoreTier;

const LIVE_PHASES: ReadonlySet<AppState['phase']> = new Set(['intro', 'prompt', 'ending']);

export function selectProgressLamps(state: AppState): readonly ProgressLamp[] {
  return Array.from({ length: ROUND_SIZE }, (_, i): ProgressLamp => {
    const result = state.results[i];
    if (result) return scoreTier(result.points, PROMPT_MAX);
    return i === state.index && LIVE_PHASES.has(state.phase) ? 'live' : 'off';
  });
}

/* --------------------------------------------------------- round results */

export type ResultDetail =
  | { readonly kind: 'rank'; readonly pairs: ReadonlyArray<{ readonly rank: Rank; readonly yours: string | null; readonly truth: string; readonly value: string | null }> }
  | {
      readonly kind: 'estimate';
      readonly guess: string;
      /** False when nothing usable was submitted, so the guess line has no unit. */
      readonly hasGuess: boolean;
      readonly truth: string;
      readonly unit: string;
      readonly closeness: string;
    };

export interface ResultsRow {
  readonly index: number;
  readonly kind: string;
  readonly question: string;
  readonly points: number;
  readonly detail: ResultDetail;
}

export type ResultsTier = 'ink' | 'ok' | 'rare';

/** A round from this total up reads as banked rather than plain. */
const RESULTS_OK_FROM = 2500;

export function resultsTier(total: number): ResultsTier {
  if (total > SALUTE_ABOVE) return 'rare';
  return total >= RESULTS_OK_FROM ? 'ok' : 'ink';
}

export interface RoundResultsView {
  readonly rows: readonly ResultsRow[];
  readonly total: number;
  readonly max: number;
  /** Printed on the stamp that files the round. */
  readonly stamp: string;
  readonly tier: ResultsTier;
}

export function selectRoundResults(state: AppState): RoundResultsView {
  const rows = state.results.map((result, index): ResultsRow => {
    const spec = state.prompts[index] as PromptSpec;
    if (spec.kind === 'rank' && result.kind === 'rank') {
      return {
        index,
        kind: KIND_LABEL.rank,
        question: spec.survey.question,
        points: result.points,
        detail: {
          kind: 'rank',
          pairs: spec.survey.items.map((item, i) => ({ rank: (i + 1) as Rank, yours: result.slots[i] ?? null, truth: item.name, value: item.value ?? null })),
        },
      };
    }
    const e = spec.kind === 'estimate' ? spec.estimate : null;
    const guess = result.kind === 'estimate' ? result.guess : null;
    return {
      index,
      kind: KIND_LABEL.estimate,
      question: e?.question ?? '',
      points: result.points,
      detail: {
        kind: 'estimate',
        guess: guess === null ? 'No estimate' : formatNumber(guess),
        hasGuess: guess !== null,
        truth: e ? formatNumber(e.answer) : '',
        unit: e?.unit ?? '',
        closeness: e ? closeness(guess, e.answer) : '',
      },
    };
  });

  const total = roundTotal(state.results);
  return { rows, total, max: ROUND_MAX, stamp: resultsStamp(state.day), tier: resultsTier(total) };
}
