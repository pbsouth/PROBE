#!/usr/bin/env node
/**
 * Put the puzzle data live. PROBE Studio's Publish button runs this; it also works on its own.
 *
 *   npm run ship                          check, build, commit the data, deploy, verify
 *   npm run ship -- --dry                 everything up to and including the build, nothing written
 *   npm run ship -- --preview <channel>   deploy to a Firebase preview channel instead of the live site
 *   npm run ship -- --message "..."       the commit message for the data
 *
 * Steps: guard the working tree, bring the archive up to date (which corrects
 * past days that never went live), keep today's puzzle as players have it when
 * nothing is written for today, make sure every prompt in the days ahead
 * came from an idea the editor said yes to (scripts/approvals.mjs) and has passed its fact check
 * (scripts/verify.mjs), validate, test, build,
 * commit the data files, deploy, then read the live bundle back to confirm
 * the next days are on it. Preview and dry runs only warn about unchecked prompts.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { appendDeploy, fetchLive, formatSchedule, SCHEDULE_FILE, syncArchive } from './archive.mjs';
import { approvedRefs, readApprovals } from './approvals.mjs';
import { readIdeas } from './ideas.mjs';
import { unverified } from './verify.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PROJECT = 'probe-ee546';
/** The only files a ship commits. */
export const DATA_FILES = ['src/data/schedule.json', 'src/data/retired.json', 'src/data/surveys.ts', 'src/data/estimates.ts', 'src/data/lexicon.ts'];
const DATA_DIRS = ['archive/'];
/** Tooling that never reaches the game build, so it may be mid-edit during a ship. */
const IGNORED_DIRS = ['.claude/', 'studio/'];
export const HORIZON = 7;

/**
 * The schedule as it must ship. A build closes any date with no written lineup,
 * so when nothing is written for today, the puzzle players are on now is kept.
 */
export function keepToday(schedule, today, playing) {
  return !schedule[today] && playing.length ? { ...schedule, [today]: [...playing] } : schedule;
}

/**
 * The environment the site is built in: always production. Loading the game
 * through Vite (`openGame`, here or in the Studio that runs this) sets
 * NODE_ENV to development, and Vite builds whatever mode NODE_ENV names, so an
 * inherited value would ship the dev review screens and the dev-only
 * `?day=` preview of any date.
 */
export function buildEnv(env) {
  return { ...env, NODE_ENV: 'production' };
}

/** Paths from `git status --porcelain` that would make a ship unsafe. */
export function blockingChanges(porcelain) {
  return porcelain.split('\n').filter(Boolean).map((line) => line.slice(3).split(' -> ').at(-1).replace(/^"|"$/g, ''))
    .filter((path) => !DATA_FILES.includes(path) && !DATA_DIRS.some((d) => path.startsWith(d)) && !IGNORED_DIRS.some((d) => path.startsWith(d)));
}

function option(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

const step = (text) => console.log(`\n== ${text}`);

function run(command, args, { capture = false, env = process.env } = {}) {
  const result = spawnSync(command, args, { cwd: ROOT, env, stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit', encoding: 'utf8' });
  if (result.error) throw new Error(`${command} could not start: ${result.error.message}`);
  if (capture && result.status !== 0) process.stderr.write(result.stderr ?? '');
  // Only the end is trimmed: `git status --porcelain` lines start with a meaningful space.
  return { ok: result.status === 0, out: (result.stdout ?? '').trimEnd() };
}

function must(command, args, what, options = {}) {
  if (!run(command, args, options).ok) throw new Error(`${what} failed. Nothing was deployed.`);
}

const git = (...args) => run('git', args, { capture: true }).out;

async function main() {
  const dry = process.argv.includes('--dry');
  const preview = option('preview');
  const message = option('message');

  step('Checking the working tree');
  const branch = git('branch', '--show-current');
  if (!preview && !dry && branch !== 'main') throw new Error(`On branch ${branch}. The live site ships only from main.`);
  const blocking = blockingChanges(git('status', '--porcelain'));
  if (blocking.length) {
    throw new Error(`Uncommitted changes outside the puzzle data would go out with this build:\n${blocking.map((p) => `  ${p}`).join('\n')}\nCommit or set them aside, then ship again.`);
  }
  console.log(`On ${branch}, nothing unexpected changed.`);

  step('Reading the live site and updating the archive');
  const { openGame } = await import('./game.mjs');
  const game = await openGame();
  let today;
  let future;
  try {
    const loaded = await game.load();
    today = loaded.calendar.dateKey(new Date());
    const live = await fetchLive();
    const sync = syncArchive({ game: loaded, live, today, schedule: JSON.parse(readFileSync(SCHEDULE_FILE, 'utf8')), dry });
    if (sync.error) console.log(`Skipped: ${sync.error}`);
    for (const d of sync.recorded) console.log(`${dry ? 'Would record' : 'Recorded'} ${d.date}, day ${d.day} (${d.source})`);
    for (const c of sync.corrected) console.log(`${dry ? 'Would correct' : 'Corrected'} ${c.date}: it ${c.now ? 'went live with a different lineup' : 'never went live'}`);
    for (const r of sync.revised ?? []) console.log(`${dry ? 'Would record' : 'Recorded'} today's new lineup, keeping the earlier one`);
    if (!sync.error && !sync.recorded.length && !sync.corrected.length && !sync.revised?.length) console.log('Archive already up to date.');
    const written = sync.schedule ?? JSON.parse(readFileSync(SCHEDULE_FILE, 'utf8'));
    // An edit to today goes out with the rest. Only the prompts it adds face the checks below:
    // the others are what players already have.
    const playing = live.dates[today] ?? [];
    const schedule = keepToday(written, today, playing);
    if (schedule !== written) {
      // Nothing is written for today, and this build would close it for players already on it.
      if (!dry) writeFileSync(SCHEDULE_FILE, formatSchedule(schedule));
      console.log(`${dry ? 'Would keep' : 'Keeping'} today's puzzle as players have it now.`);
    } else if (!schedule[today]) {
      console.log('Nothing is written for today, so today shows Closed for maintenance.');
    }
    future = Array.from({ length: HORIZON }, (_, i) => loaded.calendar.addDays(today, i + 1));
    const missing = future.filter((d) => !schedule[d]);
    console.log(missing.length ? `Warning: ${missing.length} of the next ${HORIZON} days are not filled (${missing.join(', ')}). They will show Closed for maintenance.` : `All ${HORIZON} days ahead are filled.`);
    future = future.filter((d) => schedule[d]).map((d) => ({ date: d, refs: schedule[d] }));
    const todayChanged = schedule[today] && schedule[today].join(' ') !== playing.join(' ');
    if (todayChanged) {
      console.log(`Today's puzzle changes with this deploy. Anyone partway through it will start the new one.`);
      future = [{ date: today, refs: schedule[today] }, ...future];
    }
    const gated = [...new Set(future.flatMap((d) => (d.date === today ? d.refs.filter((r) => !playing.includes(r)) : d.refs)))];

    step('Checking approvals');
    const retiredOut = gated.filter((r) => Object.hasOwn(loaded.daily.RETIRED, r));
    if (retiredOut.length) {
      const why = `${retiredOut.join(', ')} ${retiredOut.length === 1 ? 'is' : 'are'} retired but still on a day ahead. Take ${retiredOut.length === 1 ? 'it' : 'them'} off on the Week page, then deploy again.`;
      if (!dry && !preview) throw new Error(why);
      console.log(`Warning: ${why}`);
    }
    const approved = approvedRefs(readApprovals(), readIdeas());
    const unapproved = gated.filter((r) => !approved.has(r));
    if (unapproved.length) {
      const list = unapproved.map((r) => `  ${r}: ${future.filter((d) => d.refs.includes(r)).map((d) => d.date).join(', ')}`).join('\n');
      if (!dry && !preview) throw new Error(`${unapproved.length} prompt${unapproved.length === 1 ? ' in the days ahead was' : 's in the days ahead were'} not written up from an approved idea, so they are not in Ready:\n${list}\nSwap them out on the Week page, then deploy again.`);
      console.log(`Warning: ${unapproved.length} prompt${unapproved.length === 1 ? '' : 's'} not approved. A live deploy would stop here:\n${list}`);
    } else {
      console.log('Every prompt in the days ahead is in Ready or already on its day.');
    }

    step('Checking the fact checks');
    const promptOf = (ref) => (ref.startsWith('r') ? loaded.surveys.SURVEYS : loaded.estimates.ESTIMATES).find((p) => p.id === Number(ref.slice(1)));
    const open = unverified(gated, promptOf);
    if (open.length) {
      const why = { none: 'never checked', stale: 'edited since its check', fail: 'failed its check' };
      const list = open.map((o) => `  ${o.ref}: ${why[o.state]}`).join('\n');
      if (!dry && !preview) throw new Error(`${open.length} prompt${open.length === 1 ? '' : 's'} in the days ahead ${open.length === 1 ? 'has' : 'have'} not passed a fact check:\n${list}\nCheck them in the Studio (Week, Check week), fix any that fail, then deploy again.`);
      console.log(`Warning: ${open.length} prompt${open.length === 1 ? '' : 's'} not verified. A live deploy would stop here:\n${list}`);
    } else {
      console.log(`All ${gated.length} prompts going out have passed their fact checks.`);
    }
  } finally {
    await game.close();
  }

  step('Validating rank answers');
  must('npm', ['run', '--silent', 'validate:surveys'], 'Validation');
  step('Running the tests');
  must('npm', ['test', '--silent'], 'The tests');
  step('Building the site');
  must('npm', ['run', '--silent', 'build'], 'The build', { env: buildEnv(process.env) });

  if (dry) {
    step('Dry run finished: checks pass and the build is ready. Nothing was committed or deployed.');
    return;
  }

  step('Committing the puzzle data');
  run('git', ['add', '--', ...DATA_FILES, ...DATA_DIRS], { capture: true });
  if (run('git', ['diff', '--cached', '--quiet'], { capture: true }).ok) {
    console.log('No data changes to commit.');
  } else {
    must('git', ['commit', '-q', '-m', message ?? 'Update the puzzle schedule'], 'The commit');
    console.log(git('log', '-1', '--format=%h %s'));
  }
  const commit = git('rev-parse', '--short', 'HEAD');

  step(preview ? `Deploying to the preview channel "${preview}"` : 'Deploying to probedaily.com');
  const firebase = process.env.FIREBASE_BIN ?? 'firebase';
  const deployArgs = preview
    ? ['hosting:channel:deploy', preview, '--expires', '1d', '--project', PROJECT]
    : ['deploy', '--only', 'hosting', '--project', PROJECT];
  const deployed = spawnSync(firebase, deployArgs, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  process.stdout.write(deployed.stdout ?? '');
  process.stderr.write(deployed.stderr ?? '');
  if (deployed.error) throw new Error(`firebase could not start: ${deployed.error.message}`);
  if (deployed.status !== 0) throw new Error('The deploy failed. The data is committed but not live.');
  const site = preview ? (deployed.stdout.match(/https:\/\/[\w-]+--[\w-]+\.web\.app/)?.[0] ?? null) : 'https://probedaily.com';

  step('Confirming the days ahead are live');
  let missing = future.map((d) => d.date);
  if (site) {
    for (let attempt = 0; attempt < 5 && missing.length; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 3000));
      const live = await fetchLive(site);
      missing = future.filter((d) => (live.dates[d.date] ?? []).join(' ') !== d.refs.join(' ')).map((d) => d.date);
    }
  }
  appendDeploy({ at: new Date().toISOString(), commit, channel: preview ?? 'live', site, dates: future.map((d) => d.date), unconfirmed: missing });
  if (!preview) {
    run('git', ['add', '--', 'archive/deploys.jsonl'], { capture: true });
    run('git', ['commit', '-q', '-m', `Record the ${today} deploy`], { capture: true });
  }
  if (!site) console.log('Deployed, but the preview address was not in the output, so nothing could be confirmed.');
  else if (missing.length) console.log(`Deployed, but ${site} does not show ${missing.join(', ')} yet. Check again in a minute.`);
  else console.log(`Live at ${site}: ${future.length ? `${future[0].date} to ${future.at(-1).date}` : 'no days ahead are written'}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`\nStopped: ${error.message}`);
    process.exitCode = 1;
  });
}
