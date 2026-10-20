/**
 * Share text. Spoiler-free: it shows how the survey went, never the answers.
 *
 *   PROBE #12
 *   Biggest countries
 *   [1][2][^][x][ ]
 *   strikes ▣■□
 *   probe.game
 *
 * Cells, in rank order:
 *   [3]  locked (the rank number itself)
 *   [^]  an item that ranks higher was probed here (misplaced)
 *   [v]  an item that ranks lower was probed here (misplaced)
 *   [x]  a guess here was not on the list
 *   [ ]  never verified
 * A slot shows its best news: locked, then its latest misplaced, then miss.
 *
 * Strike line, in the order the strikes happened:
 *   ■ not on the list   ▣ on the list, wrong slot   □ strike left unused
 */
import { RANKS, type GameState, type Survey } from './types';

export const SHARE_URL = 'probe.game';

export const STRIKE_GLYPH = { miss: '■', misplaced: '▣', unused: '□' } as const;

/** Every character share text may contain: printable ASCII, newline, and the three strike squares. */
export const SHARE_ALLOWED = /^[\x20-\x7E\n■□▣]*$/;

export interface ShareInput {
  readonly day: number;
  readonly survey: Survey;
  readonly state: GameState;
  readonly url?: string;
}

export function shareText({ day, survey, state, url = SHARE_URL }: ShareInput): string {
  const cells = RANKS.map((rank) => `[${cell(state, rank)}]`).join('');
  const used = state.strikes.map((s) => STRIKE_GLYPH[s.kind]).join('');
  const unused = STRIKE_GLYPH.unused.repeat(Math.max(0, 3 - state.strikes.length));
  const strikeLine = `strikes ${used}${unused}${state.status === 'abandoned' ? '  abandoned' : ''}`;
  return [`PROBE #${day}`, survey.question, cells, strikeLine, url].join('\n');
}

function cell(state: GameState, rank: number): string {
  if (state.slots.some((s) => s.rank === rank && s.filled !== null)) return String(rank);
  const here = state.history.filter((r) => r.rank === rank);
  const misplaced = here.filter((r) => r.outcome === 'misplaced').at(-1);
  if (misplaced) return misplaced.direction === 'higher' ? '^' : 'v';
  if (here.some((r) => r.outcome === 'miss')) return 'x';
  return ' ';
}
