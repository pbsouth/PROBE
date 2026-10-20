/**
 * View models. Components render these and never compute a rule themselves.
 */
import { isFinished, remainingStrikes } from '../game/engine';
import {
  bestEstimate,
  bestRank,
  closeness,
  formatNumber,
  parseEstimate,
  roundTotal,
  sliderPosition,
  PROMPT_MAX,
  ROUND_MAX,
  ROUND_SIZE,
  type PromptResult,
  type PromptSpec,
} from '../game/round';
import { MAX_STRIKES, type Rank } from '../game/types';
import { estimateHint, KIND_LABEL, RANK_ENDING, rankHint, type HintView } from './copy';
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

/** Before the clock runs, fields say so. */
function closedReason(state: AppState): string {
  return state.phase === 'prompt' ? 'Survey closed' : ['welcome', 'arrival', 'ready', 'intro'].includes(state.phase) ? 'Stand by' : 'Survey closed';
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
  return currentPrompt(state).kind === 'rank' ? rankHint(state.last?.outcome ?? null) : estimateHint(state.refused);
}

/** The rank prompt's one search bar. */
export interface GuessFieldView {
  readonly enabled: boolean;
  readonly submitLabel: string;
  readonly fieldLabel: string;
  readonly placeholder: string;
  /** Why the field is shut, when it is. */
  readonly reason: string | null;
}

export function selectGuessField(state: AppState): GuessFieldView {
  const live = state.phase === 'prompt' && state.game !== null && !isFinished(state.game);
  return {
    enabled: live,
    submitLabel: 'Probe',
    fieldLabel: 'Search the top five',
    placeholder: 'Search the top five',
    reason: live ? null : closedReason(state),
  };
}

/* ------------------------------------------------------- estimate prompt */

export interface EstimateView {
  readonly question: string;
  readonly qualifier: string | undefined;
  readonly unit: string;
  readonly min: number;
  readonly max: number;
  readonly minLabel: string;
  readonly maxLabel: string;
  /** What the field currently reads as, or null. */
  readonly value: number | null;
  /** Where the slider's thumb sits, 0-1. Mid-scale until the player gives a number. */
  readonly position: number;
  /** Slider positions of each power of ten inside the range, for tick marks. */
  readonly marks: readonly number[];
  readonly enabled: boolean;
  readonly reason: string | null;
}

export function selectEstimate(state: AppState): EstimateView | null {
  const spec = currentPrompt(state);
  if (spec.kind !== 'estimate') return null;
  const e = spec.estimate;
  const value = parseEstimate(state.draft);
  const live = state.phase === 'prompt';
  return {
    question: e.question,
    qualifier: e.qualifier,
    unit: e.unit,
    min: e.min,
    max: e.max,
    minLabel: formatNumber(e.min),
    maxLabel: formatNumber(e.max),
    value,
    position: sliderPosition(value, e.min, e.max) ?? 0.5,
    marks: decades(e.min, e.max),
    enabled: live,
    reason: live ? null : closedReason(state),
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
  readonly qualifier: string | undefined;
  readonly points: number;
  readonly max: number;
  /** Round points so far, this prompt included. */
  readonly total: number;
  readonly totalMax: number;
  /** "3 / 7" */
  readonly position: string;
  /** The seventh prompt: Continue leads to the round results. */
  readonly last: boolean;
}

export type ScoreCardView =
  | (CardBase & {
      readonly kind: 'rank';
      readonly locked: string;
      readonly ending: string;
      readonly unit: string | null;
      readonly rows: readonly RankRow[];
    })
  | (CardBase & {
      readonly kind: 'estimate';
      readonly guess: string;
      readonly answer: string;
      readonly unit: string;
      readonly closeness: string;
      readonly guessPosition: number | null;
      readonly answerPosition: number;
      readonly marks: readonly number[];
      readonly minLabel: string;
      readonly maxLabel: string;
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
  if (!result || (state.phase !== 'score' && state.phase !== 'ending')) return null;
  const spec = currentPrompt(state);
  const base: CardBase = {
    question: spec.kind === 'rank' ? spec.survey.question : spec.estimate.question,
    qualifier: spec.kind === 'rank' ? spec.survey.qualifier : spec.estimate.qualifier,
    points: result.points,
    max: PROMPT_MAX,
    total: roundTotal(state.results),
    totalMax: ROUND_MAX,
    position: `${state.index + 1} / ${ROUND_SIZE}`,
    last: state.index + 1 >= ROUND_SIZE,
  };
  if (spec.kind === 'rank' && result.kind === 'rank') {
    return {
      ...base,
      kind: 'rank',
      locked: `${result.locked} / 5`,
      ending: RANK_ENDING[result.ended],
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
      guessPosition: sliderPosition(result.guess, e.min, e.max),
      answerPosition: sliderPosition(e.answer, e.min, e.max) ?? 0.5,
      marks: decades(e.min, e.max),
      minLabel: formatNumber(e.min),
      maxLabel: formatNumber(e.max),
    };
  }
  return null;
}

/* --------------------------------------------------------- round results */

export type ResultDetail =
  | { readonly kind: 'rank'; readonly pairs: ReadonlyArray<{ readonly rank: Rank; readonly yours: string | null; readonly truth: string }> }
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

export interface RoundResultsView {
  readonly rows: readonly ResultsRow[];
  readonly total: number;
  readonly max: number;
  readonly summary: readonly string[];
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
          pairs: spec.survey.items.map((item, i) => ({ rank: (i + 1) as Rank, yours: result.slots[i] ?? null, truth: item.name })),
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

  const summary = [`${state.results.length} / ${ROUND_SIZE}`];
  const be = bestEstimate(state.results);
  const bestE = be === null ? null : rows[be];
  if (bestE && bestE.detail.kind === 'estimate') summary.push(`Best estimate: ${bestE.question} ${bestE.detail.closeness}`);
  const br = bestRank(state.results);
  const bestR = br === null ? null : state.results[br];
  if (bestR && bestR.kind === 'rank' && br !== null) summary.push(`Best rank: ${rows[br]?.question} ${bestR.locked} / 5`);

  return { rows, total: roundTotal(state.results), max: ROUND_MAX, summary };
}
