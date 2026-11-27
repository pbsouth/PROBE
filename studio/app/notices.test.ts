import { describe, expect, it } from 'vitest';
import type { Day, DayStatus, Overview, WriterState, Written } from './api';
import { publishableNotice, writeUpNotice } from './notices';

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

describe('writeUpNotice', () => {
  const before = writer(['a', 'b'], [landed('old', 10, 'failed')]);

  it('sums up a batch once the last write-up lands', () => {
    const after = writer([], [landed('c', 30, 'failed'), landed('b', 25, 'unverified'), landed('a', 20, 'ready'), landed('old', 10, 'failed')]);
    expect(writeUpNotice(before, after)).toBe('Write-ups finished: 1 verified, 1 needs a look, 1 failed.');
  });

  it('leaves out outcomes that did not happen', () => {
    expect(writeUpNotice(before, writer([], [landed('a', 20, 'failed'), landed('old', 10, 'failed')]))).toBe('Write-ups finished: 1 failed.');
  });

  it('says nothing while write-ups are still running, or when nothing was running', () => {
    expect(writeUpNotice(before, writer(['b'], [landed('a', 20, 'ready')]))).toBeNull();
    expect(writeUpNotice(writer([], []), writer([], [landed('a', 20, 'ready')]))).toBeNull();
    expect(writeUpNotice(null, writer([], [landed('a', 20, 'ready')]))).toBeNull();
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

  it('says nothing on the first load or when nothing new is ready', () => {
    expect(publishableNotice(null, overview(['today', 'changed']))).toBeNull();
    expect(publishableNotice(overview(['today', 'changed']), overview(['today', 'changed']))).toBeNull();
  });
});
