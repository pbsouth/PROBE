import { describe, expect, it } from 'vitest';
import type { Day, DayStatus, Overview, WriterState, Written } from './api';
import { publishableNotice, watchWriteUps } from './notices';

const writing = (id: string) => ({ id, q: id, kind: 'rank' as const, step: 'WRITING' as const, text: '', startedAt: 0 });
const landed = (id: string, at: number, outcome: Written['outcome']): Written => ({ id, q: id, kind: 'rank', at, outcome, text: '' });
const writer = (active: string[], recent: Written[]): WriterState => ({ paused: true, parallel: 3, active: active.map(writing), waiting: [], recent });

const overview = (statuses: DayStatus[]): Overview => ({
  today: '2026-11-26',
  horizon: 7,
  days: statuses.map((status, i): Day => ({ date: `2026-11-${26 + i}`, day: 38 + i, refs: [], prompts: [], problems: [], status, locked: false, today: i === 0 })),
  live: { ok: true },
  pool: { ranks: 0, estimates: 0, days: 0, unverified: 0 },
  next: null,
  ideas: {},
  archive: { days: 0, prompts: 0, recorded: [] },
  rates: { rank: 0.7, estimate: 0.7 },
});

describe('watchWriteUps', () => {
  it('sums up the whole batch once the last write-up lands, not just the last poll', () => {
    // Idle with one old landing, then a batch of three starts.
    let watch = watchWriteUps(null, writer([], [landed('old', 10, 'failed')]), writer(['a', 'b', 'c'], [landed('old', 10, 'failed')]));
    expect(watch).toEqual({ since: 10, notice: null });
    // Two land while the third still runs: nothing yet.
    const midway = writer(['c'], [landed('b', 25, 'unverified'), landed('a', 20, 'ready'), landed('old', 10, 'failed')]);
    watch = watchWriteUps(watch.since, writer(['a', 'b', 'c'], [landed('old', 10, 'failed')]), midway);
    expect(watch).toEqual({ since: 10, notice: null });
    // The last lands: the notice counts all three.
    watch = watchWriteUps(watch.since, midway, writer([], [landed('c', 30, 'failed'), ...midway.recent]));
    expect(watch).toEqual({ since: null, notice: 'Write-ups finished: 1 verified, 1 needs a look, 1 failed.' });
  });

  it('leaves out outcomes that did not happen', () => {
    expect(watchWriteUps(10, writer(['a'], []), writer([], [landed('a', 20, 'failed'), landed('old', 10, 'failed')])).notice).toBe('Write-ups finished: 1 failed.');
  });

  it('says nothing when nothing was running', () => {
    expect(watchWriteUps(null, writer([], []), writer([], [landed('a', 20, 'ready')]))).toEqual({ since: null, notice: null });
    expect(watchWriteUps(null, null, writer([], [landed('a', 20, 'ready')]))).toEqual({ since: null, notice: null });
  });

  it('opened mid-batch, counts only what lands from then on', () => {
    const watch = watchWriteUps(null, null, writer(['b'], [landed('a', 20, 'ready')]));
    expect(watch).toEqual({ since: 20, notice: null });
    expect(watchWriteUps(watch.since, writer(['b'], [landed('a', 20, 'ready')]), writer([], [landed('b', 30, 'ready'), landed('a', 20, 'ready')])).notice)
      .toBe('Write-ups finished: 1 verified.');
  });
});

describe('publishableNotice', () => {
  it('names a day that has just become full', () => {
    expect(publishableNotice(overview(['today', 'empty', 'live']), overview(['today', 'changed', 'live']))).toBe('Fri, Nov 27 is full and ready to publish.');
  });

  it('names two days together', () => {
    expect(publishableNotice(overview(['today', 'empty', 'empty']), overview(['today', 'changed', 'changed'])))
      .toBe('Fri, Nov 27 and Sat, Nov 28 are full and ready to publish.');
  });

  it('says nothing when the live site could not be read, since every written day then looks unpublished', () => {
    const unreadable = { ...overview(['today', 'changed', 'changed']), live: { ok: false } };
    expect(publishableNotice(overview(['today', 'live', 'live']), unreadable)).toBeNull();
    expect(publishableNotice({ ...overview(['today', 'empty']), live: { ok: false } }, overview(['today', 'changed']))).toBeNull();
  });

  it('says nothing on the first load or when nothing new is ready', () => {
    expect(publishableNotice(null, overview(['today', 'changed']))).toBeNull();
    expect(publishableNotice(overview(['today', 'changed']), overview(['today', 'changed']))).toBeNull();
  });
});
