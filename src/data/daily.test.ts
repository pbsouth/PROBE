import { describe, expect, it } from 'vitest';
import { ESTIMATE_PROMPTS, RANK_PROMPTS, ROUND_SIZE, type PromptSpec } from '../game/round';
import { addDays, dateKey, isDateKey, LAUNCH } from '../game/schedule';
import { mixProblems } from '../game/scheduler';
import { candidates, DAILY, dailyPrompts, dateSeed, FIRST_SCHEDULED, lineupKey, resolvePrompt } from './daily';

const idOf = (p: PromptSpec) => (p.kind === 'rank' ? `rank:${p.survey.id}` : `estimate:${p.estimate.id}`);

describe('the written days', () => {
  const days = Object.entries(DAILY);

  it('start on launch day and run on without gaps', () => {
    const launch = dateKey(new Date(LAUNCH.year, LAUNCH.month - 1, LAUNCH.day, 12));
    const dates = days.map(([date]) => date).sort();
    expect(dates[0]).toBe(launch);
    dates.forEach((date, i) => {
      expect(isDateKey(date)).toBe(true);
      expect(date).toBe(dateKey(new Date(LAUNCH.year, LAUNCH.month - 1, LAUNCH.day + i, 12)));
    });
  });

  it.each(days)('%s is three rank prompts and four estimates, all different', (date) => {
    const prompts = dailyPrompts(date);
    expect(prompts).toHaveLength(ROUND_SIZE);
    expect(prompts.filter((p) => p.kind === 'rank')).toHaveLength(RANK_PROMPTS);
    expect(prompts.filter((p) => p.kind === 'estimate')).toHaveLength(ESTIMATE_PROMPTS);
    expect(new Set(prompts.map(idOf)).size).toBe(ROUND_SIZE);
  });

  it('never repeat a prompt from another written day', () => {
    const all = days.flatMap(([date]) => dailyPrompts(date).map(idOf));
    expect(new Set(all).size).toBe(all.length);
  });

  it('are each a healthy mix, from the first scheduled day on', () => {
    const pool = new Map(candidates().map((c) => [c.ref, c]));
    const scheduled = days.filter(([date]) => date >= FIRST_SCHEDULED);
    expect(scheduled.length).toBeGreaterThan(0);
    for (const [date, refs] of scheduled) {
      expect([date, mixProblems(refs.map((r) => pool.get(r)!))]).toEqual([date, []]);
    }
  });

  it('run at least two weeks ahead of today (if this fails: add prompts, then npm run schedule)', () => {
    const last = days.map(([date]) => date).sort().at(-1)!;
    expect(last >= addDays(dateKey(new Date()), 14)).toBe(true);
  });
});

describe('an unwritten day', () => {
  it('draws the same valid round for everyone on that date', () => {
    const a = dailyPrompts('2031-02-14');
    expect(a).toHaveLength(ROUND_SIZE);
    expect(a.filter((p) => p.kind === 'rank')).toHaveLength(RANK_PROMPTS);
    expect(dailyPrompts('2031-02-14')).toEqual(a);
    expect(dailyPrompts('2031-02-15').map(idOf)).not.toEqual(a.map(idOf));
  });

  it('seeds from the date alone', () => {
    expect(dateSeed('2026-10-20')).toBe(dateSeed('2026-10-20'));
    expect(dateSeed('2026-10-20')).not.toBe(dateSeed('2026-10-21'));
    expect(Number.isInteger(dateSeed('2026-10-20'))).toBe(true);
  });
});

describe('lineupKey', () => {
  it('names a written day by its refs, and tells days apart', () => {
    for (const [date, refs] of Object.entries(DAILY)) expect(lineupKey(dailyPrompts(date))).toBe(refs.join(' '));
    expect(lineupKey(dailyPrompts('2031-02-14'))).not.toBe(lineupKey(dailyPrompts('2031-02-15')));
  });
});

describe('resolvePrompt', () => {
  it('refuses an id that does not exist', () => {
    for (const ref of ['r9999', 'e9999', 'x1', 'r', '12']) expect(() => resolvePrompt(ref)).toThrow(/no prompt/);
  });
});
