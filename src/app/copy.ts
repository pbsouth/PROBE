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
  idle: '',
  locked: 'Verified.',
  /** The fifth answer: the whole form is verified. */
  complete: 'All five verified.',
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
  idle: '',
  refused: 'Digits only.',
} as const;

export function estimateHint(refused: number): HintView {
  return refused > 0 ? { text: ESTIMATE_HINT.refused, tone: 'warn' } : { text: ESTIMATE_HINT.idle, tone: 'idle' };
}

export const KIND_LABEL = { rank: 'Rank', estimate: 'Estimate' } as const;

/** The stamp on the finished round: the share text's own header. */
export function resultsStamp(day: number): string {
  return `PROBE #${day}`;
}

/** A number on the estimate slider's scale, shortened to fit under its tick: "20M". */
export function decadeLabel(value: number): string {
  if (value >= 1e12) return `${(value / 1e12).toLocaleString('en-US')}T`;
  if (value >= 1e9) return `${value / 1e9}B`;
  if (value >= 1e6) return `${value / 1e6}M`;
  if (value >= 1e3) return `${value / 1e3}K`;
  return String(value);
}

/** The opening: a popup on every load, then a Begin key on the pad once it has arrived. */
export const OPENING = {
  title: 'Begin daily probe',
  body: 'A visiting alien has a survey about Earth',
  ok: 'OK',
  readyTitle: 'Daily probe',
  begin: 'Begin',
  /** The same day's round, picked up between prompts after a reload. */
  resumeTitle: 'Resume probe',
  resumeBody: 'The survey is waiting where you left it',
  resume: 'Resume',
} as const;

/** A date with nothing scheduled. The live-site check in scripts/archive.mjs looks for this title in the bundle. */
export const CLOSED = {
  title: 'Closed for maintenance',
  body: 'The probe is being serviced. Check back tomorrow',
  ok: 'OK',
  padTitle: 'Closed for maintenance',
  padBody: 'No survey today',
} as const;

/** The results dock: the wait for tomorrow, and the share key. */
export const NEXT_DAY = {
  waiting: 'Next probe',
  ready: 'New probe ready',
  begin: 'Begin',
  share: 'Share',
} as const;

/** How a rank prompt ended, as the score card says it. */
export const RANK_ENDING: Readonly<Record<RankEnding, string>> = {
  complete: 'All five verified',
  'struck-out': 'Three strikes',
  time: 'Time up',
  skipped: 'Skipped',
};

/** The badge beside a celebrated score: perfect, or an estimate within 5%. */
export const FANFARE_LABEL = { max: 'Max', close: 'Close' } as const;

export const HOW_TO = {
  lead: 'A visiting alien is surveying Earth. One round a day, seven prompts, the same for everyone. A new round arrives at midnight Eastern.',
  rules: [
    'Rank prompts: name the top five. Type a guess and probe. 60 seconds.',
    'Anything in the top five drops into its own slot. Anything else is a strike. Three strikes ends the prompt.',
    'Spelling is forgiving. Repeats are free. Skip keeps your points.',
    'Estimate prompts: drag the slider or type a number, then probe. 30 seconds. The closer, the more you score.',
    'Every prompt is worth up to 1000 points. A round is out of 7000.',
  ],
  keys: [
    ['Enter', 'probes.'],
    ['Esc', 'clears.'],
  ],
} as const;
