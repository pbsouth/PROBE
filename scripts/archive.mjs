#!/usr/bin/env node
/**
 * The permanent record of what players actually got, and every deploy.
 *
 *   archive/days.jsonl     one line per date that has started: written or random
 *                          draw, the refs, and each question and answer as played
 *   archive/deploys.jsonl  one line per deploy: when, which commit, which dates
 *
 *   node scripts/archive.mjs sync [--dry]   record any started day not yet in the
 *                                           archive, and correct schedule.json for
 *                                           past days that never went live
 *
 * The live site is the source of truth: the schedule baked into its bundle says
 * which days were written. A day missing from it ran the seeded random draw on
 * builds before 5 November 2026, and is closed on later ones (`closes`).
 * Snapshots keep each prompt as it was played, so later edits and retirements
 * never rewrite history.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const DAYS_FILE = join(ROOT, 'archive/days.jsonl');
export const DEPLOYS_FILE = join(ROOT, 'archive/deploys.jsonl');
export const SCHEDULE_FILE = join(ROOT, 'src/data/schedule.json');
export const SITE = 'https://probedaily.com';

export function readJsonl(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line));
}

/** Write the whole file through a temporary one, so a crash never leaves half a file. */
export function writeJsonl(file, rows) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : ''));
  renameSync(tmp, file);
}

/** schedule.json text: one day per line, so a diff shows exactly which days changed. */
export function formatSchedule(schedule) {
  const dates = Object.keys(schedule).sort();
  const lines = dates.map((date, i) => `  ${JSON.stringify(date)}: ${JSON.stringify(schedule[date]).replace(/","/g, '", "')}${i < dates.length - 1 ? ',' : ''}`);
  return `{\n${lines.join('\n')}\n}\n`;
}

export const readDays = (file = DAYS_FILE) => readJsonl(file).sort((a, b) => a.date.localeCompare(b.date));
export const readDeploys = (file = DEPLOYS_FILE) => readJsonl(file);

export function appendDeploy(entry, file = DEPLOYS_FILE) {
  writeJsonl(file, [...readDeploys(file), entry]);
}

/** Every ref players have already had, on written and random days alike, including a day's earlier lineup if it changed mid-day. */
export function playedRefs(days = readDays()) {
  return new Set(days.flatMap((d) => [...d.refs, ...(d.earlier ?? []).flatMap((e) => e.refs)]));
}

export const refOf = (spec) => (spec.kind === 'rank' ? `r${spec.survey.id}` : `e${spec.estimate.id}`);

/** A prompt as players saw it, kept apart from the catalog so later edits cannot change it. */
export function snapshot(spec) {
  if (spec.kind === 'rank') {
    const s = spec.survey;
    return {
      ref: refOf(spec), kind: 'rank', theme: s.theme, difficulty: s.difficulty, question: s.question,
      ...(s.qualifier && { qualifier: s.qualifier }), ...(s.unit && { unit: s.unit }),
      five: s.items.map((i) => (i.value ? { name: i.name, value: i.value } : { name: i.name })),
    };
  }
  const e = spec.estimate;
  return {
    ref: refOf(spec), kind: 'estimate', theme: e.theme, difficulty: e.difficulty, question: e.question,
    ...(e.qualifier && { qualifier: e.qualifier }), answer: e.answer, unit: e.unit,
  };
}

/** Why every prompt written before the reset of 4 November 2026 was retired. Not a judgment of the prompt. */
export const RESET_REASON = 'reset 2026-11-04: starting fresh from the idea pile';

/**
 * The random round a build from before the reset serves on a date with no
 * written lineup. Such a build had every prompt the reset later retired in
 * rotation (and none written since), so that is the pool it draws from. Null
 * when the round cannot be drawn.
 */
export function legacyDraw({ daily, round, surveys, estimates }, date) {
  const retired = daily.RETIRED;
  const resetDone = Object.values(retired).includes(RESET_REASON);
  const inPool = (ref) => (resetDone ? retired[ref] === RESET_REASON : !Object.hasOwn(retired, ref));
  try {
    const specs = round.buildRound(
      daily.dateSeed(date),
      surveys.SURVEYS.filter((s) => inPool(`r${s.id}`)),
      estimates.ESTIMATES.filter((e) => inPool(`e${e.id}`)),
    );
    return specs.length === round.ROUND_SIZE ? specs : null;
  } catch {
    return null;
  }
}

/**
 * The title a build shows on a date with nothing scheduled (src/app/copy.ts).
 * A live bundle holding it closes unwritten days; an older one drew them at random.
 */
export const CLOSED_SIGN = 'Closed for maintenance';

/** Lineups baked into a built bundle's schedule: date to refs. */
export function parseBundleSchedule(js) {
  const dates = {};
  for (const m of js.matchAll(/"(\d{4}-\d{2}-\d{2})":\[((?:[`"'][re]\d+[`"'],?)+)\]/g)) {
    dates[m[1]] = m[2].match(/[re]\d+/g);
  }
  return dates;
}

/** The schedule the live site is serving right now, or why it could not be read. */
export async function fetchLive(site = SITE) {
  try {
    const page = await fetch(`${site}/`, { signal: AbortSignal.timeout(15_000), cache: 'no-store' });
    if (!page.ok) throw new Error(`${site} answered ${page.status}`);
    const assets = [...new Set((await page.text()).match(/\/assets\/[^"']+\.js/g) ?? [])];
    const dates = {};
    let closes = false;
    for (const asset of assets) {
      const js = await (await fetch(`${site}${asset}`, { signal: AbortSignal.timeout(20_000) })).text();
      Object.assign(dates, parseBundleSchedule(js));
      closes ||= js.includes(CLOSED_SIGN);
    }
    if (!Object.keys(dates).length) throw new Error('no schedule found in the live bundle');
    return { ok: true, dates, closes, assets, checkedAt: new Date().toISOString() };
  } catch (error) {
    return { ok: false, error: error.message, dates: {}, checkedAt: new Date().toISOString() };
  }
}

const sameRefs = (a, b) => Array.isArray(a) && Array.isArray(b) && a.join(' ') === b.join(' ');

/**
 * Record every started day the archive is missing, and correct schedule.json for
 * past days whose written lineup never went live. Today is left to the editor: a
 * change saved for today is meant to go live, and when a new lineup for today
 * does, the archive keeps the one players had before under `earlier`. Returns
 * what it did, or would do. Needs the live schedule; without it nothing is
 * recorded, since a guess would be permanent.
 */
export function syncArchive({ game, live, today, schedule, days = readDays(), dry = false, now = new Date() }) {
  const { daily, calendar } = game;
  if (!live.ok) return { recorded: [], corrected: [], error: `live site unreadable: ${live.error}` };
  const launch = calendar.dateKey(new Date(calendar.LAUNCH.year, calendar.LAUNCH.month - 1, calendar.LAUNCH.day, 12));
  const have = new Set(days.map((d) => d.date));
  const recorded = [];
  const corrected = [];
  const revised = [];
  const nextSchedule = { ...schedule };
  for (let date = launch; date <= today; date = calendar.addDays(date, 1)) {
    const liveRefs = live.dates[date];
    const archived = days.find((d) => d.date === date);
    if (date === today && archived && liveRefs && !sameRefs(archived.refs, liveRefs)) {
      const specs = liveRefs.map(daily.resolvePrompt);
      const { earlier = [], ...before } = archived;
      revised.push({
        ...archived,
        source: 'written',
        refs: specs.map(refOf),
        prompts: specs.map(snapshot),
        earlier: [...earlier, { source: before.source, refs: before.refs, prompts: before.prompts, until: now.toISOString() }],
        recordedAt: now.toISOString(),
      });
      continue;
    }
    // A random draw pinned in schedule.json, as players had it, is not a correction.
    const pinned = archived && archived.source === 'random draw' && sameRefs(schedule[date], archived.refs);
    if (date < today && schedule[date] && !sameRefs(schedule[date], liveRefs) && !pinned) {
      if (liveRefs) nextSchedule[date] = liveRefs;
      else delete nextSchedule[date];
      corrected.push({ date, was: schedule[date], now: liveRefs ?? null });
    }
    if (have.has(date)) continue;
    const closed = !liveRefs && live.closes;
    const specs = liveRefs ? liveRefs.map(daily.resolvePrompt) : closed ? [] : legacyDraw(game, date);
    // Not drawable: leave the day unrecorded rather than guess.
    if (!specs) continue;
    recorded.push({
      date,
      day: calendar.dayNumber(calendar.dateFromKey(date)),
      source: liveRefs ? 'written' : closed ? 'closed' : 'random draw',
      refs: specs.map(refOf),
      prompts: specs.map(snapshot),
      recordedAt: now.toISOString(),
    });
  }
  if (!dry) {
    if (recorded.length || revised.length) {
      const kept = days.filter((d) => !revised.some((r) => r.date === d.date));
      writeJsonl(DAYS_FILE, [...kept, ...revised, ...recorded].sort((a, b) => a.date.localeCompare(b.date)));
    }
    if (corrected.length) writeFileSync(SCHEDULE_FILE, formatSchedule(nextSchedule));
  }
  return { recorded, corrected, revised, schedule: nextSchedule };
}

async function main() {
  const [mode] = process.argv.slice(2);
  if (mode !== 'sync') {
    console.error('usage: archive.mjs sync [--dry]');
    process.exitCode = 1;
    return;
  }
  const dry = process.argv.includes('--dry');
  const { openGame } = await import('./game.mjs');
  const game = await openGame();
  try {
    const loaded = await game.load();
    const today = loaded.calendar.dateKey(new Date());
    const live = await fetchLive();
    const schedule = JSON.parse(readFileSync(SCHEDULE_FILE, 'utf8'));
    const result = syncArchive({ game: loaded, live, today, schedule, dry });
    if (result.error) {
      console.error(result.error);
      process.exitCode = 1;
      return;
    }
    for (const d of result.recorded) console.log(`${dry ? 'would record' : 'recorded'} ${d.date} (day ${d.day}, ${d.source}): ${d.refs.join(' ')}`);
    for (const c of result.corrected) console.log(`${dry ? 'would correct' : 'corrected'} ${c.date} in schedule.json: ${c.was.join(' ')} -> ${c.now ? c.now.join(' ') : 'removed, it ran as a random draw'}`);
    if (!result.recorded.length && !result.corrected.length) console.log('archive is up to date');
  } finally {
    await game.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
