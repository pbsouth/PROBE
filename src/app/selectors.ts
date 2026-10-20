/**
 * View models. Components render these and never compute a rule themselves.
 */
import { filledCount, isFinished, remainingStrikes } from '../game/engine';
import { shareText } from '../game/share';
import { winRate } from '../game/stats';
import { MAX_STRIKES, RANKS, type GameStatus, type GuessOutcome, type Rank } from '../game/types';
import type { AppState } from './reducer';

export interface SlotView {
  readonly rank: Rank;
  /** Locked answer, or null. */
  readonly name: string | null;
  readonly selected: boolean;
  readonly locked: boolean;
  /** Rank 1 wears the rare accent. */
  readonly rare: boolean;
  /** Whether choosing this slot would do anything. */
  readonly selectable: boolean;
  readonly label: string;
}

export function selectSlots(state: AppState): SlotView[] {
  const { game, phase } = state;
  return game.slots.map((slot) => {
    const locked = slot.filled !== null;
    const selected = game.selectedRank === slot.rank;
    const label = locked
      ? `Rank ${slot.rank}, verified: ${slot.filled}`
      : `Rank ${slot.rank}, empty${selected ? ', selected' : ''}`;
    return {
      rank: slot.rank,
      name: slot.filled,
      selected,
      locked,
      rare: slot.rank === 1,
      selectable: phase === 'playing' && !locked && !isFinished(game),
      label,
    };
  });
}

export type LampState = 'lit' | 'dead';

export interface StrikesView {
  readonly lamps: readonly LampState[];
  readonly left: number;
  readonly label: string;
}

/** Lamps are lit while the strike is still available; they die left to right as strikes are spent. */
export function selectStrikes(state: AppState): StrikesView {
  const left = remainingStrikes(state.game);
  const used = MAX_STRIKES - left;
  return {
    lamps: Array.from({ length: MAX_STRIKES }, (_, i) => (i < used ? 'dead' : 'lit')),
    left,
    label: `${left} of ${MAX_STRIKES} strikes left`,
  };
}

export type HintTone = 'idle' | 'ok' | 'warn' | 'scan' | 'dim';

export interface HintView {
  readonly text: string;
  readonly tone: HintTone;
}

export function hintFor(outcome: GuessOutcome | null): HintView {
  if (!outcome) return { text: 'Pick a slot, then probe.', tone: 'idle' };
  switch (outcome.kind) {
    case 'locked':
      return { text: `Verified. ${outcome.text} is #${outcome.rank}.`, tone: 'ok' };
    case 'misplaced':
      return { text: `On the list. Ranks ${outcome.direction}.`, tone: 'warn' };
    case 'miss':
      return { text: 'Not on the list.', tone: 'warn' };
    case 'duplicate':
      return { text: 'Already probed.', tone: 'dim' };
    case 'ignored':
      switch (outcome.reason) {
        case 'ambiguous':
          return { text: 'Signal unclear. Be more specific.', tone: 'scan' };
        case 'no-rank':
          return { text: 'Pick a slot first.', tone: 'dim' };
        default:
          return { text: 'Survey closed.', tone: 'dim' };
      }
  }
}

export function selectHint(state: AppState): HintView {
  return hintFor(state.last?.outcome ?? null);
}

export interface GuessFieldView {
  readonly enabled: boolean;
  readonly rank: Rank | null;
  readonly submitLabel: string;
  readonly submitName: string;
  readonly fieldLabel: string;
  readonly placeholder: string;
  /** Why the field is shut, when it is. */
  readonly reason: string | null;
}

export function selectGuessField(state: AppState): GuessFieldView {
  const rank = state.game.selectedRank;
  const closed = isFinished(state.game) || state.phase !== 'playing';
  const reason = closed ? 'Survey closed' : rank === null ? 'Pick a slot first' : null;
  return {
    enabled: reason === null,
    rank,
    submitLabel: rank === null ? 'Probe' : `Probe #${rank}`,
    submitName: rank === null ? 'Probe' : `Probe rank ${rank}`,
    fieldLabel: rank === null ? 'Guess' : `Guess for rank ${rank}`,
    placeholder: rank === null ? '' : `Guess #${rank}`,
    reason,
  };
}

export interface ResultRow {
  readonly rank: Rank;
  readonly name: string;
  readonly value: string | null;
  /** Locked by the player during the round. */
  readonly found: boolean;
}

export interface ResultView {
  readonly status: Exclude<GameStatus, 'playing'>;
  readonly stamp: string;
  readonly rows: readonly ResultRow[];
  readonly unit: string | null;
  readonly strikesUsed: number;
  readonly found: number;
  readonly source: string | null;
  readonly summary: string;
}

/** Outcome stamps, two lines so the big stamp fits a phone. */
const STAMP: Record<ResultView['status'], string> = {
  won: 'Survey\ncomplete',
  lost: 'Survey\nterminated',
  abandoned: 'Survey\nabandoned',
};

export function selectResult(state: AppState): ResultView | null {
  const { game, survey } = state;
  if (game.status === 'playing') return null;
  const strikesUsed = MAX_STRIKES - remainingStrikes(game);
  const found = filledCount(game);
  return {
    status: game.status,
    stamp: STAMP[game.status],
    rows: RANKS.map((rank) => {
      const item = survey.items[rank - 1];
      return {
        rank,
        name: item?.name ?? '',
        value: item?.value ?? null,
        found: game.slots.some((s) => s.rank === rank && s.filled !== null),
      };
    }),
    unit: survey.unit ?? null,
    strikesUsed,
    found,
    source: survey.source ? `${survey.source}${survey.asOf ? `, ${survey.asOf}` : ''}` : null,
    summary: `${found} of 5 verified, ${strikesUsed} of ${MAX_STRIKES} strikes used`,
  };
}

export interface StatsSummary {
  readonly played: number;
  readonly winRate: number;
  readonly currentStreak: number;
  readonly bestStreak: number;
}

export function selectStatsSummary(state: AppState): StatsSummary {
  const { stats } = state;
  return {
    played: stats.played,
    winRate: winRate(stats),
    currentStreak: stats.currentStreak,
    bestStreak: stats.bestStreak,
  };
}

export function selectShareText(state: AppState): string | null {
  return isFinished(state.game) ? shareText({ day: state.day, survey: state.survey, state: state.game }) : null;
}
