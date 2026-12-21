#!/usr/bin/env node
/**
 * Put the puzzle data live. PROBE Studio's Publish button runs this; it also works on its own.
 *
 *   npm run ship                          check, build, commit the data, deploy, verify
 *   npm run ship -- --dry                 everything up to and including the build; commits and deploys nothing,
 *                                         but fetches origin/main for the comparison
 *   npm run ship -- --preview <channel>   deploy to a Firebase preview channel instead of the live site
 *   npm run ship -- --message "..."       the commit message for the data
 *
 * Steps: guard the working tree, bring the archive up to date (which corrects
 * past days that never went live), keep today's puzzle as players have it when
 * nothing is written for today, make sure every prompt in the days ahead
 * came from an idea the editor said yes to (scripts/approvals.mjs) and has passed its fact check
 * (scripts/verify.mjs), validate, test, build,
 * commit the data files, deploy, then read the live bundle back to confirm
 * the next days are on it and record the lineup that went live in the archive.
 * Preview and dry runs only warn about unchecked prompts.
 *
 * A live deploy runs only from main, level with origin/main: it stops when main
 * is behind, when origin/main cannot be fetched, when main holds local commits
 * outside the puzzle data, and when the live site cannot be read. A dry run
 * makes the same comparison and only warns. A preview commits nothing and
 * leaves archive/deploys.jsonl alone. A preview from a branch other than main
 * also puts src/data/schedule.json back as it was once the site is built.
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

const isData = (path) => DATA_FILES.includes(path) || DATA_DIRS.some((d) => path.startsWith(d));

/**
 * The command line. A flag without its value stops the run: `--preview` with no
 * channel name would otherwise read as a live deploy.
 */
export function parseArgs(argv) {
  const FLAGS = ['--dry', '--preview', '--message'];
  const options = { dry: false, preview: undefined, message: undefined };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = argv[i + 1];
    if (arg === '--dry') {
      options.dry = true;
    } else if (arg === '--preview') {
      if (value === undefined || value.startsWith('-')) throw new Error('--preview needs a channel name, as in --preview my-test.');
      options.preview = value;
      i += 1;
    } else if (arg === '--message') {
      if (value === undefined || FLAGS.includes(value)) throw new Error('--message needs the commit message after it.');
      options.message = value;
      i += 1;
    } else {
      throw new Error(`Unknown option ${arg}. The options are --dry, --preview <channel> and --message "...".`);
    }
  }
  return options;
}

/**
 * Why a live deploy must not build from this checkout, or null. The site is
 * built from the working tree, so main has to hold everything origin/main does:
 * a main that is behind would put old code live. Commits that wait for a push
 * may only touch the puzzle data; anything else, tooling included, reaches main
 * through a pull request. `exec` runs a command the way `run` does.
 */
export function checkoutProblem(exec = run) {
  // The fetch names where the branch goes, so origin/main is fresh whatever branches this checkout tracks.
  if (!exec('git', ['fetch', '-q', 'origin', '+refs/heads/main:refs/remotes/origin/main'], { capture: true, timeout: 60_000 }).ok) {
    return 'origin/main could not be fetched, so this checkout cannot be compared with GitHub and may hold old code. Check the connection, then deploy again. If it stops again, run `git fetch origin main` in the main folder to see the error.';
  }
  const counts = exec('git', ['rev-list', '--left-right', '--count', 'origin/main...HEAD'], { capture: true });
  const [behind, ahead] = counts.out.trim().split(/\s+/).map(Number);
  if (!counts.ok || !Number.isInteger(behind) || !Number.isInteger(ahead)) {
    return 'This checkout could not be compared with origin/main, so it may hold old code. Nothing was deployed. Run `git fetch origin main` in the main folder to see the error, then deploy again.';
  }
  if (behind > 0) {
    return `main is ${behind} commit${behind === 1 ? '' : 's'} behind origin/main, so this build would put old code on the live site. Run /pr-merged, or \`git pull --rebase --autostash\` in the main folder, then deploy again.`;
  }
  if (ahead === 0) return null;
  const changed = exec('git', ['diff', '--name-only', 'origin/main..HEAD'], { capture: true });
  if (!changed.ok) return 'The commits that are not on origin/main could not be listed. Nothing was deployed.';
  const code = changed.out.split('\n').filter(Boolean).filter((path) => !isData(path));
  if (!code.length) return null;
  return `main holds commits that are not on origin/main and change files outside the puzzle data:\n${code.map((p) => `  ${p}`).join('\n')}\nThose changes reach main through a pull request. Move them to a branch and open one, then deploy again.`;
}

/**
 * What a dry run says about the checkout, or null: the line names what would
 * stop a live deploy. A dry run goes on either way.
 */
export function checkoutWarning(branch, exec = run) {
  const problem = branch === 'main' ? checkoutProblem(exec) : `On branch ${branch}. The live site ships only from main.`;
  return problem ? `Warning: a live deploy would stop here. ${problem}` : null;
}

/**
 * Remember a file as it is now. The function returned writes that text back,
 * and returns true when it did: once, and only when the file has changed.
 */
export function savedCopy(file) {
  let before = readFileSync(file, 'utf8');
  return () => {
    if (before === null || readFileSync(file, 'utf8') === before) return false;
    writeFileSync(file, before);
    before = null;
    return true;
  };
}

/**
 * Why the run must stop when the live site could not be read, or null. Without
 * the live schedule a live deploy cannot keep today's puzzle for the players on
 * it, and would treat every prompt already live today as new.
 */
export function liveReadProblem(live, { dry, preview }) {
  if (live.ok || dry || preview) return null;
  return `The live site could not be read (${live.error}), so today's puzzle cannot be protected. Nothing was deployed. Try again in a minute. If it stops again, open probedaily.com in a browser: when the site loads there, fetchLive in scripts/archive.mjs no longer reads it and needs a fix before a deploy can run.`;
}

/**
 * Stage and commit the puzzle data, and only that: the commit names its paths,
 * so a change staged elsewhere (studio/, .claude/) stays out of it. Returns
 * false when the data has no change. Throws when git fails, so the site never
 * goes out with its data uncommitted.
 */
export function commitData(message, exec = run) {
  const paths = [...DATA_FILES, ...DATA_DIRS];
  if (!exec('git', ['add', '--', ...paths], { capture: true }).ok) throw new Error('Staging the puzzle data failed. Nothing was deployed.');
  if (exec('git', ['diff', '--cached', '--quiet', '--', ...paths], { capture: true }).ok) return false;
  if (!exec('git', ['commit', '-q', '-m', message, '--', ...paths]).ok) throw new Error('The commit failed. Nothing was deployed.');
  return true;
}

/** Commit the deploy record and the archived days, and only those. False when git fails. */
export function commitRecord(today, exec = run) {
  const paths = ['archive/deploys.jsonl', 'archive/days.jsonl'];
  return exec('git', ['add', '--', ...paths], { capture: true }).ok
    && exec('git', ['commit', '-q', '-m', `Record the ${today} deploy`, '--', ...paths], { capture: true }).ok;
}

/**
 * After a live deploy, bring the archive up to what the site now shows, so the
 * lineup that just went live is on record with this deploy and not only once
 * the Studio next reads the site. Returns the lines to print, with a warning
 * when `unconfirmed` names days the site did not show yet. It never throws:
 * the deploy is already live, and the Studio makes the same record later.
 */
export async function recordWentLive({ live, today, schedule, open, unconfirmed = [], sync = syncArchive }) {
  const later = 'The Studio records it when it next reads the live site.';
  if (!live?.ok) return [`Warning: the live site could not be read after the deploy (${live?.error ?? 'no answer'}), so the archive may not show what went live. ${later}`];
  let game;
  try {
    game = await open();
    const result = sync({ game: await game.load(), live, today, schedule });
    if (result.error) return [`Warning: the archive was not updated after the deploy (${result.error}). ${later}`];
    return [
      ...(result.recorded ?? []).map((d) => `Recorded ${d.date}, day ${d.day} (${d.source})`),
      ...(result.revised ?? []).map(() => "Recorded today's new lineup, keeping the earlier one"),
      // The last read may still be the site as it was before the deploy, and that read is all the archive got.
      ...(unconfirmed.length ? [`Warning: the site does not show the new days yet, so the archive may not show what went live. ${later}`] : []),
    ];
  } catch (error) {
    return [`Warning: the archive was not updated after the deploy (${error.message}). ${later}`];
  } finally {
    await game?.close();
  }
}

const step = (text) => console.log(`\n== ${text}`);

function run(command, args, { capture = false, env = process.env, timeout } = {}) {
  const result = spawnSync(command, args, { cwd: ROOT, env, stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit', encoding: 'utf8', timeout });
  if (result.error?.code === 'ETIMEDOUT') return { ok: false, out: '' };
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
  const { dry, preview, message } = parseArgs(process.argv.slice(2));

  step('Checking the working tree');
  const branch = git('branch', '--show-current');
  if (!preview && !dry && branch !== 'main') throw new Error(`On branch ${branch}. The live site ships only from main.`);
  const blocking = blockingChanges(git('status', '--porcelain'));
  if (blocking.length) {
    throw new Error(`Uncommitted changes outside the puzzle data would go out with this build:\n${blocking.map((p) => `  ${p}`).join('\n')}\nCommit or set them aside, then ship again.`);
  }
  if (!preview && !dry) {
    const stale = checkoutProblem();
    if (stale) throw new Error(stale);
  } else if (dry) {
    const warning = checkoutWarning(branch);
    if (warning) console.log(warning);
  }
  console.log(`On ${branch}, no uncommitted change outside the puzzle data.`);

  step('Reading the live site and updating the archive');
  const { openGame } = await import('./game.mjs');
  const game = await openGame();
  let today;
  let future;
  // A preview from a branch leaves no data change behind: the schedule is put back once the site is built.
  let putBack = () => false;
  const restore = () => {
    if (putBack()) console.log('Put src/data/schedule.json back as it was: a preview from a branch changes no data.');
  };
  try {
    const loaded = await game.load();
    today = loaded.calendar.dateKey(new Date());
    const live = await fetchLive();
    const unread = liveReadProblem(live, { dry, preview });
    if (unread) throw new Error(unread);
    // A preview from a branch writes nothing to the archive: only main keeps the record of what went live.
    const readOnly = dry || (Boolean(preview) && branch !== 'main');
    const sync = syncArchive({ game: loaded, live, today, schedule: JSON.parse(readFileSync(SCHEDULE_FILE, 'utf8')), dry: readOnly });
    if (sync.error) console.log(`Skipped: ${sync.error}`);
    for (const d of sync.recorded) console.log(`${readOnly ? 'Would record' : 'Recorded'} ${d.date}, day ${d.day} (${d.source})`);
    for (const c of sync.corrected) console.log(`${readOnly ? 'Would correct' : 'Corrected'} ${c.date}: it ${c.now ? 'went live with a different lineup' : 'never went live'}`);
    for (const r of sync.revised ?? []) console.log(`${readOnly ? 'Would record' : 'Recorded'} today's new lineup, keeping the earlier one`);
    if (!sync.error && !sync.recorded.length && !sync.corrected.length && !sync.revised?.length) console.log('Archive already up to date.');
    const written = sync.schedule ?? JSON.parse(readFileSync(SCHEDULE_FILE, 'utf8'));
    // An edit to today goes out with the rest. Only the prompts it adds face the checks below:
    // the others are what players already have.
    const playing = live.dates[today] ?? [];
    const schedule = keepToday(written, today, playing);
    if (schedule !== written) {
      // Nothing is written for today, and this build would close it for players already on it.
      if (!dry) {
        if (preview && branch !== 'main') putBack = savedCopy(SCHEDULE_FILE);
        writeFileSync(SCHEDULE_FILE, formatSchedule(schedule));
      }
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
  } catch (error) {
    restore();
    throw error;
  } finally {
    await game.close();
  }

  try {
    step('Validating rank answers');
    must('npm', ['run', '--silent', 'validate:surveys'], 'Validation');
    step('Running the tests');
    must('npm', ['test', '--silent'], 'The tests');
    step('Building the site');
    must('npm', ['run', '--silent', 'build'], 'The build', { env: buildEnv(process.env) });
  } finally {
    restore();
  }

  if (dry) {
    step('Dry run finished: checks pass and the build is ready. Nothing was committed or deployed.');
    return;
  }

  // A preview commits nothing: its data has not passed the checks a live deploy makes, and it may run on any branch.
  if (!preview) {
    step('Committing the puzzle data');
    if (commitData(message ?? 'Update the puzzle schedule')) console.log(git('log', '-1', '--format=%h %s'));
    else console.log('No data changes to commit.');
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
  if (deployed.status !== 0) throw new Error(preview ? 'The preview deploy failed.' : 'The deploy failed. The data is committed but not live.');
  const site = preview ? (deployed.stdout.match(/https:\/\/[\w-]+--[\w-]+\.web\.app/)?.[0] ?? null) : 'https://probedaily.com';

  step('Confirming the days ahead are live');
  let missing = future.map((d) => d.date);
  let shown;
  if (site) {
    for (let attempt = 0; attempt < 5 && missing.length; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 3000));
      shown = await fetchLive(site);
      missing = future.filter((d) => (shown.dates[d.date] ?? []).join(' ') !== d.refs.join(' ')).map((d) => d.date);
    }
  }
  const record = { at: new Date().toISOString(), commit, channel: preview ?? 'live', site, dates: future.map((d) => d.date), unconfirmed: missing };
  if (preview) {
    // The record of a preview is printed, not saved: archive/deploys.jsonl is tracked, and a preview commits nothing.
    console.log(`Preview record (not saved): ${JSON.stringify(record)}`);
  } else {
    appendDeploy(record);
    const lines = await recordWentLive({ live: shown ?? await fetchLive(site), today, schedule: JSON.parse(readFileSync(SCHEDULE_FILE, 'utf8')), open: openGame, unconfirmed: missing });
    for (const line of lines) console.log(line);
    if (!commitRecord(today)) console.log('Warning: the deploy record could not be committed. It stays in archive/ and goes out with the next deploy.');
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
