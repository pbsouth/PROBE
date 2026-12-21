import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { linkedWorktree, loaderSource, replaceApp } from '../electron/install.mjs';

const made: string[] = [];
function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'probe-install-test-'));
  made.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/**
 * Runs the app's loader with plain node. A pretend "electron" package stands
 * in for the real one: its error box prints what it was given, and its exit
 * ends the process.
 */
function runLoader(main: string | null) {
  const dir = scratch();
  const repo = join(dir, 'repo');
  mkdirSync(join(repo, 'studio/electron'), { recursive: true });
  const mainFile = join(repo, 'studio/electron/main.mjs');
  if (main !== null) writeFileSync(mainFile, main);
  const app = join(dir, 'app');
  mkdirSync(join(app, 'node_modules/electron'), { recursive: true });
  writeFileSync(join(app, 'node_modules/electron/package.json'), JSON.stringify({ name: 'electron', main: 'index.js' }));
  writeFileSync(join(app, 'node_modules/electron/index.js'), `
    module.exports = {
      dialog: { showErrorBox: (title, text) => console.log('BOX ' + JSON.stringify({ title, text })) },
      app: { exit: (code) => process.exit(code) },
    };
  `);
  writeFileSync(join(app, 'package.json'), JSON.stringify({ type: 'module' }));
  writeFileSync(join(app, 'loader.mjs'), loaderSource(pathToFileURL(mainFile).href, repo));
  const result = spawnSync(process.execPath, [join(app, 'loader.mjs')], { encoding: 'utf8' });
  const box = result.stdout.match(/^BOX (.*)$/m);
  return { repo, status: result.status, stdout: result.stdout, box: box ? (JSON.parse(box[1]!) as { title: string; text: string }) : null };
}

describe('the installed app\'s loader', () => {
  it('runs the Studio from the repo and shows nothing when it loads', () => {
    const ran = runLoader('console.log("MAIN RAN");');
    expect(ran.stdout).toContain('MAIN RAN');
    expect(ran.box).toBeNull();
    expect(ran.status).toBe(0);
  });

  it('says the PROBE folder moved, and how to install again, when the repo is gone', () => {
    const ran = runLoader(null);
    expect(ran.box?.title).toBe('PROBE Studio could not start');
    expect(ran.box?.text).toContain(ran.repo);
    expect(ran.box?.text).toContain('npm run studio:install');
    expect(ran.status).toBe(1);
  });

  it('shows the error itself when the repo is there but its code does not load', () => {
    const ran = runLoader('throw new Error("broken on purpose");');
    expect(ran.box?.text).toContain('broken on purpose');
    expect(ran.box?.text).not.toContain('npm run studio:install');
    expect(ran.status).toBe(1);
  });

  it('keeps a path with quotes or a backslash as text, not code', () => {
    const source = loaderSource('file:///a/%22b/main.mjs', 'a "quoted" \\ `folder` ${x}');
    expect(source).toContain(JSON.stringify('a "quoted" \\ `folder` ${x}'));
  });
});

describe('linkedWorktree', () => {
  // Git settings and GIT_ variables of the machine must not reach these commands: a signing rule would stop the commit, and GIT_DIR would point them at another repository.
  const env: NodeJS.ProcessEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const git = (cwd: string, ...args: string[]) => {
    const result = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env });
    if (result.status !== 0) throw new Error(result.stderr);
  };
  const checkouts = () => {
    const dir = scratch();
    const main = join(dir, 'main');
    mkdirSync(main);
    git(main, 'init', '--quiet');
    git(main, 'commit', '--quiet', '--allow-empty', '-m', 'Start');
    git(main, 'worktree', 'add', '--quiet', '-b', 'side', join(dir, 'side'));
    return { main, side: join(dir, 'side') };
  };
  afterEach(() => { vi.unstubAllEnvs(); });

  it('is false in a main checkout and true in a worktree made from it', () => {
    const { main, side } = checkouts();
    expect(linkedWorktree(main)).toBe(false);
    expect(linkedWorktree(side)).toBe(true);
  });

  it('looks at the folder it is given, not at a repository named in GIT_DIR', () => {
    const { main, side } = checkouts();
    vi.stubEnv('GIT_DIR', join(main, '.git'));
    expect(linkedWorktree(side)).toBe(true);
    expect(linkedWorktree(main)).toBe(false);
  });

  it('is false outside a git repository', () => {
    expect(linkedWorktree(scratch())).toBe(false);
  });
});

describe('replaceApp', () => {
  const bundle = (dir: string, name: string, text: string) => {
    mkdirSync(join(dir, name, 'Contents'), { recursive: true });
    writeFileSync(join(dir, name, 'Contents/mark.txt'), text);
    return join(dir, name);
  };

  it('puts the new app in place of the old one and leaves no staged copy', () => {
    const dir = scratch();
    const built = bundle(dir, 'built.app', 'new');
    const target = bundle(dir, 'Installed.app', 'old');
    writeFileSync(join(target, 'Contents/only-in-old.txt'), 'x');
    replaceApp(built, target);
    expect(readFileSync(join(target, 'Contents/mark.txt'), 'utf8')).toBe('new');
    expect(existsSync(join(target, 'Contents/only-in-old.txt'))).toBe(false);
    expect(existsSync(`${target}.new`)).toBe(false);
  });

  it('installs where there was no app before', () => {
    const dir = scratch();
    const target = join(dir, 'Installed.app');
    replaceApp(bundle(dir, 'built.app', 'new'), target);
    expect(readFileSync(join(target, 'Contents/mark.txt'), 'utf8')).toBe('new');
  });

  it('keeps the old app, and no staged copy, when the copy fails', () => {
    const dir = scratch();
    const target = bundle(dir, 'Installed.app', 'old');
    expect(() => replaceApp(join(dir, 'missing.app'), target)).toThrow();
    expect(readFileSync(join(target, 'Contents/mark.txt'), 'utf8')).toBe('old');
    expect(existsSync(`${target}.new`)).toBe(false);
  });
});
