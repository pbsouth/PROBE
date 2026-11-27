/**
 * What is worth telling the editor when they are not looking: a batch of
 * write-ups has finished, or a day has filled and can be published. The
 * Studio only says so; it never publishes by itself.
 */
import type { Overview, WriterState } from './api';
import { shortDate } from './dates';

const busy = (w: WriterState) => w.active.length + w.waiting.length > 0;

/**
 * Follows the write-up queue from poll to poll. `since` is when the running
 * batch began (the newest landing before it), kept until the queue goes idle;
 * then the notice sums up everything that landed since: "Write-ups finished:
 * 1 verified, 1 needs a look, 1 failed." Opened mid-batch, it counts from then.
 */
export function watchWriteUps(since: number | null, prev: WriterState | null, next: WriterState): { since: number | null; notice: string | null } {
  if (busy(next)) return { since: since ?? ((prev && !busy(prev) ? prev.recent[0]?.at : next.recent[0]?.at) ?? 0), notice: null };
  if (since === null) return { since: null, notice: null };
  const fresh = next.recent.filter((r) => r.at > since);
  if (!fresh.length) return { since: null, notice: null };
  const count = (outcome: string) => fresh.filter((r) => r.outcome === outcome).length;
  const parts = [
    count('ready') && `${count('ready')} verified`,
    count('unverified') && `${count('unverified')} needs a look`,
    count('failed') && `${count('failed')} failed`,
  ].filter(Boolean);
  return { since: null, notice: `Write-ups finished: ${parts.join(', ')}.` };
}

/** "Fri, Nov 27 is full and ready to publish." for days that have just filled here. */
export function publishableNotice(prev: Overview | null, next: Overview): string | null {
  // An unreadable site makes every written day look unpublished: say nothing rather than something false.
  if (!prev || !prev.live.ok || !next.live.ok) return null;
  const was = new Set(prev.days.filter((d) => d.status === 'changed').map((d) => d.date));
  const now = next.days.filter((d) => d.status === 'changed' && !was.has(d.date)).map((d) => shortDate(d.date));
  if (!now.length) return null;
  const names = now.length === 1 ? now[0] : `${now.slice(0, -1).join(', ')} and ${now.at(-1)}`;
  return `${names} ${now.length === 1 ? 'is' : 'are'} full and ready to publish.`;
}
