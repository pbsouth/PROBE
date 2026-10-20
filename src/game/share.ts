/**
 * Share text for the day's round. Spoiler-free: how each prompt went, in the
 * order played, never the answers.
 *
 *   PROBE #2  4,210 / 7,000
 *   ■■■■□ Estimate 812
 *   ■■■□□ Rank 600
 *   ...
 *   probe-ee546.web.app
 *
 * Every prompt gets five cells: the slots found on a rank prompt, or an
 * estimate's points in fifths of 1000 (rounded). ■ filled, □ empty.
 */
import { POINTS_PER_SLOT, PROMPT_MAX, roundTotal, ROUND_MAX, type PromptResult } from './round';

export const SHARE_URL = 'probe-ee546.web.app';

export const SHARE_CELL = { on: '■', off: '□' } as const;

/** Every character share text may contain: printable ASCII, newline, and the two cell squares. */
export const SHARE_ALLOWED = /^[\x20-\x7E\n■□]*$/;

const CELLS = PROMPT_MAX / POINTS_PER_SLOT;
const LABEL = { rank: 'Rank', estimate: 'Estimate' } as const;
const number = (n: number) => n.toLocaleString('en-US');

export interface ShareInput {
  readonly day: number;
  readonly results: readonly PromptResult[];
  readonly url?: string;
}

/** Five cells for one prompt: slots found, or points in fifths. */
export function cells(result: PromptResult): string {
  const filled = result.kind === 'rank' ? result.locked : Math.round(result.points / POINTS_PER_SLOT);
  const on = Math.max(0, Math.min(CELLS, filled));
  return SHARE_CELL.on.repeat(on) + SHARE_CELL.off.repeat(CELLS - on);
}

export function shareText({ day, results, url = SHARE_URL }: ShareInput): string {
  const head = `PROBE #${day}  ${number(roundTotal(results))} / ${number(ROUND_MAX)}`;
  const lines = results.map((r) => `${cells(r)} ${LABEL[r.kind]} ${number(r.points)}`);
  return [head, ...lines, url].join('\n');
}
