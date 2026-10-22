#!/usr/bin/env node
/**
 * Extends the daily lineup with prompts that have not been played yet.
 *
 *   npm run schedule                    30 more days after the last scheduled one
 *   npm run schedule -- --days 14       a different number of days
 *   npm run schedule -- --dry           print the days without writing them
 *
 * Writes src/data/schedule.json and prints each new day with its themes.
 * Days already in the file never change. The rules for a good day live in
 * src/game/scheduler.ts; the prompts in src/data/surveys.ts and estimates.ts.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(new URL('../src/data/schedule.json', import.meta.url));

function option(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

/** One day per line, so a diff shows exactly which days were added. */
export function formatSchedule(schedule) {
  const dates = Object.keys(schedule).sort();
  const lines = dates.map((date, i) => `  ${JSON.stringify(date)}: ${JSON.stringify(schedule[date]).replace(/","/g, '", "')}${i < dates.length - 1 ? ',' : ''}`);
  return `{\n${lines.join('\n')}\n}\n`;
}

async function main() {
  const days = Number(option('days', '30'));
  const from = option('from', undefined);
  const dry = process.argv.includes('--dry');
  if (!Number.isInteger(days) || days < 1) throw new Error('--days must be a whole number above 0');

  const { createServer } = await import('vite');
  const server = await createServer({ appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false } });
  try {
    const [{ candidates }, { extendSchedule }] = await Promise.all([
      server.ssrLoadModule('/src/data/daily.ts'),
      server.ssrLoadModule('/src/game/scheduler.ts'),
    ]);
    const schedule = JSON.parse(readFileSync(FILE, 'utf8'));
    const pool = candidates();
    const added = extendSchedule({ schedule, pool, days, ...(from ? { from } : {}) });

    const byRef = new Map(pool.map((c) => [c.ref, c]));
    for (const [date, refs] of Object.entries(added)) {
      const parts = refs.map((r) => {
        const c = byRef.get(r);
        return `${r}:${c.theme}${c.difficulty === 'medium' ? '' : `(${c.difficulty})`}`;
      });
      console.log(`${date}  ${parts.join('  ')}`);
    }
    const used = new Set([...Object.values(schedule), ...Object.values(added)].flat());
    const left = pool.filter((c) => !used.has(c.ref) && !c.retired);
    const ranks = left.filter((c) => c.kind === 'rank').length;
    console.log(`\n${Object.keys(added).length} days ${dry ? 'planned (dry run, nothing written)' : 'added'}. Unplayed: ${ranks} rank prompts, ${left.length - ranks} estimates.`);
    if (!dry) writeFileSync(FILE, formatSchedule({ ...schedule, ...added }));
  } finally {
    await server.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
