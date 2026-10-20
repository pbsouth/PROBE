/**
 * App state: the game (owned by the engine) plus everything the UI needs
 * around it. Actions mirror the engine; the reducer never decides a rule.
 */
import { LEXICON } from '../data/lexicon';
import { abandon, guess, isFinished, selectRank } from '../game/engine';
import { recordResult, type Stats } from '../game/stats';
import type { GameState, GuessOutcome, Rank, Survey } from '../game/types';

/**
 * arrival  the saucer is landing; the pad is on its way
 * playing  the form is live
 * ending   the round is over and its closing sequence is running
 * result   the result panel is showing
 */
export type Phase = 'arrival' | 'playing' | 'ending' | 'result';

export type Dialog = 'howto' | 'stats' | 'abandon';

/** The latest submitted guess, numbered so the UI can react to each one exactly once. */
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
  readonly day: number;
  readonly survey: Survey;
  readonly game: GameState;
  readonly stats: Stats;
  readonly phase: Phase;
  readonly draft: string;
  readonly last: LastGuess | null;
  readonly toast: Toast | null;
  readonly dialog: Dialog | null;
  /** Monotonic counter for guesses and toasts. */
  readonly seq: number;
}

export type Action =
  | { readonly type: 'select'; readonly rank: Rank }
  | { readonly type: 'draft'; readonly text: string }
  | { readonly type: 'submit' }
  | { readonly type: 'abandon' }
  | { readonly type: 'arrivalDone' }
  | { readonly type: 'endingDone' }
  | { readonly type: 'openDialog'; readonly dialog: Dialog }
  | { readonly type: 'closeDialog' }
  | { readonly type: 'toast'; readonly message: string }
  | { readonly type: 'toastDone'; readonly seq: number }
  | { readonly type: 'load'; readonly state: AppState };

export interface InitInput {
  readonly day: number;
  readonly survey: Survey;
  readonly game: GameState;
  readonly stats: Stats;
  /** Skip the arrival (already seen today, or reduced to nothing). */
  readonly skipArrival?: boolean;
}

export function initialState({ day, survey, game, stats, skipArrival = false }: InitInput): AppState {
  return {
    day,
    survey,
    game,
    stats,
    phase: isFinished(game) ? 'result' : skipArrival ? 'playing' : 'arrival',
    draft: '',
    last: null,
    toast: null,
    dialog: null,
    seq: 0,
  };
}

/** Outcomes after which the field keeps what was typed, so the player can fix it. */
const KEEPS_DRAFT = new Set(['ignored']);

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'select': {
      const game = selectRank(state.game, action.rank);
      return game === state.game ? state : { ...state, game };
    }
    case 'draft':
      return action.text === state.draft ? state : { ...state, draft: action.text };
    case 'submit': {
      if (state.phase !== 'playing') return state;
      const r = guess(state.game, state.survey, state.draft, LEXICON);
      if (r.outcome.kind === 'ignored' && r.outcome.reason === 'empty') return state;
      const seq = state.seq + 1;
      return finish({
        ...state,
        game: r.state,
        seq,
        last: { seq, outcome: r.outcome, typed: state.draft },
        draft: KEEPS_DRAFT.has(r.outcome.kind) ? state.draft : '',
      });
    }
    case 'abandon': {
      const game = abandon(state.game);
      if (game === state.game) return { ...state, dialog: null };
      return finish({ ...state, game, dialog: null, draft: '' });
    }
    case 'arrivalDone':
      return state.phase === 'arrival' ? { ...state, phase: 'playing' } : state;
    case 'endingDone':
      return state.phase === 'ending' ? { ...state, phase: 'result' } : state;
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
    case 'load':
      return action.state;
  }
}

/** When the game has just finished: record stats once and start the ending. */
function finish(state: AppState): AppState {
  if (!isFinished(state.game) || state.phase !== 'playing') return state;
  return { ...state, phase: 'ending', stats: recordResult(state.stats, state.game, state.day) };
}
