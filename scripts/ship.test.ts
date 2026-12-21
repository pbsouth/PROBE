import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import SCHEDULE from '../src/data/schedule.json';
import { formatSchedule } from './archive.mjs';
import { blockingChanges, buildEnv, checkoutProblem, checkoutWarning, commitData, commitRecord, DATA_FILES, keepToday, liveReadProblem, parseArgs, recordWentLive, savedCopy } from './ship.mjs';

/**
 * Git in a throwaway folder, in the shape ship.mjs runs commands. The GIT_ variables are
 * dropped so that a test started from a git hook can never reach the real repository.
 */
const ENV = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
const SETTINGS = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', '-c', 'init.defaultBranch=main'];
const execIn = (dir: string) => (command: string, args: string[]) => {
  const result = spawnSync(command, command === 'git' ? [...SETTINGS, ...args] : args, { cwd: dir, env: ENV, encoding: 'utf8' });
  return { ok: result.status === 0, out: (result.stdout ?? '').trimEnd() };
};
const write = (dir: string, path: string, text: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};
const scratch = () => mkdtempSync(join(tmpdir(), 'ship-test-'));

/** A repository holding the data files, the archive and one Studio file, all committed. */
function dataRepo(dir = scratch()) {
  mkdirSync(dir, { recursive: true });
  const exec = execIn(dir);
  const git = (...args: string[]) => {
    const result = exec('git', args);
    if (!result.ok) throw new Error(`git ${args.join(' ')} failed`);
    return result.out;
  };
  git('init', '-q');
  for (const path of [...DATA_FILES, 'archive/days.jsonl', 'archive/deploys.jsonl', 'studio/server/x.mjs']) write(dir, path, 'one\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'Start');
  return { dir, exec, git };
}

/** A clone on main of a made-up origin, and a way to move origin's main ahead of it. */
function clonedRepo() {
  const root = scratch();
  const inRoot = execIn(root);
  inRoot('git', ['init', '-q', '--bare', 'origin.git']);
  const seed = dataRepo(join(root, 'seed'));
  seed.git('push', '-q', join(root, 'origin.git'), 'main');
  inRoot('git', ['clone', '-q', join(root, 'origin.git'), 'work']);
  const work = execIn(join(root, 'work'));
  const commit = (exec: ReturnType<typeof execIn>, dir: string, path: string) => {
    write(dir, path, 'two\n');
    exec('git', ['add', '--', path]);
    exec('git', ['commit', '-q', '-m', `Change ${path}`]);
  };
  return {
    work,
    commitLocally: (path: string) => commit(work, join(root, 'work'), path),
    commitOnOrigin: (path: string) => {
      commit(seed.exec, seed.dir, path);
      seed.git('push', '-q', join(root, 'origin.git'), 'main');
    },
  };
}

describe('the ship guard', () => {
  it('lets puzzle data, the archive and tooling through', () => {
    const porcelain = [' M src/data/schedule.json', '?? archive/', ' M archive/ideas.jsonl', ' M .claude/skills/x.md', '?? studio/app/main.tsx'].join('\n');
    expect(blockingChanges(porcelain)).toEqual([]);
  });

  it('stops on anything that would change the build', () => {
    const porcelain = [' M src/app/App.tsx', '?? scripts/new.mjs', 'R  src/data/a.ts -> src/game/b.ts', ' M package.json'].join('\n');
    expect(blockingChanges(porcelain)).toEqual(['src/app/App.tsx', 'scripts/new.mjs', 'src/game/b.ts', 'package.json']);
  });
});

describe('the command line', () => {
  it('reads a live run, a dry run, a preview channel and a message', () => {
    expect(parseArgs([])).toEqual({ dry: false, preview: undefined, message: undefined });
    expect(parseArgs(['--dry'])).toMatchObject({ dry: true });
    expect(parseArgs(['--preview', 'studio-test'])).toMatchObject({ dry: false, preview: 'studio-test' });
    expect(parseArgs(['--preview', 'studio-test', '--message', 'Fill next week'])).toEqual({ dry: false, preview: 'studio-test', message: 'Fill next week' });
    expect(parseArgs(['--message', '-- a note that opens with dashes'])).toMatchObject({ message: '-- a note that opens with dashes' });
  });

  it('refuses --preview with no channel name, which would otherwise deploy to the live site', () => {
    expect(() => parseArgs(['--preview'])).toThrow(/--preview needs a channel name/);
    expect(() => parseArgs(['--preview', '--message', 'x'])).toThrow(/--preview needs a channel name/);
    expect(() => parseArgs(['--preview', '--dry'])).toThrow(/--preview needs a channel name/);
  });

  it('refuses --message with no text and an option it does not know', () => {
    expect(() => parseArgs(['--message'])).toThrow(/--message needs the commit message/);
    expect(() => parseArgs(['--message', '--dry'])).toThrow(/--message needs the commit message/);
    expect(() => parseArgs(['--dri'])).toThrow(/Unknown option --dri/);
    expect(() => parseArgs(['studio-test'])).toThrow(/Unknown option studio-test/);
  });
});

describe('the checkout a live deploy builds from', { timeout: 30_000 }, () => {
  it('passes when main matches origin/main', () => {
    expect(checkoutProblem(clonedRepo().work)).toBeNull();
  });

  it('stops when main is behind origin/main, and names the repair', () => {
    const repo = clonedRepo();
    repo.commitOnOrigin('src/app/App.tsx');
    const problem = checkoutProblem(repo.work);
    expect(problem).toMatch(/1 commit behind origin\/main/);
    expect(problem).toMatch(/\/pr-merged/);
    expect(problem).toMatch(/git pull --rebase --autostash/);
  });

  it('stops when main is behind and also holds data commits of its own', () => {
    const repo = clonedRepo();
    repo.commitOnOrigin('src/app/App.tsx');
    repo.commitLocally('src/data/schedule.json');
    expect(checkoutProblem(repo.work)).toMatch(/behind origin\/main/);
  });

  it('reads origin/main afresh even when the checkout does not track that branch', () => {
    const repo = clonedRepo();
    // A clone made for one other branch: a plain fetch of main would leave origin/main unset.
    repo.work('git', ['config', 'remote.origin.fetch', '+refs/heads/other:refs/remotes/origin/other']);
    repo.work('git', ['update-ref', '-d', 'refs/remotes/origin/main']);
    expect(checkoutProblem(repo.work)).toBeNull();
    repo.commitOnOrigin('src/app/App.tsx');
    expect(checkoutProblem(repo.work)).toMatch(/1 commit behind origin\/main/);
  });

  it('lets data commits that wait for a push through', () => {
    const repo = clonedRepo();
    repo.commitLocally('src/data/schedule.json');
    repo.commitLocally('archive/deploys.jsonl');
    expect(checkoutProblem(repo.work)).toBeNull();
  });

  it('stops on a local commit outside the puzzle data, tooling included', () => {
    const repo = clonedRepo();
    repo.commitLocally('archive/days.jsonl');
    repo.commitLocally('studio/server/x.mjs');
    repo.commitLocally('scripts/new.mjs');
    const problem = checkoutProblem(repo.work);
    expect(problem).toMatch(/not on origin\/main/);
    expect(problem).toContain('\n  scripts/new.mjs\n  studio/server/x.mjs\n');
    expect(problem).not.toMatch(/days\.jsonl/);
    expect(problem).toMatch(/pull request/);
  });

  it('stops when origin/main cannot be fetched', () => {
    const calls: string[] = [];
    const offline = (_command: string, args: string[]) => {
      calls.push(args[0]!);
      return { ok: false, out: '' };
    };
    const problem = checkoutProblem(offline);
    expect(problem).toMatch(/origin\/main could not be fetched/);
    expect(problem).toMatch(/git fetch origin main/);
    expect(calls).toEqual(['fetch']);
  });

  it('stops when the checkout cannot be compared with origin/main', () => {
    const noCounts = (_command: string, args: string[]) => ({ ok: args[0] === 'fetch', out: '' });
    const problem = checkoutProblem(noCounts);
    expect(problem).toMatch(/could not be compared with origin\/main/);
    expect(problem).toMatch(/git fetch origin main/);
  });
});

describe('the checkout on a dry run', { timeout: 30_000 }, () => {
  it('says nothing when a live deploy would pass', () => {
    expect(checkoutWarning('main', clonedRepo().work)).toBeNull();
  });

  it('warns, without stopping, when a live deploy would stop on a main that is behind', () => {
    const repo = clonedRepo();
    repo.commitOnOrigin('src/app/App.tsx');
    const warning = checkoutWarning('main', repo.work);
    expect(warning).toMatch(/^Warning: a live deploy would stop here\. main is 1 commit behind origin\/main/);
  });

  it('warns about a branch other than main without comparing it with origin/main', () => {
    const calls: string[] = [];
    const exec = (_command: string, args: string[]) => {
      calls.push(args[0]!);
      return { ok: true, out: '' };
    };
    expect(checkoutWarning('fix/a-branch', exec)).toMatch(/^Warning: a live deploy would stop here\. On branch fix\/a-branch\. The live site ships only from main\./);
    expect(calls).toEqual([]);
  });
});

describe('a preview from a branch', () => {
  it('puts the schedule file back as it was, once', () => {
    const dir = scratch();
    const file = join(dir, 'schedule.json');
    writeFileSync(file, 'before\n');
    const putBack = savedCopy(file);
    expect(putBack()).toBe(false);
    writeFileSync(file, 'kept for the build\n');
    expect(putBack()).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe('before\n');
    expect(putBack()).toBe(false);
  });
});

describe('reading the live site before a deploy', () => {
  const down = { ok: false, error: 'offline', dates: {} };

  it('stops a live deploy when the site cannot be read, since today could close for players', () => {
    expect(liveReadProblem(down, { dry: false, preview: undefined })).toMatch(/could not be read \(offline\)/);
  });

  it('names the repair for a read that keeps failing while the site loads in a browser', () => {
    const problem = liveReadProblem(down, { dry: false, preview: undefined });
    expect(problem).toMatch(/open probedaily\.com in a browser/);
    expect(problem).toMatch(/fetchLive in scripts\/archive\.mjs/);
  });

  it('lets a dry run and a preview go on, and any run when the site is read', () => {
    expect(liveReadProblem(down, { dry: true, preview: undefined })).toBeNull();
    expect(liveReadProblem(down, { dry: false, preview: 'studio-test' })).toBeNull();
    expect(liveReadProblem({ ok: true, dates: {} }, { dry: false, preview: undefined })).toBeNull();
  });
});

describe('the data commit', { timeout: 30_000 }, () => {
  it('holds the puzzle data and the archive only, and leaves other staged changes staged', () => {
    const { dir, exec, git } = dataRepo();
    write(dir, 'src/data/schedule.json', 'two\n');
    write(dir, 'archive/ideas.jsonl', 'new\n');
    write(dir, 'studio/server/x.mjs', 'two\n');
    write(dir, '.claude/skills/x.md', 'new\n');
    git('add', '--', 'studio/server/x.mjs', '.claude/skills/x.md');
    expect(commitData('Update the puzzle schedule', exec)).toBe(true);
    expect(git('show', '--name-only', '--format=%s', 'HEAD').split('\n').filter(Boolean)).toEqual(['Update the puzzle schedule', 'archive/ideas.jsonl', 'src/data/schedule.json']);
    expect(git('diff', '--cached', '--name-only').split('\n')).toEqual(['.claude/skills/x.md', 'studio/server/x.mjs']);
  });

  it('makes no commit when only other paths are staged', () => {
    const { dir, exec, git } = dataRepo();
    write(dir, 'studio/server/x.mjs', 'two\n');
    git('add', '--', 'studio/server/x.mjs');
    expect(commitData('Update the puzzle schedule', exec)).toBe(false);
    expect(git('log', '--format=%s')).toBe('Start');
  });

  it('stops the run when the data cannot be staged, instead of deploying it uncommitted', () => {
    const { dir, exec, git } = dataRepo();
    write(dir, 'src/data/schedule.json', 'two\n');
    // Another git process holds the index.
    write(dir, '.git/index.lock', '');
    expect(() => commitData('Update the puzzle schedule', exec)).toThrow(/Staging the puzzle data failed\. Nothing was deployed\./);
    expect(git('log', '--format=%s')).toBe('Start');
  });

  it('stops the run when the commit fails', () => {
    const failing = (_command: string, args: string[]) => ({ ok: args[0] === 'add', out: '' });
    expect(() => commitData('Update the puzzle schedule', failing)).toThrow(/The commit failed\. Nothing was deployed\./);
  });
});

describe('the deploy record', { timeout: 30_000 }, () => {
  it('is committed with the archived days and nothing else', () => {
    const { dir, exec, git } = dataRepo();
    write(dir, 'archive/deploys.jsonl', 'two\n');
    write(dir, 'archive/days.jsonl', 'two\n');
    write(dir, 'archive/ideas.jsonl', 'new\n');
    write(dir, 'studio/server/x.mjs', 'two\n');
    git('add', '--', 'studio/server/x.mjs');
    expect(commitRecord('2026-11-19', exec)).toBe(true);
    expect(git('show', '--name-only', '--format=%s', 'HEAD').split('\n').filter(Boolean)).toEqual(['Record the 2026-11-19 deploy', 'archive/days.jsonl', 'archive/deploys.jsonl']);
    expect(git('diff', '--cached', '--name-only')).toBe('studio/server/x.mjs');
  });

  it('reports a commit that could not be made', () => {
    const { dir, exec } = dataRepo();
    write(dir, 'archive/deploys.jsonl', 'two\n');
    write(dir, '.git/index.lock', '');
    expect(commitRecord('2026-11-19', exec)).toBe(false);
  });
});

describe('the archive after a live deploy', () => {
  const lineup = ['e1', 'r1', 'e2', 'r2', 'e3', 'r3', 'e4'];
  const live = { ok: true, closes: true, dates: { '2026-11-19': lineup } };
  /** A game that only counts how often it is opened and closed. */
  const fakeGame = () => {
    const seen = { opened: 0, closed: 0 };
    const open = async () => {
      seen.opened += 1;
      return { load: async () => ({ name: 'game' }), close: async () => { seen.closed += 1; } };
    };
    return { seen, open };
  };

  it('is brought up to the lineup the site now shows', async () => {
    const { seen, open } = fakeGame();
    const calls: Record<string, unknown>[] = [];
    const sync = (input: Record<string, unknown>) => {
      calls.push(input);
      return { recorded: [], corrected: [], revised: [{ date: '2026-11-19' }] };
    };
    const lines = await recordWentLive({ live, today: '2026-11-19', schedule: { '2026-11-19': lineup }, open, sync });
    expect(calls).toEqual([{ game: { name: 'game' }, live, today: '2026-11-19', schedule: { '2026-11-19': lineup } }]);
    expect(lines).toEqual(["Recorded today's new lineup, keeping the earlier one"]);
    expect(seen).toEqual({ opened: 1, closed: 1 });
  });

  it('says nothing when the archive already matches', async () => {
    const { open } = fakeGame();
    expect(await recordWentLive({ live, today: '2026-11-19', schedule: {}, open, sync: () => ({ recorded: [], corrected: [], revised: [] }) })).toEqual([]);
  });

  it('is left alone, with a warning, when the site cannot be read', async () => {
    const { seen, open } = fakeGame();
    let synced = false;
    const lines = await recordWentLive({ live: { ok: false, error: 'offline', dates: {} }, today: '2026-11-19', schedule: {}, open, sync: () => { synced = true; return { recorded: [], corrected: [] }; } });
    expect(lines.join(' ')).toMatch(/Warning: .*offline/);
    expect(synced).toBe(false);
    expect(seen.opened).toBe(0);
  });

  it('warns when the site did not show the new days, since the archive may still hold the old lineup', async () => {
    const { open } = fakeGame();
    const lines = await recordWentLive({ live, today: '2026-11-19', schedule: {}, open, unconfirmed: ['2026-11-20'], sync: () => ({ recorded: [], corrected: [], revised: [] }) });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Warning: the site does not show the new days yet, so the archive may not show what went live\. The Studio records it/);
  });

  it('gives no such warning when every day was confirmed', async () => {
    const { open } = fakeGame();
    expect(await recordWentLive({ live, today: '2026-11-19', schedule: {}, open, unconfirmed: [], sync: () => ({ recorded: [], corrected: [], revised: [] }) })).toEqual([]);
  });

  it('warns instead of failing a deploy that is already live', async () => {
    const { seen, open } = fakeGame();
    const lines = await recordWentLive({ live, today: '2026-11-19', schedule: {}, open, sync: () => { throw new Error('disk full'); } });
    expect(lines.join(' ')).toMatch(/Warning: .*disk full/);
    expect(seen.closed).toBe(1);
  });
});

describe('the build', () => {
  it('is always a production build, whatever NODE_ENV the Studio or Vite left behind', () => {
    expect(buildEnv({ NODE_ENV: 'development', PATH: '/bin' })).toEqual({ NODE_ENV: 'production', PATH: '/bin' });
    expect(buildEnv({}).NODE_ENV).toBe('production');
  });
});

describe('today on a deploy', () => {
  const live = ['e1', 'r1', 'e2', 'r2', 'e3', 'r3', 'e4'];

  it('keeps the puzzle players are on when nothing is written for today', () => {
    expect(keepToday({ '2026-11-20': ['e9'] }, '2026-11-19', live)).toEqual({ '2026-11-19': live, '2026-11-20': ['e9'] });
  });

  it('leaves a lineup written for today, and a closed today, alone', () => {
    const written = { '2026-11-19': ['e5', 'r5', 'e6', 'r6', 'e7', 'r7', 'e8'] };
    expect(keepToday(written, '2026-11-19', live)).toBe(written);
    expect(keepToday({}, '2026-11-19', [])).toEqual({});
  });
});

describe('the schedule file', () => {
  it('is written one day per line, in date order', () => {
    expect(formatSchedule({ '2026-11-05': ['e2', 'r2'], '2026-11-04': ['e1', 'r1'] })).toBe(
      '{\n  "2026-11-04": ["e1", "r1"],\n  "2026-11-05": ["e2", "r2"]\n}\n',
    );
  });

  it('round-trips the real schedule unchanged', () => {
    expect(formatSchedule(SCHEDULE)).toBe(readFileSync('src/data/schedule.json', 'utf8'));
  });
});
