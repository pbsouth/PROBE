/**
 * Round state: seven prompts played one after another, each scored, then the
 * round's results. Rank guesses go through the engine unchanged; estimates
 * and the round itself go through game/round.ts. The reducer never decides
 * a rule itself.
 *
 * Opening, on every load:
 *   welcome  the BEGIN DAILY PROBE popup, over an empty night
 *   arrival  the saucer lands and hands over the pad
 *   ready    the pad waits with a Begin key; nothing is timed yet
 * Phases, per prompt:
 *   intro    the prompt prints onto the pad; the clock waits at full
 *   prompt   live; the clock runs
 *   ending   the prompt is over and its closing beat plays
 *   score    the prompt's score card, waiting for Continue
 * then, after the seventh:
 *   finish   the surveyor boards and departs; no clock or scoring runs
 *   results  every prompt, the total, and the wait for tomorrow's round
 *
 * One round a day. A reload restores the day from its save: a finished round
 * opens on its results, a live prompt carries on with its clock (which kept
 * running), and a round between prompts opens again and resumes where it was.
 */
import { ESTIMATES } from '../data/estimates';
import { LEXICON } from '../data/lexicon';
import { SURVEYS } from '../data/surveys';
import { abandon, createGame, guessAnywhere, isFinished } from '../game/engine';
import {
  buildRound,
  estimateResult,
  rankResult,
  readEstimate,
  secondsFor,
  ROUND_SIZE,
  type PromptResult,
  type PromptSpec,
  type RankEnding,
} from '../game/round';
import type { GameState, GuessOutcome } from '../game/types';
import { newRoundId } from '../game/random';
import type { SavedLive } from '../storage';

export type Phase = 'welcome' | 'arrival' | 'ready' | 'intro' | 'prompt' | 'ending' | 'score' | 'finish' | 'results';

export type Dialog = 'howto' | 'stats' | 'tip';

/** The latest judged rank guess, numbered so the UI can react to each one exactly once. */
export interface LastGuess {
  readonly seq: number;
  readonly outcome: GuessOutcome;
  /** What the player typed, before canonicalisation. Motion lifts these letters out of the field. */
  readonly typed: string;
}

export interface Toast {
  readonly seq: number;
  readonly message: string;
}

export interface AppState {
  /** Set dressing: the day mark in the header, and the seed for the landing site. */
  readonly day: number;
  readonly seed: number;
  readonly roundId: string;
  readonly prompts: readonly PromptSpec[];
  /** The prompt being played or scored, 0-6. */
  readonly index: number;
  readonly results: readonly PromptResult[];
  readonly phase: Phase;
  /** The live rank game, or null on an estimate prompt. */
  readonly game: GameState | null;
  /** The rank guess or the estimate being typed. */
  readonly draft: string;
  /** When the clock runs out (epoch ms), while a prompt is live. */
  readonly deadline: number | null;
  readonly last: LastGuess | null;
  /** Bumped when an estimate submit is refused (not a number), so the hint can say so again. */
  readonly refused: number;
  readonly toast: Toast | null;
  readonly dialog: Dialog | null;
  readonly seq: number;
}

export type Action =
  | { readonly type: 'welcomeDone' }
  | { readonly type: 'arrivalDone' }
  | { readonly type: 'begin' }
  | { readonly type: 'introDone'; readonly now: number }
  | { readonly type: 'draft'; readonly text: string }
  | { readonly type: 'submit' }
  | { readonly type: 'skipRank'; readonly now: number }
  | { readonly type: 'timeUp' }
  | { readonly type: 'endingDone' }
  | { readonly type: 'finishDone' }
  | { readonly type: 'continue' }
  | { readonly type: 'openDialog'; readonly dialog: Dialog }
  | { readonly type: 'closeDialog' }
  | { readonly type: 'toast'; readonly message: string }
  | { readonly type: 'toastDone'; readonly seq: number };

export interface InitInput {
  readonly day: number;
  readonly seed: number;
  readonly roundId?: string;
  /** Skip the popup, the arrival and the Begin key, and go straight to the first prompt. */
  readonly skipArrival?: boolean;
  /** The day's lineup. Without one, the round is drawn from the seed. */
  readonly prompts?: readonly PromptSpec[];
  /** Today's saved progress, to resume. Anything that does not fit the lineup is ignored. */
  readonly saved?: { readonly results: readonly unknown[]; readonly live: SavedLive | null } | null;
  /** The time a saved live prompt is judged against (epoch ms). */
  readonly now?: number;
}

/** The prompt being played or scored. */
export function currentPrompt(state: AppState): PromptSpec {
  return state.prompts[state.index] as PromptSpec;
}

function enterPrompt(state: AppState, index: number): AppState {
  const spec = state.prompts[index] as PromptSpec;
  return {
    ...state,
    index,
    phase: 'intro',
    // One search bar: no slot is ever selected.
    game: spec.kind === 'rank' ? { ...createGame(spec.survey), selectedRank: null } : null,
    draft: '',
    deadline: null,
    last: null,
    refused: 0,
  };
}

export function initialState({ day, seed, roundId = newRoundId(), skipArrival = false, prompts, saved, now = Date.now() }: InitInput): AppState {
  const base: AppState = {
    day,
    seed,
    roundId,
    prompts: prompts ?? buildRound(seed, SURVEYS, ESTIMATES),
    index: 0,
    results: [],
    phase: 'arrival',
    game: null,
    draft: '',
    deadline: null,
    last: null,
    refused: 0,
    toast: null,
    dialog: null,
    seq: 0,
  };
  const results = saved ? restoreResults(base.prompts, saved.results) : [];
  if (results.length >= ROUND_SIZE) {
    return { ...base, results: results.slice(0, ROUND_SIZE), index: ROUND_SIZE - 1, phase: 'results' };
  }
  const next = enterPrompt({ ...base, results }, results.length);
  // Live progress belongs after the complete saved prefix. If a result was
  // rejected, its replacement prompt must start fresh with its own clock.
  if (saved?.live && results.length === saved.results.length) return resumeLive(next, saved.live, now);
  return skipArrival ? next : { ...next, phase: 'welcome' };
}

/** A prompt that was live when the page closed: back in play, or scored if its time ran out meanwhile. */
function resumeLive(state: AppState, live: SavedLive, now: number): AppState {
  const spec = currentPrompt(state);
  let game = state.game;
  if (spec.kind === 'rank' && game) {
    for (const text of live.guesses) game = guessAnywhere(game, spec.survey, text, LEXICON).state;
  }
  const resumed: AppState = {
    ...state,
    phase: 'prompt',
    game,
    draft: spec.kind === 'estimate' ? live.draft : '',
    deadline: live.deadline,
  };
  if (game && isFinished(game)) {
    return { ...finishRank(resumed, game, game.status === 'won' ? 'complete' : 'struck-out'), phase: 'score' };
  }
  if (now < live.deadline) return resumed;
  // The clock ran out while away: score it as time up and show the card.
  return { ...reducer(resumed, { type: 'timeUp' }), phase: 'score' };
}

const ENDINGS: ReadonlySet<string> = new Set<RankEnding>(['complete', 'struck-out', 'time', 'skipped']);

/**
 * Saved results, re-checked against the day's lineup and re-scored by the
 * rules. Stops at the first one that does not fit, so a damaged save
 * resumes from the last good prompt instead of trusting a bad score.
 */
export function restoreResults(prompts: readonly PromptSpec[], raw: readonly unknown[]): PromptResult[] {
  const out: PromptResult[] = [];
  for (let i = 0; i < Math.min(raw.length, prompts.length); i++) {
    const spec = prompts[i] as PromptSpec;
    const r = raw[i] as Record<string, unknown> | null;
    if (!r || typeof r !== 'object') break;
    if (spec.kind === 'estimate') {
      const guess = r.guess;
      if (r.kind !== 'estimate' || r.estimateId !== spec.estimate.id) break;
      if (guess !== null && (typeof guess !== 'number' || !Number.isFinite(guess) || guess < 0)) break;
      out.push(estimateResult(spec.estimate, guess as number | null));
      continue;
    }
    const slots = r.slots;
    if (r.kind !== 'rank' || r.surveyId !== spec.survey.id || typeof r.ended !== 'string' || !ENDINGS.has(r.ended)) break;
    if (!Array.isArray(slots) || slots.length !== spec.survey.items.length) break;
    if (!slots.every((name, k) => name === null || name === spec.survey.items[k]?.name)) break;
    let game = createGame(spec.survey);
    game = { ...game, slots: game.slots.map((slot, k) => ({ ...slot, filled: slots[k] as string | null })) as unknown as GameState['slots'] };
    out.push(rankResult(spec.survey, game, r.ended as RankEnding));
  }
  return out;
}

/** What to save for today: finished prompts, and the live one's guesses and clock. */
export function savedProgress(state: AppState): { results: readonly PromptResult[]; live: SavedLive | null } {
  const live =
    state.phase === 'prompt' && state.deadline !== null
      ? {
          // Repeats do not change the game. Omitting them keeps a long run of
          // free guesses within the save limit without losing locks or strikes.
          guesses: state.game?.history.filter((h) => h.outcome !== 'duplicate').map((h) => h.text) ?? [],
          draft: state.draft,
          deadline: state.deadline,
        }
      : null;
  return { results: state.results, live };
}

/** Closes the live prompt with its result and starts its ending beat. */
function finishPrompt(state: AppState, result: PromptResult, extra: Partial<AppState> = {}): AppState {
  return { ...state, ...extra, results: [...state.results, result], deadline: null, phase: 'ending' };
}

function finishRank(state: AppState, game: GameState, ended: RankEnding, extra: Partial<AppState> = {}): AppState {
  const spec = currentPrompt(state);
  if (spec.kind !== 'rank') return state;
  return finishPrompt(state, rankResult(spec.survey, game, ended), { ...extra, game });
}

function finishEstimate(state: AppState): AppState {
  const spec = currentPrompt(state);
  if (spec.kind !== 'estimate') return state;
  return finishPrompt(state, estimateResult(spec.estimate, readEstimate(state.draft, spec.estimate.decimals)));
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'welcomeDone':
      return state.phase === 'welcome' ? { ...state, phase: 'arrival' } : state;

    case 'arrivalDone':
      return state.phase === 'arrival' ? { ...state, phase: 'ready' } : state;

    case 'begin':
      return state.phase === 'ready' ? { ...state, phase: 'intro' } : state;

    case 'introDone': {
      if (state.phase !== 'intro') return state;
      const seconds = secondsFor(currentPrompt(state).kind);
      return { ...state, phase: 'prompt', deadline: action.now + seconds * 1000 };
    }

    case 'draft':
      return action.text === state.draft ? state : { ...state, draft: action.text };

    case 'submit': {
      if (state.phase !== 'prompt') return state;
      const spec = currentPrompt(state);
      if (spec.kind === 'estimate') {
        // Probing early needs a number; an empty or garbled field is refused, not scored as 0.
        if (readEstimate(state.draft, spec.estimate.decimals) === null) return { ...state, refused: state.refused + 1 };
        return finishEstimate(state);
      }
      if (!state.game) return state;
      const r = guessAnywhere(state.game, spec.survey, state.draft, LEXICON);
      if (r.outcome.kind === 'ignored' && r.outcome.reason === 'empty') return state;
      const seq = state.seq + 1;
      const next: AppState = {
        ...state,
        game: r.state,
        seq,
        last: { seq, outcome: r.outcome, typed: state.draft },
        draft: r.outcome.kind === 'ignored' ? state.draft : '',
      };
      if (!isFinished(r.state)) return next;
      return finishRank(next, r.state, r.state.status === 'won' ? 'complete' : 'struck-out');
    }

    case 'skipRank': {
      if (state.phase !== 'prompt' || currentPrompt(state).kind !== 'rank' || !state.game) return state;
      // A delayed clock callback must not turn an expired prompt into an early skip.
      const ended = state.deadline !== null && action.now >= state.deadline ? 'time' : 'skipped';
      return finishRank(state, abandon(state.game), ended, { draft: '' });
    }

    case 'timeUp': {
      if (state.phase !== 'prompt') return state;
      if (currentPrompt(state).kind === 'estimate') return finishEstimate(state);
      if (!state.game) return state;
      // The pad freezes as it is: the engine closes the game without touching locks or strikes.
      return finishRank(state, abandon(state.game), 'time', { draft: '' });
    }

    case 'endingDone':
      return state.phase === 'ending' ? { ...state, phase: 'score' } : state;

    case 'continue':
      if (state.phase !== 'score') return state;
      return state.index + 1 < ROUND_SIZE ? enterPrompt(state, state.index + 1) : { ...state, phase: 'finish' };

    case 'finishDone':
      return state.phase === 'finish' ? { ...state, phase: 'results' } : state;

    case 'openDialog':
      return { ...state, dialog: action.dialog };
    case 'closeDialog':
      return state.dialog === null ? state : { ...state, dialog: null };
    case 'toast': {
      const seq = state.seq + 1;
      return { ...state, seq, toast: { seq, message: action.message } };
    }
    case 'toastDone':
      return state.toast?.seq === action.seq ? { ...state, toast: null } : state;
  }
}
