/**
 * Runs in America/New_York (see vite.config.ts) so daylight-saving changes
 * fall on known dates: clocks go back on 2026-11-01 and forward on 2027-03-14.
 */
import { describe, expect, it } from 'vitest';
import { dateFromKey, dateKey, dayNumber, formatCountdown, isDateKey, LAUNCH, localDate, msUntilMidnight, todaySlot, type LocalDate } from './schedule';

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

describe('dateKey', () => {
  it('names the local calendar date, padded', () => {
    expect(dateKey(at(2026, 1, 5, 0, 0))).toBe('2026-01-05');
    expect(dateKey(at(2026, 10, 20, 23, 59, 59, 999))).toBe('2026-10-20');
    expect(dateKey(at(2026, 10, 21, 0, 0))).toBe('2026-10-21');
  });

  it('changes exactly at local midnight across a daylight-saving change', () => {
    expect(dateKey(at(2026, 11, 1, 23, 59, 59))).toBe('2026-11-01');
    expect(dateKey(new Date(at(2026, 11, 1, 23, 59, 59).getTime() + msUntilMidnight(at(2026, 11, 1, 23, 59, 59))))).toBe('2026-11-02');
  });
});

describe('New York time on any device', () => {
  const inZone = <T,>(tz: string, run: () => T): T => {
    const was = process.env.TZ;
    process.env.TZ = tz;
    try {
      return run();
    } finally {
      process.env.TZ = was;
    }
  };

  it.each(['Asia/Tokyo', 'America/Los_Angeles', 'UTC'])('keeps New York\'s date and midnight in %s', (tz) => {
    inZone(tz, () => {
      expect(new Date('2026-10-26T03:30:00Z').getTimezoneOffset()).not.toBe(240);
      // 11:30pm on the 25th in New York, whatever the device's own date.
      expect(dateKey(new Date('2026-10-26T03:30:00Z'))).toBe('2026-10-25');
      expect(msUntilMidnight(new Date('2026-10-26T03:30:00Z'))).toBe(0.5 * HOUR);
      expect(dateKey(new Date('2026-10-26T04:00:00Z'))).toBe('2026-10-26');
      // Clocks go back on 1 November: that day runs 25 hours.
      expect(msUntilMidnight(new Date('2026-11-01T04:00:00Z'))).toBe(25 * HOUR);
      expect(dateKey(dateFromKey('2026-11-01'))).toBe('2026-11-01');
    });
  });
});

describe('dateFromKey', () => {
  it('lands inside the named local day, so it round-trips', () => {
    for (const key of ['2026-10-20', '2026-11-01', '2027-03-14', '2028-02-29']) expect(dateKey(dateFromKey(key))).toBe(key);
    expect(dayNumber(dateFromKey('2026-10-23'), L)).toBe(5);
  });
});

describe('isDateKey', () => {
  it.each([
    ['2026-10-20', true],
    ['2028-02-29', true],
    ['2026-02-29', false],
    ['2026-13-01', false],
    ['2026-10-32', false],
    ['26-10-20', false],
    ['round-v1', false],
    [20261020, false],
    [null, false],
  ])('%j is %s', (value, valid) => {
    expect(isDateKey(value)).toBe(valid);
  });
});

describe('formatCountdown', () => {
  it.each([
    [6 * HOUR + 4 * 60_000 + 9_000, '6:04:09'],
    [24 * HOUR, '24:00:00'],
    [59_001, '0:01:00'],
    [999, '0:00:01'],
    [0, '0:00:00'],
    [-5, '0:00:00'],
  ])('%i ms reads %s', (ms, text) => {
    expect(formatCountdown(ms)).toBe(text);
  });
});
