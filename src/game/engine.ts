/**
 * The rules. Every function is pure: it takes a state and returns a new one,
 * or the very same object when the action does nothing.
 *
 * Duplicates (never a strike):
 * - the item is already locked in a slot, or
 * - the same canonical answer was already a miss (rank does not matter), or
 * - the same item was already misplaced into this same slot.
 * Re-trying a misplaced item in a different slot is a new guess: that is the
 * point of the higher/lower hint.
 */
import { guessKey, matchGuess, type Lexicon, type MatchResult } from './match';
import {
  MAX_STRIKES,
  RANKS,
  type GameState,
  type GuessOutcome,
  type GuessRecord,
  type Rank,
  type Slot,
  type Survey,
  type Five,
} from './types';

export function createGame(survey: Survey): GameState {
  return {
    surveyId: survey.id,
    slots: RANKS.map((rank) => ({ rank, filled: null })) as unknown as Five<Slot>,
    strikes: [],
    history: [],
    selectedRank: 1,
    status: 'playing',
  };
}

export function isFinished(state: GameState): boolean {
  return state.status !== 'playing';
}

export function remainingStrikes(state: GameState): number {
  return MAX_STRIKES - state.strikes.length;
}

export function filledCount(state: GameState): number {
  return state.slots.filter((s) => s.filled !== null).length;
}

/** The lowest rank whose slot is still empty, or null when all five are filled. */
export function lowestEmptyRank(slots: Five<Slot>): Rank | null {
  return slots.find((s) => s.filled === null)?.rank ?? null;
}

/** Choose the slot the next guess is for. Ignored for a filled slot, the current slot, or a finished game. */
export function selectRank(state: GameState, rank: Rank): GameState {
  const taken = state.slots.some((s) => s.rank === rank && s.filled !== null);
  if (isFinished(state) || state.selectedRank === rank || taken) return state;
  return { ...state, selectedRank: rank };
}

/** Give up. The answers are revealed by the UI; nothing else changes. */
export function abandon(state: GameState): GameState {
  if (isFinished(state)) return state;
  return { ...state, status: 'abandoned', selectedRank: null };
}

export interface GuessResult {
  readonly state: GameState;
  readonly outcome: GuessOutcome;
}

export function guess(state: GameState, survey: Survey, text: string, lexicon: Lexicon): GuessResult {
  if (survey.id !== state.surveyId) throw new Error(`guess: survey ${survey.id} is not game ${state.surveyId}`);
  if (isFinished(state)) return { state, outcome: { kind: 'ignored', reason: 'finished' } };
  const rank = state.selectedRank;
  if (rank === null) return { state, outcome: { kind: 'ignored', reason: 'no-rank' } };

  return applyMatch(state, rank, text, matchGuess(text, survey, lexicon));
}

/** Applies one resolved spelling without running the matcher again. */
function applyMatch(state: GameState, rank: Rank, text: string, match: MatchResult): GuessResult {
  if (match.kind === 'empty') return { state, outcome: { kind: 'ignored', reason: 'empty' } };
  if (match.kind === 'ambiguous') {
    return { state, outcome: { kind: 'ignored', reason: 'ambiguous', candidates: match.names } };
  }

  const key = guessKey(match, text);
  const display = match.kind === 'unknown' ? match.text : match.name;
  const actualRank = match.kind === 'item' ? ((match.index + 1) as Rank) : null;

  const alreadyLocked = state.slots.some((s) => s.rank === actualRank && s.filled !== null);
  const alreadyLearned = state.history.some(
    (r) => r.key === key && (r.outcome === 'miss' || (r.outcome === 'misplaced' && r.rank === rank)),
  );
  if (alreadyLocked || alreadyLearned) {
    const record: GuessRecord = { text: display, key, rank, outcome: 'duplicate' };
    return {
      state: { ...state, history: [...state.history, record] },
      outcome: { kind: 'duplicate', rank, text: display },
    };
  }

  if (actualRank === rank) {
    const slots = state.slots.map((s) => (s.rank === rank ? { ...s, filled: display } : s)) as unknown as Five<Slot>;
    const record: GuessRecord = { text: display, key, rank, outcome: 'locked' };
    const next = lowestEmptyRank(slots);
    return {
      state: {
        ...state,
        slots,
        history: [...state.history, record],
        selectedRank: next,
        status: next === null ? 'won' : 'playing',
      },
      outcome: { kind: 'locked', rank, text: display },
    };
  }

  const history = state.history.length;
  if (actualRank !== null) {
    const direction = actualRank < rank ? 'higher' : 'lower';
    const record: GuessRecord = { text: display, key, rank, outcome: 'misplaced', actualRank, direction };
    return {
      state: strike({ ...state, history: [...state.history, record] }, history, 'misplaced'),
      outcome: { kind: 'misplaced', rank, actualRank, direction, text: display },
    };
  }

  const record: GuessRecord = { text: display, key, rank, outcome: 'miss' };
  return {
    state: strike({ ...state, history: [...state.history, record] }, history, 'miss'),
    outcome: { kind: 'miss', rank, text: display },
  };
}

/**
 * The single-search-bar rule: there is no slot to choose. An item on the list
 * drops straight into its own slot; anything else is a miss. Locks, strikes,
 * duplicates and spelling use the same rules as `guess`, so this can never
 * produce a misplaced outcome. Selection is not used and stays null.
 */
export function guessAnywhere(state: GameState, survey: Survey, text: string, lexicon: Lexicon): GuessResult {
  if (survey.id !== state.surveyId || isFinished(state)) return guess(state, survey, text, lexicon);
  const match = matchGuess(text, survey, lexicon);
  // Aim the guess at the item's own slot, or at any open slot for a miss.
  const aim = match.kind === 'item' ? ((match.index + 1) as Rank) : lowestEmptyRank(state.slots);
  if (aim === null) return { state, outcome: { kind: 'ignored', reason: 'no-rank' } };
  const r = applyMatch({ ...state, selectedRank: aim }, aim, text, match);
  if (r.outcome.kind === 'ignored') return { state, outcome: r.outcome };
  return { state: { ...r.state, selectedRank: null }, outcome: r.outcome };
}

function strike(state: GameState, guessIndex: number, kind: 'miss' | 'misplaced'): GameState {
  const strikes = [...state.strikes, { guess: guessIndex, kind }];
  const lost = strikes.length >= MAX_STRIKES;
  return { ...state, strikes, status: lost ? 'lost' : 'playing', selectedRank: lost ? null : state.selectedRank };
}

/** Strikes recomputed from history alone. Always equal to state.strikes; tests hold the engine to that. */
export function strikesFromHistory(history: readonly GuessRecord[]): GameState['strikes'] {
  return history.flatMap((r, i) =>
    r.outcome === 'miss' || r.outcome === 'misplaced' ? [{ guess: i, kind: r.outcome }] : [],
  );
}
