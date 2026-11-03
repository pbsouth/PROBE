#!/usr/bin/env node
/**
 * Tomorrow's puzzle: pick it, show it, fix it before it goes live.
 *
 *   npm run tomorrow                           show tomorrow, picking it from the unplayed prompts first if it is not written
 *   npm run tomorrow -- --date 2026-10-30      the same for another date (only future dates are ever written)
 *   npm run tomorrow -- --dry                  show what would be picked without writing it
 *   npm run tomorrow -- --swap r73             swap r73 for another unplayed prompt that keeps the mix healthy
 *   npm run tomorrow -- --swap r73 --for r12   swap in r12 instead
 *   npm run tomorrow -- --retire r73 --why "too obscure"
 *                                              never use r73 again, and swap it out of every day not yet live
 *   npm run tomorrow -- --pool [sports|rank|estimate]
 *                                              list the unplayed prompts still in rotation
 *   npm run tomorrow -- --fill                 write every missing day from tomorrow through a week ahead
 *
 * Writes src/data/schedule.json and src/data/retired.json. Days up to today
 * never change: players may already have them. A prompt counts as played once
 * it is on any written day or in the archive (random-draw days included).
 * Shipping the change is left to `npm run ship`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { playedRefs } from './archive.mjs';
import { formatSchedule } from './schedule.mjs';
import { HORIZON } from './ship.mjs';

const SCHEDULE_FILE = fileURLToPath(new URL('../src/data/schedule.json', import.meta.url));
const RETIRED_FILE = fileURLToPath(new URL('../src/data/retired.json', import.meta.url));
/** Fewer days of unplayed prompts than this, and the report says to write more. */
const LOW_RUNWAY = 14;

function option(name) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return undefined;
  const value = process.argv[i + 1];
  return value === undefined || value.startsWith('--') ? true : value;
}

function required(name) {
  const value = option(name);
  if (value === true) throw new Error(`--${name} needs a value`);
  return value;
}

async function main() {
  const { createServer } = await import('vite');
  const server = await createServer({ appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false } });
  try {
    const [daily, scheduler, calendar, round] = await Promise.all([
      server.ssrLoadModule('/src/data/daily.ts'),
      server.ssrLoadModule('/src/game/scheduler.ts'),
      server.ssrLoadModule('/src/game/schedule.ts'),
      server.ssrLoadModule('/src/game/round.ts'),
    ]);
    const today = calendar.dateKey(new Date());
    const date = required('date') ?? calendar.addDays(today, 1);
    if (!calendar.isDateKey(date)) throw new Error('--date must be a real date (YYYY-MM-DD)');
    const dry = process.argv.includes('--dry');
    const swap = required('swap');
    const retire = required('retire');
    const pool = option('pool');
    const fill = process.argv.includes('--fill');

    const schedule = JSON.parse(readFileSync(SCHEDULE_FILE, 'utf8'));
    const retiredWhy = JSON.parse(readFileSync(RETIRED_FILE, 'utf8'));
    let candidates = daily.candidates();
    const changed = [];
    const archived = playedRefs();
    const used = () => new Set([...Object.values(schedule).flat(), ...archived]);
    const unplayed = () => candidates.filter((c) => !c.retired && !used().has(c.ref));
    // The scheduler only knows written days, so prompts already used on a random-draw day go in as out of rotation.
    const picking = () => candidates.map((c) => (archived.has(c.ref) && !c.retired ? { ...c, retired: true } : c));
    const runway = () => {
      const left = unplayed();
      const ranks = left.filter((c) => c.kind === 'rank').length;
      return { ranks, estimates: left.length - ranks, days: Math.floor(Math.min(ranks / round.RANK_PROMPTS, (left.length - ranks) / round.ESTIMATE_PROMPTS)) };
    };

    if (fill) {
      for (let i = 1; i <= HORIZON; i++) {
        const day = calendar.addDays(today, i);
        if (schedule[day]) continue;
        const added = scheduler.extendSchedule({ schedule, pool: picking(), days: 1, from: day, horizon: Math.max(1, runway().days) });
        Object.assign(schedule, added);
        changed.push(`${day}: picked ${added[day].join(' ')}`);
      }
    }

    let status = 'written';
    if (!schedule[date]) {
      if (date <= today) {
        status = 'not written, so a random draw';
      } else {
        // Paced over everything left, so one day does not spend the scarcest prompts.
        const added = scheduler.extendSchedule({ schedule, pool: picking(), days: 1, from: date, horizon: Math.max(1, runway().days) });
        Object.assign(schedule, added);
        status = dry ? 'picked just now, dry run so not written' : 'picked just now';
        changed.push(`${date}: picked ${added[date].join(' ')}`);
      }
    }

    if (retire) {
      if (!candidates.some((c) => c.ref === retire)) throw new Error(`no prompt ${retire}`);
      const why = required('why') ?? '';
      retiredWhy[retire] = why;
      candidates = candidates.map((c) => (c.ref === retire ? { ...c, retired: true } : c));
      changed.push(`retired ${retire}${why ? ` (${why})` : ''}`);
      for (const d of Object.keys(schedule).filter((d) => d > today && schedule[d].includes(retire))) {
        const before = schedule[d];
        const { refs, problems } = scheduler.swapPrompt({ schedule, pool: picking(), date: d, out: retire });
        schedule[d] = refs;
        changed.push(`${d}: swapped ${retire} for ${refs.find((r) => !before.includes(r))}${note(problems)}`);
      }
    }

    if (swap) {
      if (date <= today) throw new Error(`${date} is already live (today is ${today}); only later days can change`);
      const replacement = required('for');
      const before = schedule[date];
      const { refs, problems } = scheduler.swapPrompt({ schedule, pool: picking(), date, out: swap, ...(replacement && { replacement }) });
      schedule[date] = refs;
      changed.push(`${date}: swapped ${swap} for ${refs.find((r) => !before.includes(r))}${note(problems)}`);
    }

    const byRef = new Map(candidates.map((c) => [c.ref, c]));

    if (pool) {
      const filter = pool === true ? undefined : pool;
      const list = unplayed().filter((c) => !filter || c.kind === filter || c.theme === filter);
      console.log(`Unplayed prompts in rotation${filter ? ` (${filter})` : ''}: ${list.length}\n`);
      for (const c of list.sort((a, b) => a.kind.localeCompare(b.kind) || a.theme.localeCompare(b.theme))) {
        console.log(`  ${c.ref.padEnd(5)} ${c.kind.padEnd(9)} ${`${c.theme}, ${c.difficulty}`.padEnd(20)} ${question(daily.resolvePrompt(c.ref))}`);
      }
      console.log('');
    }

    const label = calendar.dateFromKey(date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    console.log(`PROBE day ${calendar.dayNumber(calendar.dateFromKey(date))}: ${label} (${status})\n`);
    const prompts = schedule[date] ? schedule[date].map(daily.resolvePrompt) : daily.dailyPrompts(date);
    prompts.forEach((p, i) => console.log(describe(p, i + 1, byRef, round.formatNumber)));
    const day = prompts.map((p) => byRef.get(ref(p)));
    const problems = scheduler.mixProblems(day);
    const themes = new Set(day.map((c) => c.theme));
    console.log(problems.length ? `Mix: ${problems.join('; ')}` : `Mix: healthy, ${themes.size} themes (${[...themes].join(', ')})`);

    const left = runway();
    const retiredCount = Object.keys(retiredWhy).length;
    console.log(`Pool: ${left.ranks} rank prompts and ${left.estimates} estimates unplayed, enough for about ${left.days} more days. ${retiredCount} retired.`);
    if (left.days < LOW_RUNWAY) console.log(`Running low: write more prompts (/add-prompts) before the pool runs dry.`);

    if (dry) {
      if (changed.length) console.log(`\nDry run, would change:\n${changed.map((c) => `  ${c}`).join('\n')}`);
    } else if (changed.length) {
      writeFileSync(SCHEDULE_FILE, formatSchedule(schedule));
      writeFileSync(RETIRED_FILE, `${JSON.stringify(Object.fromEntries(Object.entries(retiredWhy).sort()), null, 2)}\n`);
      console.log(`\nChanged:\n${changed.map((c) => `  ${c}`).join('\n')}`);
    } else {
      console.log('\nNothing changed.');
    }
  } finally {
    await server.close();
  }
}

const ref = (p) => (p.kind === 'rank' ? `r${p.survey.id}` : `e${p.estimate.id}`);
const question = (p) => {
  const q = p.kind === 'rank' ? p.survey : p.estimate;
  return q.qualifier ? `${q.question} (${q.qualifier})` : q.question;
};
const note = (problems) => (problems.length ? `, but the mix now ${problems.join('; ')}` : '');

function describe(p, n, byRef, formatNumber) {
  const c = byRef.get(ref(p));
  const head = `${String(n).padStart(2)}. ${ref(p).padEnd(5)} ${p.kind.padEnd(9)} ${c.theme}, ${c.difficulty}${c.retired ? '  [retired]' : ''}`;
  const lines = [head, `    ${question(p)}`];
  if (p.kind === 'rank') {
    const { survey } = p;
    survey.items.forEach((item, i) => {
      const value = item.value ? `  ${item.value}${survey.unit ? ` ${survey.unit}` : ''}` : '';
      lines.push(`      ${i + 1}. ${item.name}${value}`);
    });
    lines.push(`    Source: ${survey.source ?? 'none'}${survey.asOf ? ` (${survey.asOf})` : ''}`);
  } else {
    const { estimate: e } = p;
    lines.push(`    Answer: ${formatNumber(e.answer)} ${e.unit}   slider ${formatNumber(e.min)} to ${formatNumber(e.max)}`);
    lines.push(`    Source: ${e.source} (${e.asOf})`);
  }
  return `${lines.join('\n')}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
