/**
 * Runs in America/New_York (see vite.config.ts) so daylight-saving changes
 * fall on known dates: clocks go back on 2026-11-01 and forward on 2027-03-14.
 */
import { describe, expect, it } from 'vitest';
import { dayNumber, LAUNCH, localDate, msUntilMidnight, todaySlot, type LocalDate } from './schedule';

const at = (y: number, m: number, d: number, h = 0, min = 0, s = 0, ms = 0) => new Date(y, m - 1, d, h, min, s, ms);
const HOUR = 3_600_000;
const L: LocalDate = { year: 2026, month: 10, day: 19 };

describe('test clock', () => {
  it('is New York time, with DST changes where the tests expect them', () => {
    expect(at(2026, 10, 31, 12).getTimezoneOffset()).toBe(240); // EDT
    expect(at(2026, 11, 2, 12).getTimezoneOffset()).toBe(300); // EST
    expect(at(2027, 3, 15, 12).getTimezoneOffset()).toBe(240); // EDT again
  });
});

describe('dayNumber', () => {
  it.each([
    [at(2026, 10, 19, 0, 0), 1, 'launch midnight'],
    [at(2026, 10, 19, 23, 59, 59, 999), 1, 'last moment of launch day'],
    [at(2026, 10, 20, 0, 0), 2, 'next local midnight'],
    [at(2026, 10, 18, 12), 1, 'before launch is still day 1'],
    [at(2027, 10, 19, 9), 366, 'a year later'],
  ])('%s is day %i (%s)', (now, expected) => {
    expect(dayNumber(now, L)).toBe(expected);
  });

  it('defaults to the configured launch date', () => {
    expect(dayNumber(new Date(LAUNCH.year, LAUNCH.month - 1, LAUNCH.day, 8))).toBe(1);
  });

  it.each([
    ['clocks go back (25-hour day)', at(2026, 10, 31, 23, 30), at(2026, 11, 1, 23, 30), at(2026, 11, 2, 0, 30)],
    ['clocks go forward (23-hour day)', at(2027, 3, 13, 23, 30), at(2027, 3, 14, 23, 30), at(2027, 3, 15, 0, 30)],
  ])('counts exactly one day at a time when %s', (_name, before, during, after) => {
    const d = dayNumber(before, L);
    expect(dayNumber(during, L)).toBe(d + 1);
    expect(dayNumber(after, L)).toBe(d + 2);
  });
});

describe('todaySlot', () => {
  it('walks the lineup and loops', () => {
    expect([19, 20, 21, 22].map((d) => todaySlot(at(2026, 10, d, 10), 3, L))).toEqual([0, 1, 2, 0]);
  });

  it('refuses an empty lineup', () => {
    expect(() => todaySlot(at(2026, 10, 19), 0, L)).toThrow(/empty/);
  });
});

describe('msUntilMidnight', () => {
  it.each([
    [at(2026, 10, 19, 23, 59, 59), 1000, 'one second left'],
    [at(2026, 10, 19, 0, 0), 24 * HOUR, 'a whole ordinary day'],
    [at(2026, 11, 1, 0, 30), 24.5 * HOUR, 'clocks go back: the day is 25 hours'],
    [at(2027, 3, 14, 0, 30), 22.5 * HOUR, 'clocks go forward: the day is 23 hours'],
  ])('%s -> %i ms (%s)', (now, expected) => {
    expect(msUntilMidnight(now)).toBe(expected);
  });
});

describe('localDate', () => {
  it('reads the local calendar date', () => {
    expect(localDate(at(2026, 12, 31, 23, 59))).toEqual({ year: 2026, month: 12, day: 31 });
  });
});
