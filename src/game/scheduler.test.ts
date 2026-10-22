import { describe, expect, it } from 'vitest';
import { addDays } from './schedule';
import { extendSchedule, mixProblems, swapPrompt, THEME_FAMILY, type Candidate } from './scheduler';
import type { Difficulty, Theme } from './types';

const THEMES = Object.keys(THEME_FAMILY) as Theme[];
const LEVELS: Difficulty[] = ['easy', 'medium', 'hard'];

/** A pool spread evenly over every theme and difficulty: `days` days' worth of each kind. */
function pool(days: number): Candidate[] {
  const out: Candidate[] = [];
  for (let i = 0; i < days * 3; i++) out.push({ ref: `r${i}`, kind: 'rank', theme: THEMES[i % THEMES.length]!, difficulty: LEVELS[i % 3]! });
  for (let i = 0; i < days * 4; i++) out.push({ ref: `e${i}`, kind: 'estimate', theme: THEMES[(i * 3) % THEMES.length]!, difficulty: LEVELS[(i + 1) % 3]! });
  return out;
}

const c = (ref: string, kind: Candidate['kind'], theme: Theme, difficulty: Difficulty = 'medium'): Candidate => ({ ref, kind, theme, difficulty });

describe('mixProblems', () => {
  const good = [
    c('r1', 'rank', 'geography', 'easy'),
    c('r2', 'rank', 'space'),
    c('r3', 'rank', 'culture', 'hard'),
    c('e1', 'estimate', 'history'),
    c('e2', 'estimate', 'nature'),
    c('e3', 'estimate', 'sports'),
    c('e4', 'estimate', 'geography'),
  ];

  it('passes a healthy day', () => {
    expect(mixProblems(good)).toEqual([]);
  });

  it.each<[string, Candidate[], RegExp]>([
    ['too few prompts', good.slice(1), /needs 3 rank/],
    ['two ranks on one theme', [good[0]!, c('r2', 'rank', 'geography'), ...good.slice(2)], /share a theme/],
    ['a theme three times', [...good.slice(0, 3), c('e1', 'estimate', 'geography'), c('e2', 'estimate', 'geography'), good[5]!, c('e4', 'estimate', 'history')], /3 geography/],
    ['too few themes', [good[0]!, good[1]!, good[2]!, c('e1', 'estimate', 'space'), c('e2', 'estimate', 'culture'), c('e3', 'estimate', 'geography'), good[6]!], /only 3 themes|has 2/],
    ['nothing fun', [good[0]!, good[1]!, c('r3', 'rank', 'history'), c('e1', 'estimate', 'records'), good[4]!, c('e3', 'estimate', 'body'), c('e4', 'estimate', 'science')], /nothing fun/],
    ['two hard ranks', [good[0]!, c('r2', 'rank', 'space', 'hard'), ...good.slice(2)], /more than one hard/],
    ['nothing easy', [c('r1', 'rank', 'geography'), ...good.slice(1)], /no easy/],
  ])('flags %s', (_name, day, message) => {
    expect(mixProblems(day).join('\n')).toMatch(message);
  });
});

describe('extendSchedule', () => {
  const start = { '2026-10-30': [] as string[] };

  it('fills every day with a healthy mix and plays each prompt once, to the last prompt', () => {
    const candidates = pool(30);
    const days = extendSchedule({ schedule: start, pool: candidates, days: 30 });
    const byRef = new Map(candidates.map((x) => [x.ref, x]));
    expect(Object.keys(days)).toEqual(Array.from({ length: 30 }, (_, i) => addDays('2026-10-31', i)));
    for (const refs of Object.values(days)) expect(mixProblems(refs.map((r) => byRef.get(r)!))).toEqual([]);
    const all = Object.values(days).flat();
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(candidates.length);
  });

  it('plays estimate, rank, estimate... with the ranks rising in difficulty', () => {
    const candidates = pool(5);
    const byRef = new Map(candidates.map((x) => [x.ref, x]));
    for (const refs of Object.values(extendSchedule({ schedule: start, pool: candidates, days: 5 }))) {
      expect(refs.map((r) => byRef.get(r)!.kind)).toEqual(['estimate', 'rank', 'estimate', 'rank', 'estimate', 'rank', 'estimate']);
      const levels = refs.filter((r) => r.startsWith('r')).map((r) => ['easy', 'medium', 'hard'].indexOf(byRef.get(r)!.difficulty));
      expect(levels).toEqual([...levels].sort());
    }
  });

  it('is repeatable, never touches written days, and skips prompts they used', () => {
    const candidates = pool(10);
    const written = { '2026-10-30': ['r0', 'r1', 'r2', 'e0', 'e1', 'e2', 'e3'] };
    const a = extendSchedule({ schedule: written, pool: candidates, days: 5 });
    expect(extendSchedule({ schedule: written, pool: candidates, days: 5 })).toEqual(a);
    expect(a['2026-10-30']).toBeUndefined();
    expect(Object.values(a).flat().filter((r) => written['2026-10-30'].includes(r))).toEqual([]);
  });

  it('starts where asked, and refuses to rewrite a scheduled day', () => {
    expect(Object.keys(extendSchedule({ schedule: {}, pool: pool(2), days: 1, from: '2027-01-01' }))).toEqual(['2027-01-01']);
    expect(() => extendSchedule({ schedule: start, pool: pool(2), days: 1, from: '2026-10-30' })).toThrow(/already scheduled/);
    expect(() => extendSchedule({ schedule: {}, pool: pool(2), days: 1 })).toThrow(/start date/);
  });

  it('refuses a range that reaches a written day after its start', () => {
    const written = { '2026-11-01': ['r0', 'r1', 'r2', 'e0', 'e1', 'e2', 'e3'] };
    expect(() => extendSchedule({ schedule: written, pool: pool(4), days: 2, from: '2026-10-31' })).toThrow(/2026-11-01 is already scheduled/);
    expect(written['2026-11-01']).toEqual(['r0', 'r1', 'r2', 'e0', 'e1', 'e2', 'e3']);
  });

  it.each([0, -1, 1.5, NaN, Infinity])('refuses an invalid day count: %s', (days) => {
    expect(() => extendSchedule({ schedule: start, pool: pool(2), days })).toThrow(/days must be/);
  });

  it.each(['', '2026-02-29', '2026-13-01', '2026-1-01', 'tomorrow'])('refuses an invalid start date: %s', (from) => {
    expect(() => extendSchedule({ schedule: {}, pool: pool(2), days: 1, from })).toThrow(/valid date/);
  });

  it('says how much is left when the pool runs dry', () => {
    expect(() => extendSchedule({ schedule: start, pool: pool(3), days: 4 })).toThrow(/no good mix left for 2026-11-03 \(0 rank prompts and 0 estimates unplayed\)/);
  });

  it('never picks a retired prompt', () => {
    const candidates = pool(12).map((x, i) => (i % 4 === 0 ? { ...x, retired: true } : x));
    const picked = Object.values(extendSchedule({ schedule: start, pool: candidates, days: 5 })).flat();
    const retired = new Set(candidates.filter((x) => x.retired).map((x) => x.ref));
    expect(picked.filter((r) => retired.has(r))).toEqual([]);
  });

  it('paces a one-day pick over the horizon: it picks what the first day of a plan that long would', () => {
    const candidates = pool(30);
    const plan = extendSchedule({ schedule: start, pool: candidates, days: 30 });
    expect(extendSchedule({ schedule: start, pool: candidates, days: 1, horizon: 30 })).toEqual({ '2026-10-31': plan['2026-10-31'] });
  });

  it.each([0, 2, 1.5])('refuses a horizon shorter than the run: %s', (horizon) => {
    expect(() => extendSchedule({ schedule: start, pool: pool(4), days: 3, horizon })).toThrow(/horizon must be/);
  });
});

describe('swapPrompt', () => {
  const candidates = pool(6);
  const byRef = new Map(candidates.map((x) => [x.ref, x]));
  const schedule = extendSchedule({ schedule: { '2026-10-30': [] }, pool: candidates, days: 3 });
  const [date, day] = Object.entries(schedule)[1]!;
  const rank = day.find((r) => r.startsWith('r'))!;
  const estimate = day.find((r) => r.startsWith('e'))!;

  it('swaps in an unplayed prompt of the same kind, in the same slot, keeping the mix healthy', () => {
    const { refs, problems } = swapPrompt({ schedule, pool: candidates, date, out: estimate });
    expect(problems).toEqual([]);
    expect(refs).toHaveLength(day.length);
    expect(refs).not.toContain(estimate);
    const incoming = refs[day.indexOf(estimate)]!;
    expect(byRef.get(incoming)!.kind).toBe('estimate');
    expect(Object.values(schedule).flat()).not.toContain(incoming);
    expect(refs.filter((r) => r !== incoming)).toEqual(day.filter((r) => r !== estimate));
    expect(swapPrompt({ schedule, pool: candidates, date, out: estimate })).toEqual({ refs, problems });
  });

  it('keeps the rank prompts rising in difficulty', () => {
    const { refs } = swapPrompt({ schedule, pool: candidates, date, out: rank });
    const levels = refs.filter((r) => r.startsWith('r')).map((r) => ['easy', 'medium', 'hard'].indexOf(byRef.get(r)!.difficulty));
    expect(levels).toEqual([...levels].sort());
  });

  it('takes a named replacement, reporting the mix rules it breaks instead of refusing', () => {
    const named = candidates.find((x) => x.kind === 'estimate' && !Object.values(schedule).flat().includes(x.ref))!;
    const { refs, problems } = swapPrompt({ schedule, pool: candidates, date, out: estimate, replacement: named.ref });
    expect(refs[day.indexOf(estimate)]).toBe(named.ref);
    expect(problems).toEqual(mixProblems(refs.map((r) => byRef.get(r)!)));
  });

  it('refuses a replacement of the other kind, already written, or retired', () => {
    const [other] = Object.entries(schedule).find(([d]) => d !== date)!;
    const unplayedRank = candidates.find((x) => x.kind === 'rank' && !Object.values(schedule).flat().includes(x.ref))!;
    expect(() => swapPrompt({ schedule, pool: candidates, date, out: estimate, replacement: unplayedRank.ref })).toThrow(/is a rank prompt and .* is an estimate/);
    expect(() => swapPrompt({ schedule, pool: candidates, date, out: estimate, replacement: schedule[other]!.find((r) => r.startsWith('e'))! })).toThrow(new RegExp(`already on ${other}`));
    const spare = candidates.find((x) => x.kind === 'estimate' && !Object.values(schedule).flat().includes(x.ref))!;
    const retiredPool = candidates.map((x) => (x.ref === spare.ref ? { ...x, retired: true } : x));
    expect(() => swapPrompt({ schedule, pool: retiredPool, date, out: estimate, replacement: spare.ref })).toThrow(/retired/);
  });

  it('refuses a day that is not written or a prompt that is not on it, and says when nothing fits', () => {
    expect(() => swapPrompt({ schedule, pool: candidates, date: '2031-01-01', out: estimate })).toThrow(/not written/);
    expect(() => swapPrompt({ schedule, pool: candidates, date, out: 'e999' })).toThrow(/not on/);
    const full = extendSchedule({ schedule: { '2026-10-30': [] }, pool: pool(3), days: 3 });
    const [d, refs] = Object.entries(full)[0]!;
    expect(() => swapPrompt({ schedule: full, pool: pool(3), date: d, out: refs[0]! })).toThrow(/no unplayed estimate prompt/);
  });
});
