import { describe, expect, it } from 'vitest';
import { addDays } from './schedule';
import { extendSchedule, mixProblems, THEME_FAMILY, type Candidate } from './scheduler';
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
});
