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
 *   results  every prompt, the total, Play again
 */
import { ESTIMATES } from '../data/estimates';
import { LEXICON } from '../data/lexicon';
import { SURVEYS } from '../data/surveys';
import { abandon, createGame, guessAnywhere, isFinished } from '../game/engine';
import {
  buildRound,
  estimateResult,
  parseEstimate,
  rankResult,
  secondsFor,
  ROUND_SIZE,
  type PromptResult,
  type PromptSpec,
  type RankEnding,
} from '../game/round';
import type { GameState, GuessOutcome } from '../game/types';
import { newRoundId } from '../game/random';

export type Phase = 'welcome' | 'arrival' | 'ready' | 'intro' | 'prompt' | 'ending' | 'score' | 'finish' | 'results';

export type Dialog = 'howto' | 'stats';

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
  | { readonly type: 'playAgain'; readonly seed: number; readonly roundId: string }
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
  /** A fixed lineup instead of one drawn from the seed (tests). */
  readonly prompts?: readonly PromptSpec[];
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

export function initialState({ day, seed, roundId = newRoundId(), skipArrival = false, prompts }: InitInput): AppState {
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
  const first = enterPrompt(base, 0);
  return skipArrival ? first : { ...first, phase: 'welcome' };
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
  return finishPrompt(state, estimateResult(spec.estimate, parseEstimate(state.draft)));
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
        if (parseEstimate(state.draft) === null) return { ...state, refused: state.refused + 1 };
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

    case 'playAgain': {
      if (state.phase !== 'results') return state;
      const fresh = { ...state, seed: action.seed, roundId: action.roundId, prompts: buildRound(action.seed, SURVEYS, ESTIMATES), results: [] };
      return enterPrompt(fresh, 0);
    }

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
