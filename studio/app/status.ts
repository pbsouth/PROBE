/**
 * What players see on probedaily.com against what is filled here, in words:
 * the strip at the top of every page and the Publish dialog.
 */
import type { Day, Overview } from './api';
import { shortDate } from './dates';

export type SiteStatus = { tone: 'bad' | 'warn' | 'good'; text: string; action: 'publish' | 'ideas' | null };

const RANKS = 3;
const ESTIMATES = 4;

/** What a day still lacks: "3 rank and 4 estimate prompts", "1 rank prompt". */
export function needText(day: { prompts: { kind: string }[] }): string {
  const ranks = Math.max(0, RANKS - day.prompts.filter((p) => p.kind === 'rank').length);
  const estimates = Math.max(0, ESTIMATES - day.prompts.filter((p) => p.kind === 'estimate').length);
  const parts = [ranks && `${ranks} rank`, estimates && `${estimates} estimate`].filter(Boolean);
  if (!parts.length) return 'nothing more';
  return `${parts.join(' and ')} ${ranks + estimates === 1 ? 'prompt' : 'prompts'}`;
}

const nextKey = (key: string) => {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** Runs of calendar days that follow one another, as [first, last]. */
export function dateRanges(keys: string[]): [string, string][] {
  const ranges: [string, string][] = [];
  for (const key of [...keys].sort()) {
    const last = ranges.at(-1);
    if (last && nextKey(last[1]) === key) last[1] = key;
    else ranges.push([key, key]);
  }
  return ranges;
}

/** "Fri, Nov 27 to Sat, Nov 28; Mon, Nov 30". */
export const rangeText = (ranges: [string, string][]) =>
  ranges.map(([a, b]) => (a === b ? shortDate(a) : `${shortDate(a)} to ${shortDate(b)}`)).join('; ');

const closedHere = (d: Day) => d.status === 'empty' || d.status === 'draft';

/** The one line every page leads with, and the action that fixes it. */
export function siteStatus(o: Overview): SiteStatus {
  if (!o.live.ok) return { tone: 'warn', text: 'The live site could not be read, so what players see is unknown.', action: null };
  const [today, ...ahead] = o.days;
  if (!today) return { tone: 'warn', text: 'No days to show.', action: null };
  if (today.source === 'closed') {
    return today.status === 'changed'
      ? { tone: 'bad', text: `Players see Closed for maintenance today. Publish to open Day ${today.day}.`, action: 'publish' }
      : { tone: 'bad', text: `Players see Closed for maintenance today. It needs ${needText(today)} before it can open.`, action: 'ideas' };
  }
  if (today.status === 'changed') {
    return { tone: 'warn', text: 'Today is changed here but not on the site. Publishing swaps the puzzle players are on.', action: 'publish' };
  }
  const tomorrow = ahead[0];
  if (tomorrow && closedHere(tomorrow)) {
    return { tone: 'warn', text: `Live today. Tomorrow (${shortDate(tomorrow.date)}) is closed: it needs ${needText(tomorrow)}.`, action: 'ideas' };
  }
  const pending = ahead.filter((d) => d.status === 'changed');
  if (pending.length === 1) return { tone: 'warn', text: `${shortDate(pending[0]!.date)} is filled but not on the site. Publish to put it live.`, action: 'publish' };
  if (pending.length > 1) return { tone: 'warn', text: `${pending.length} days are filled but not on the site. Publish to put them live.`, action: 'publish' };
  const gap = ahead.findIndex((d) => d.status !== 'live');
  const through = gap === -1 ? ahead.at(-1) : ahead[gap - 1];
  const after = gap === -1 ? '' : ` ${shortDate(ahead[gap]!.date)} is closed so far.`;
  return { tone: 'good', text: through ? `Live through ${shortDate(through.date)}.${after}` : `Live today.${after}`, action: null };
}

/** The Publish dialog, line by line: what goes live first, today, what stays closed, and the safety net. */
export function publishSummary(o: Overview): string[] {
  const [today, ...ahead] = o.days;
  const changedAhead = ahead.filter((d) => d.status === 'changed').map((d) => d.date);
  const live = [
    ...(today?.status === 'changed' ? [`today (${shortDate(today.date)})`] : []),
    ...(changedAhead.length ? [rangeText(dateRanges(changedAhead))] : []),
  ];
  const todayLine = !today ? ''
    // Unread, the site may well have a puzzle on today: warn as if it does.
    : today.status === 'changed' && !o.live.ok ? 'If players have a puzzle today, it changes for everyone, and anyone partway through starts the new one.'
    : today.status === 'changed' ? (today.source === 'closed' ? 'Today is closed on the site now. Publishing opens it.' : "Today's puzzle changes for everyone. Anyone partway through it starts the new one.")
      : today.source !== 'closed' && (today.status === 'today' || today.status === 'draft') ? "Today's puzzle stays as players have it."
        : 'Today stays closed: it is not filled.';
  const closed = ahead.filter(closedHere).map((d) => d.date);
  return [
    ...(o.live.ok ? [] : ['The live site could not be read, so what players see today is unknown.']),
    // Unread, the site may already have some of these days, so they are not called new.
    live.length ? `${o.live.ok ? 'Goes live' : 'Publishes every filled day'}: ${live.join('; ')}.` : 'No day has changed since the last publish.',
    todayLine,
    closed.length ? `Stays closed (not filled): ${rangeText(dateRanges(closed))}.` : '',
    'Checks run first. If any fails, nothing is published.',
  ].filter(Boolean);
}
