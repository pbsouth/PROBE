import { describe, expect, it } from 'vitest';
import { ESTIMATE_PROMPTS, RANK_PROMPTS, ROUND_SIZE, type PromptSpec } from '../game/round';
import { dateKey, isDateKey, LAUNCH } from '../game/schedule';
import { candidates, DAILY, dailyPrompts, dateSeed, lineupKey, resolvePrompt, RETIRED } from './daily';

const PINNED_DRAWS = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'];
const idOf = (p: PromptSpec) => (p.kind === 'rank' ? `rank:${p.survey.id}` : `estimate:${p.estimate.id}`);

describe('the written days', () => {
  const days = Object.entries(DAILY);

  it('start on launch day, in date order', () => {
    // A day nobody scheduled is simply unwritten: the game is closed that day.
    const launch = dateKey(new Date(LAUNCH.year, LAUNCH.month - 1, LAUNCH.day, 12));
    const dates = days.map(([date]) => date);
    expect(dates[0]).toBe(launch);
    for (const date of dates) expect(isDateKey(date)).toBe(true);
    expect(dates).toEqual([...dates].sort());
  });

  it.each(days)('%s is three rank prompts and four estimates, all different', (date) => {
    const prompts = dailyPrompts(date)!;
    expect(prompts).toHaveLength(ROUND_SIZE);
    expect(prompts.filter((p) => p.kind === 'rank')).toHaveLength(RANK_PROMPTS);
    expect(prompts.filter((p) => p.kind === 'estimate')).toHaveLength(ESTIMATE_PROMPTS);
    expect(new Set(prompts.map(idOf)).size).toBe(ROUND_SIZE);
  });

  it('never repeat a prompt from another written day', () => {
    // 1-4 November ran as random draws, which could repeat; they are pinned as played.
    const all = days.filter(([date]) => !PINNED_DRAWS.includes(date)).flatMap(([date]) => dailyPrompts(date)!.map(idOf));
    expect(new Set(all).size).toBe(all.length);
  });

  it('use all 21 approved prompts once across October 21-23', () => {
    const curatedDates = ['2026-10-21', '2026-10-22', '2026-10-23'];
    const approved = [
      'r86', 'r93', 'r110', 'r112', 'r122', 'r73', 'r71', 'r48', 'r100',
      'e20', 'e22', 'e29', 'e30', 'e32', 'e36', 'e37', 'e45', 'e46', 'e51', 'e52', 'e90',
    ];
    expect(curatedDates.flatMap((date) => lineupKey(dailyPrompts(date)!).split(' ')).sort()).toEqual(approved.sort());
  });

  it('keep October 21-23 mixed: geography is 8 of the 21, at most three a day, and nothing else clusters', () => {
    const pool = new Map(candidates().map((c) => [c.ref, c]));
    // 22 October swapped r87 and r41 for r93 and r100 in the evening review.
    const geography: Record<string, number> = { '2026-10-21': 3, '2026-10-22': 2, '2026-10-23': 3 };
    for (const date of ['2026-10-21', '2026-10-22', '2026-10-23']) {
      const day = DAILY[date]!.map((ref) => pool.get(ref)!);
      const perTheme = new Map<string, number>();
      for (const c of day) perTheme.set(c.theme, (perTheme.get(c.theme) ?? 0) + 1);
      expect([date, perTheme.get('geography')]).toEqual([date, geography[date]]);
      expect([date, Math.max(...[...perTheme].filter(([t]) => t !== 'geography').map(([, n]) => n)) <= 2]).toEqual([date, true]);
      expect([date, perTheme.size >= 5]).toEqual([date, true]);
      const rankThemes = day.filter((c) => c.kind === 'rank').map((c) => c.theme);
      expect([date, new Set(rankThemes).size]).toEqual([date, rankThemes.length]);
    }
  });
});

describe('an unwritten day', () => {
  it('is closed: no round at all', () => {
    for (const date of ['2030-10-24', '2030-10-25', '2031-02-14']) {
      expect(DAILY[date]).toBeUndefined();
      expect(dailyPrompts(date)).toBeNull();
    }
  });

  it('seeds from the date alone', () => {
    expect(dateSeed('2026-10-20')).toBe(dateSeed('2026-10-20'));
    expect(dateSeed('2026-10-20')).not.toBe(dateSeed('2026-10-21'));
    expect(Number.isInteger(dateSeed('2026-10-20'))).toBe(true);
  });
});

describe('the days that ran as random draws', () => {
  it('are pinned to what players had', () => {
    // From archive/days.jsonl, recorded as each day started. 4 November was today at the reset, so the editor could still change it.
    expect(DAILY['2026-11-03']).toEqual(['r65', 'e43', 'r35', 'e89', 'e218', 'e125', 'r96']);
    for (const date of PINNED_DRAWS.filter((d) => d < '2026-11-04')) expect(DAILY[date]).toHaveLength(ROUND_SIZE);
  });
});

describe('lineupKey', () => {
  it('names a written day by its refs', () => {
    for (const [date, refs] of Object.entries(DAILY)) expect(lineupKey(dailyPrompts(date)!)).toBe(refs.join(' '));
  });
});

describe('retired prompts', () => {
  it('name real prompts, with a reason string', () => {
    for (const [ref, why] of Object.entries(RETIRED)) {
      expect(() => resolvePrompt(ref)).not.toThrow();
      expect(typeof why).toBe('string');
    }
  });

  it('are marked for the scheduler, and only they are', () => {
    const marked = candidates().filter((c) => c.retired).map((c) => c.ref);
    expect(marked.sort()).toEqual(Object.keys(RETIRED).sort());
  });
});

describe('resolvePrompt', () => {
  it('refuses an id that does not exist', () => {
    for (const ref of ['r9999', 'e9999', 'x1', 'r', '12']) expect(() => resolvePrompt(ref)).toThrow(/no prompt/);
  });
});
