#!/usr/bin/env node
/**
 * One-time reset (4 November 2026): take every prompt out of rotation so the
 * game starts fresh from the idea pile. From now on prompts are made only by
 * writing up kept ideas in PROBE Studio.
 *
 *   node scripts/reset-to-ideas.mjs --dry    say what would change
 *   node scripts/reset-to-ideas.mjs          do it
 *
 * 1. Days that ran as random draws are pinned in schedule.json as players had
 *    them (from archive/days.jsonl), so the Archive, players' saved rounds and
 *    today's puzzle stay exactly as they are once nothing is left to draw from.
 * 2. Every prompt not yet retired is retired with RESET_REASON. Nothing is
 *    deleted: ids are permanent and played days still name these prompts.
 * The idea pile and its yes and no answers are left alone.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatSchedule, readDays, SCHEDULE_FILE } from './archive.mjs';
import { RESET_REASON } from './writeup.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RETIRED_FILE = join(ROOT, 'src/data/retired.json');

/** What the reset would write, from the current files. Pure, so tests can run it. */
export function planReset({ schedule, retired, days, refs, today }) {
  const pinned = days.filter((d) => d.date <= today && !schedule[d.date] && d.source === 'random draw' && d.refs.length === 7);
  const nextSchedule = { ...schedule, ...Object.fromEntries(pinned.map((d) => [d.date, d.refs])) };
  const retiring = refs.filter((r) => retired[r] === undefined);
  const nextRetired = { ...retired, ...Object.fromEntries(retiring.map((r) => [r, RESET_REASON])) };
  return { pinned: pinned.map((d) => d.date), retiring, schedule: nextSchedule, retired: nextRetired };
}

async function main() {
  const dry = process.argv.includes('--dry');
  const { openGame } = await import('./game.mjs');
  const game = await openGame();
  try {
    const m = await game.load();
    const today = m.calendar.dateKey(new Date());
    const refs = [...m.surveys.SURVEYS.map((s) => `r${s.id}`), ...m.estimates.ESTIMATES.map((e) => `e${e.id}`)];
    const plan = planReset({
      schedule: JSON.parse(readFileSync(SCHEDULE_FILE, 'utf8')),
      retired: JSON.parse(readFileSync(RETIRED_FILE, 'utf8')),
      days: readDays(),
      refs,
      today,
    });
    console.log(`${dry ? 'Would pin' : 'Pinning'} ${plan.pinned.length} random-draw day${plan.pinned.length === 1 ? '' : 's'}: ${plan.pinned.join(', ') || 'none'}.`);
    console.log(`${dry ? 'Would retire' : 'Retiring'} ${plan.retiring.length} of ${refs.length} prompts (${refs.length - plan.retiring.length} already retired).`);
    if (dry) return;
    writeFileSync(SCHEDULE_FILE, formatSchedule(plan.schedule));
    writeFileSync(RETIRED_FILE, `${JSON.stringify(Object.fromEntries(Object.entries(plan.retired).sort()), null, 2)}\n`);
    const after = await game.load();
    const kept = after.daily.dailyPrompts(today);
    console.log(`Today (${today}) is ${kept ? kept.map((p) => (p.kind === 'rank' ? `r${p.survey.id}` : `e${p.estimate.id}`)).join(' ') : 'closed'}.`);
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
