/**
 * The daily lineup. Day 1 is the launch date; each new day starts at midnight
 * in New York, wherever the player is, so everyone is on the same day at the
 * same moment. Every calculation goes through New York calendar dates rather
 * than 24-hour multiples, so days that are 23 or 25 hours long
 * (daylight-saving changes) still count as exactly one day.
 */

export interface LocalDate {
  readonly year: number;
  /** 1-12 */
  readonly month: number;
  readonly day: number;
}

/** Day 1: the first public probe. */
export const LAUNCH: LocalDate = { year: 2026, month: 10, day: 20 };

/** The time zone whose midnight starts each day, for every player. */
export const ZONE = 'America/New_York';

const MS_PER_DAY = 86_400_000;

const zoneParts = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

/** The wall clock in New York at `ms`, read back as if it were UTC. */
function zoneWallClock(ms: number): number {
  const part = Object.fromEntries(zoneParts.formatToParts(ms).map((p) => [p.type, Number(p.value)]));
  return Date.UTC(part.year!, part.month! - 1, part.day!, part.hour!, part.minute!, part.second!) + (ms % 1000 + 1000) % 1000;
}

/** The instant New York's clock reads `wall` (a wall time written as UTC). */
function zoneInstant(wall: number): number {
  const guess = wall - (zoneWallClock(wall) - wall);
  return wall - (zoneWallClock(guess) - guess);
}

/** Days between two calendar dates, ignoring clock time and DST. */
function calendarDaysBetween(from: LocalDate, to: LocalDate): number {
  return Math.round(
    (Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) / MS_PER_DAY,
  );
}

/** The New York calendar date at `now`. */
export function localDate(now: Date): LocalDate {
  const wall = new Date(zoneWallClock(now.getTime()));
  return { year: wall.getUTCFullYear(), month: wall.getUTCMonth() + 1, day: wall.getUTCDate() };
}

/** The New York calendar date as "YYYY-MM-DD": the key a day's round, save and scores are filed under. */
export function dateKey(now: Date): string {
  const { year, month, day } = localDate(now);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Noon in New York on the date a key names: a moment safely inside that day. */
export function dateFromKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number) as [number, number, number];
  return new Date(zoneInstant(Date.UTC(year, month - 1, day, 12)));
}

/** The date key `days` calendar days after `key` (negative goes back). */
export function addDays(key: string, days: number): string {
  const [year, month, day] = key.split('-').map(Number) as [number, number, number];
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return d.toISOString().slice(0, 10);
}

/** True for a well-formed "YYYY-MM-DD" key of a real calendar date. */
export function isDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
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

/** Milliseconds from `now` until the next midnight in New York. */
export function msUntilMidnight(now: Date): number {
  const { year, month, day } = localDate(now);
  return zoneInstant(Date.UTC(year, month - 1, day + 1)) - now.getTime();
}

/** Time left until the next round, as a clock: "6:04:09", or "0:00:59" in the last minute. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
