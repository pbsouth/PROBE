import { describe, expect, it } from 'vitest';
import type { Day, DayStatus, Overview, Summary } from './api';
import { dateRanges, deployResult, needText, publishSummary, rangeText, siteStatus, uncheckedForDeploy } from './status';

const DATES = ['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'];
const prompt = (kind: 'rank' | 'estimate') => ({ ref: `${kind[0]}1`, kind, check: 'pass' }) as Summary;
const full = () => [...Array(3).fill(prompt('rank')), ...Array(4).fill(prompt('estimate'))] as Summary[];

/** Thursday 2026-11-26 is Day 38. Days ahead are full unless they are empty. */
function overview({ liveOk = true, today, ahead = Array(7).fill('live') }: {
  liveOk?: boolean;
  today: { status: DayStatus; source: string; prompts?: Summary[] };
  ahead?: DayStatus[];
}): Overview {
  const day = (i: number, status: DayStatus, extra: Partial<Day> = {}): Day => {
    const prompts = status === 'empty' ? [] : full();
    return { date: DATES[i]!, day: 38 + i, refs: prompts.map((p) => p.ref), prompts, problems: [], status, locked: false, ...extra };
  };
  return {
    today: DATES[0]!,
    horizon: 7,
    days: [day(0, today.status, { today: true, source: today.source, ...(today.prompts && { prompts: today.prompts, refs: today.prompts.map((p) => p.ref) }) }), ...ahead.map((s, i) => day(i + 1, s))],
    live: { ok: liveOk },
    pool: { ranks: 0, estimates: 0, days: 0, unverified: 0 },
    next: null,
    ideas: {},
    archive: { days: 0, prompts: 0, recorded: [] },
    rates: { rank: 0.5, estimate: 0.68 },
  };
}

describe('needText', () => {
  it('says what a day still lacks', () => {
    expect(needText({ prompts: [] })).toBe('3 rank and 4 estimate prompts');
    expect(needText({ prompts: [prompt('rank'), prompt('rank'), ...Array(4).fill(prompt('estimate'))] })).toBe('1 rank prompt');
  });
});

describe('siteStatus', () => {
  it('admits it cannot tell when the live site is unreadable', () => {
    expect(siteStatus(overview({ liveOk: false, today: { status: 'today', source: 'written' } }))).toEqual({
      tone: 'warn', text: 'The live site could not be read, so what players see is unknown.', action: null,
    });
  });

  it('asks to publish when today is closed on the site but filled here', () => {
    expect(siteStatus(overview({ today: { status: 'changed', source: 'closed' } }))).toEqual({
      tone: 'bad', text: 'Players see Closed for maintenance today. Publish to open Day 38.', action: 'publish',
    });
  });

  it('points to ideas when today is closed and nothing is filled', () => {
    expect(siteStatus(overview({ today: { status: 'empty', source: 'closed', prompts: [] } }))).toEqual({
      tone: 'bad', text: 'Players see Closed for maintenance today. It needs 3 rank and 4 estimate prompts before it can open.', action: 'ideas',
    });
  });

  it('moves on to tomorrow when today is live', () => {
    expect(siteStatus(overview({ today: { status: 'today', source: 'written' }, ahead: ['empty', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty'] }))).toEqual({
      tone: 'warn', text: 'Live today. Tomorrow (Fri, Nov 27) is closed: it needs 3 rank and 4 estimate prompts.', action: 'ideas',
    });
  });

  it('asks to publish days that are filled but not on the site', () => {
    expect(siteStatus(overview({ today: { status: 'today', source: 'written' }, ahead: ['live', 'changed', 'live', 'live', 'live', 'live', 'live'] }))).toEqual({
      tone: 'warn', text: 'Sat, Nov 28 is filled but not on the site. Publish to put it live.', action: 'publish',
    });
    expect(siteStatus(overview({ today: { status: 'today', source: 'written' }, ahead: ['live', 'changed', 'changed', 'live', 'live', 'live', 'live'] })).text)
      .toBe('2 days are filled but not on the site. Publish to put them live.');
  });

  it('warns that publishing a changed today swaps the live puzzle', () => {
    expect(siteStatus(overview({ today: { status: 'changed', source: 'written' } }))).toEqual({
      tone: 'warn', text: 'Today is changed here but not on the site. Publishing swaps the puzzle players are on.', action: 'publish',
    });
  });

  it('is calm when every day is live', () => {
    expect(siteStatus(overview({ today: { status: 'today', source: 'written' } }))).toEqual({ tone: 'good', text: 'Live through Thu, Dec 3.', action: null });
  });
});

describe('dateRanges and rangeText', () => {
  it('groups calendar days that follow one another', () => {
    const ranges = dateRanges(['2026-11-27', '2026-11-28', '2026-11-30']);
    expect(ranges).toEqual([['2026-11-27', '2026-11-28'], ['2026-11-30', '2026-11-30']]);
    expect(rangeText(ranges)).toBe('Fri, Nov 27 to Sat, Nov 28; Mon, Nov 30');
  });
});

describe('publishSummary', () => {
  it('leads with today opening when today is closed on the site', () => {
    expect(publishSummary(overview({ today: { status: 'changed', source: 'closed' }, ahead: Array(7).fill('empty') }))).toEqual([
      'Goes live: today (Thu, Nov 26).',
      'Today is closed on the site now. Publishing opens it.',
      'Stays closed (not filled): Fri, Nov 27 to Thu, Dec 3.',
      'Checks run first. If any fails, nothing is published.',
    ]);
  });

  it('keeps a live today and names the closed stretches', () => {
    expect(publishSummary(overview({ today: { status: 'today', source: 'written' }, ahead: ['live', 'changed', 'empty', 'empty', 'live', 'empty', 'empty'] }))).toEqual([
      'Goes live: Sat, Nov 28.',
      "Today's puzzle stays as players have it.",
      'Stays closed (not filled): Sun, Nov 29 to Mon, Nov 30; Wed, Dec 2 to Thu, Dec 3.',
      'Checks run first. If any fails, nothing is published.',
    ]);
  });

  it('warns that a live today will change for everyone', () => {
    expect(publishSummary(overview({ today: { status: 'changed', source: 'written' } }))[1])
      .toBe("Today's puzzle changes for everyone. Anyone partway through it starts the new one.");
  });

  it('admits it cannot see the site, and warns as if players were on today, when the live site is unreadable', () => {
    expect(publishSummary(overview({ liveOk: false, today: { status: 'changed', source: 'closed' }, ahead: ['changed', 'changed', 'empty', 'empty', 'empty', 'empty', 'empty'] }))).toEqual([
      'The live site could not be read, so what players see today is unknown.',
      'Publishes every filled day: today (Thu, Nov 26); Fri, Nov 27 to Sat, Nov 28.',
      'If players have a puzzle today, it changes for everyone, and anyone partway through starts the new one.',
      'Stays closed (not filled): Sun, Nov 29 to Thu, Dec 3.',
      'Checks run first. If any fails, nothing is published.',
    ]);
  });

  it('says when nothing has changed', () => {
    expect(publishSummary(overview({ today: { status: 'today', source: 'written' } }))[0]).toBe('No day has changed since the last publish.');
  });
});

describe('uncheckedForDeploy', () => {
  const made = (ref: string, check: Summary['check']) => ({ ref, kind: ref.startsWith('r') ? 'rank' : 'estimate', check, question: ref }) as Summary;
  const withDay = (o: Overview, i: number, prompts: Summary[], extra: Partial<Day> = {}) => {
    o.days[i] = { ...o.days[i]!, prompts, refs: prompts.map((p) => p.ref), ...extra };
    return o;
  };

  it('counts unverified prompts on full days ahead, published or not', () => {
    const o = overview({ today: { status: 'today', source: 'written' }, ahead: ['live', 'changed', 'empty', 'empty', 'empty', 'empty', 'empty'] });
    withDay(o, 1, [made('e900001', 'stale'), made('e900002', 'pass')]);
    withDay(o, 2, [made('e900003', 'fail'), made('e900004', 'none')]);
    expect(uncheckedForDeploy(o).map((p) => `${p.date} ${p.ref}`)).toEqual(['2026-11-27 e900001', '2026-11-28 e900003', '2026-11-28 e900004']);
  });

  it('leaves out draft days, which a deploy does not ship', () => {
    const o = overview({ today: { status: 'today', source: 'written' }, ahead: ['draft', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty'] });
    withDay(o, 1, [made('e900001', 'none')]);
    expect(uncheckedForDeploy(o)).toEqual([]);
  });

  it('counts only the prompts a changed today adds to what players have', () => {
    const o = overview({ today: { status: 'changed', source: 'written' } });
    withDay(o, 0, [made('e900001', 'none'), made('e900002', 'stale')], { live: ['e900001', 'e900009'] });
    expect(uncheckedForDeploy(o).map((p) => p.ref)).toEqual(['e900002']);
  });

  it('counts every prompt of a today that is closed on the site, and none of a today left as it is', () => {
    const opening = withDay(overview({ today: { status: 'changed', source: 'closed' } }), 0, [made('e900001', 'none')]);
    expect(uncheckedForDeploy(opening).map((p) => p.ref)).toEqual(['e900001']);
    const kept = withDay(overview({ today: { status: 'today', source: 'written' } }), 0, [made('e900001', 'stale')]);
    expect(uncheckedForDeploy(kept)).toEqual([]);
  });
});

describe('deployResult', () => {
  const job = (ok: boolean | null, lines: string[], done = true) => ({ done, ok, lines });

  it('says nothing while the job runs', () => {
    expect(deployResult(job(null, ['== Building'], false))).toBeNull();
  });

  it('shows the Stopped line, not a row of the list under it', () => {
    const lines = ['== Checking the fact checks', 'Stopped: 2 prompts in the days ahead have not passed a fact check:', '  e900001: failed its check', '  e900002: failed its check', 'Check them in the Studio (Week, Check week), fix any that fail, then deploy again.'];
    expect(deployResult(job(false, lines))).toBe('Stopped: 2 prompts in the days ahead have not passed a fact check:');
  });

  it('falls back to the last line that says something failed', () => {
    expect(deployResult(job(false, ['== Running the tests', 'The tests failed. Nothing was deployed.']))).toBe('The tests failed. Nothing was deployed.');
    expect(deployResult(job(false, ['== Building']))).toBe('Stopped.');
  });

  it('shows where a finished deploy went', () => {
    expect(deployResult(job(true, ['== Building', 'Live at https://probedaily.com']))).toBe('Live at https://probedaily.com');
    expect(deployResult(job(true, ['== Dry run: nothing was deployed']))).toBe('Dry run: nothing was deployed');
    expect(deployResult(job(true, []))).toBe('Finished.');
  });
});
