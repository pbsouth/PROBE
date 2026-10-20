/**
 * The daily lineup. Day 1 is the launch date; each new day starts at the
 * player's local midnight. Every calculation goes through local calendar
 * dates rather than 24-hour multiples, so days that are 23 or 25 hours long
 * (daylight-saving changes) still count as exactly one day.
 */

export interface LocalDate {
  readonly year: number;
  /** 1-12 */
  readonly month: number;
  readonly day: number;
}

/** Day 1 of the lineup. Change this before going live. */
export const LAUNCH: LocalDate = { year: 2026, month: 10, day: 19 };

const MS_PER_DAY = 86_400_000;

/** Days between two local calendar dates, ignoring clock time and DST. */
function calendarDaysBetween(from: LocalDate, to: LocalDate): number {
  return Math.round(
    (Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) / MS_PER_DAY,
  );
}

export function localDate(now: Date): LocalDate {
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

/** The survey number for `now`: 1 on launch day, counting up. Never below 1. */
export function dayNumber(now: Date, launch: LocalDate = LAUNCH): number {
  return Math.max(1, calendarDaysBetween(launch, localDate(now)) + 1);
}

/** Index into a lineup of `count` surveys for `now`, looping when the lineup runs out. */
export function todaySlot(now: Date, count: number, launch: LocalDate = LAUNCH): number {
  if (count < 1) throw new Error('todaySlot: the lineup is empty');
  return (dayNumber(now, launch) - 1) % count;
}

/** Milliseconds from `now` until the next local midnight. */
export function msUntilMidnight(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return next.getTime() - now.getTime();
}
