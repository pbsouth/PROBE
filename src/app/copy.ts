/**
 * Every line of text the round shows about play. Rank-prompt copy never
 * says which way an answer ranks or whether it was on the list: a misplaced
 * guess reads exactly like a miss. A test holds all of it to that.
 */
import type { RankEnding } from '../game/round';
import type { GuessOutcome } from '../game/types';

export type HintTone = 'idle' | 'ok' | 'warn' | 'scan' | 'dim';

export interface HintView {
  readonly text: string;
  readonly tone: HintTone;
}

export const RANK_HINT = {
  idle: 'Name any of the top five. Each drops into its place.',
  locked: 'Verified.',
  /** Any guess that costs a strike, whatever the reason. */
  strike: 'Strike.',
  duplicate: 'Already probed.',
  ambiguous: 'Signal unclear. Be more specific.',
  closed: 'Survey closed.',
} as const;

export function rankHint(outcome: GuessOutcome | null): HintView {
  if (!outcome) return { text: RANK_HINT.idle, tone: 'idle' };
  switch (outcome.kind) {
    case 'locked':
      return { text: RANK_HINT.locked, tone: 'ok' };
    case 'misplaced':
    case 'miss':
      return { text: RANK_HINT.strike, tone: 'warn' };
    case 'duplicate':
      return { text: RANK_HINT.duplicate, tone: 'dim' };
    case 'ignored':
      switch (outcome.reason) {
        case 'ambiguous':
          return { text: RANK_HINT.ambiguous, tone: 'scan' };
        default:
          return { text: RANK_HINT.closed, tone: 'dim' };
      }
  }
}

export const ESTIMATE_HINT = {
  idle: 'Drag the slider or type a number, then probe.',
  refused: 'Digits only.',
} as const;

export function estimateHint(refused: number): HintView {
  return refused > 0 ? { text: ESTIMATE_HINT.refused, tone: 'warn' } : { text: ESTIMATE_HINT.idle, tone: 'idle' };
}

export const KIND_LABEL = { rank: 'Rank', estimate: 'Estimate' } as const;

/** The opening: a popup on every load, then a Begin key on the pad once it has arrived. */
export const OPENING = {
  title: 'Begin daily probe',
  body: 'A visiting alien has a survey about Earth: seven prompts, each against the clock. Watch it land.',
  ok: 'OK',
  readyTitle: 'Daily probe',
  readyLine: '7 prompts: 3 rank, 4 estimate',
  readyHint: 'The clock starts when you begin.',
  begin: 'Begin',
} as const;

/** How a rank prompt ended, as the score card says it. */
export const RANK_ENDING: Readonly<Record<RankEnding, string>> = {
  complete: 'All five verified',
  'struck-out': 'Three strikes',
  time: 'Time up',
};

export const HOW_TO = {
  lead: 'A visiting alien is surveying Earth. A round is seven prompts.',
  rules: [
    'Rank prompts: name the top five. Type a guess and probe. 60 seconds.',
    'Anything in the top five drops into its own slot. Anything else is a strike. Three strikes ends the prompt.',
    'Spelling is forgiving. Repeating yourself is free.',
    'Estimate prompts: drag the slider or type a number, then probe. 30 seconds. The closer, the more you score.',
    'Every prompt is worth up to 1000 points. A round is out of 7000.',
  ],
  keys: [
    ['Enter', 'probes.'],
    ['Esc', 'clears.'],
  ],
} as const;
