import { describe, expect, it } from 'vitest';
import { ESTIMATE_PROMPTS, RANK_PROMPTS, ROUND_SIZE, type PromptSpec } from '../game/round';
import { isDateKey } from '../game/schedule';
import { candidates, DAILY, dailyPrompts, dateSeed, lineupKey, resolvePrompt, RETIRED } from './daily';
import { ESTIMATES } from './estimates';
import { SURVEYS } from './surveys';
import { ESTIMATES as FIXED_ESTIMATES, SURVEYS as FIXED_SURVEYS } from '../test/fixtures';

const idOf = (p: PromptSpec) => (p.kind === 'rank' ? `rank:${p.survey.id}` : `estimate:${p.estimate.id}`);

describe('the written days', () => {
  const days = Object.entries(DAILY);

  it('are real dates, in date order', () => {
    const dates = days.map(([date]) => date);
    for (const date of dates) expect(isDateKey(date)).toBe(true);
    expect(dates).toEqual([...dates].sort());
  });

  // No day may be written yet: the game is then closed every day.
  it.each(days.length ? days : [['no day', []] as [string, readonly string[]]])('%s is three rank prompts and four estimates, all different', (date) => {
    if (!days.length) return;
    const prompts = dailyPrompts(date)!;
    expect(prompts).toHaveLength(ROUND_SIZE);
    expect(prompts.filter((p) => p.kind === 'rank')).toHaveLength(RANK_PROMPTS);
    expect(prompts.filter((p) => p.kind === 'estimate')).toHaveLength(ESTIMATE_PROMPTS);
    expect(new Set(prompts.map(idOf)).size).toBe(ROUND_SIZE);
  });

  it('never repeat a prompt from another written day', () => {
    const all = days.flatMap(([date]) => dailyPrompts(date)!.map(idOf));
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('an unwritten day', () => {
  it('is closed: no round at all', () => {
    // Far past any day the schedule will hold.
    for (const date of ['2999-10-24', '2999-10-25', '2999-12-31']) {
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

describe('lineupKey', () => {
  it('names a lineup by its refs', () => {
    // Fixed prompts: the catalog can be empty, and its first prompt changes with each Publish.
    const prompts: PromptSpec[] = [{ kind: 'estimate', estimate: FIXED_ESTIMATES[0]! }, { kind: 'rank', survey: FIXED_SURVEYS[0]! }];
    expect(lineupKey(prompts)).toBe(`e${FIXED_ESTIMATES[0]!.id} r${FIXED_SURVEYS[0]!.id}`);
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
  // Every prompt the catalog holds today, however many that is; an empty catalog has none to find.
  it('finds each prompt by its ref', () => {
    for (const survey of SURVEYS) expect(resolvePrompt(`r${survey.id}`)).toEqual({ kind: 'rank', survey });
    for (const estimate of ESTIMATES) expect(resolvePrompt(`e${estimate.id}`)).toEqual({ kind: 'estimate', estimate });
  });

  it('refuses an id that does not exist', () => {
    // One past the highest id in use, so no later prompt can take it.
    const unused = Math.max(0, ...SURVEYS.map((s) => s.id), ...ESTIMATES.map((e) => e.id)) + 1;
    for (const ref of [`r${unused}`, `e${unused}`, 'x1', 'r', '12']) expect(() => resolvePrompt(ref)).toThrow(/no prompt/);
  });
});
