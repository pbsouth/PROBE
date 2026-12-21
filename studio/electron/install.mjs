#!/usr/bin/env node
/**
 * Builds "PROBE Studio.app" and puts it in /Applications (or ~/Applications when
 * /Applications is not writable). The app holds only a small loader that runs
 * studio/electron/main.mjs from this repo, so it always runs the repo's current
 * code and data: rebuild only after moving the repo or updating Electron. An
 * app whose repo has moved says so when it is opened.
 *
 *   npm run studio:install
 */
import { spawnSync } from 'node:child_process';
import { accessSync, constants, cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const STUDIO = fileURLToPath(new URL('..', import.meta.url));
const REPO = fileURLToPath(new URL('../..', import.meta.url));
const NAME = 'PROBE Studio';

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  // A command that could not start has no output, only an error.
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed:\n${result.error?.message ?? (result.stderr || result.stdout)}`);
  return result.stdout;
}

/** icon.svg to a macOS .icns, with the tools every Mac has. */
function makeIcon(work) {
  run('qlmanage', ['-t', '-s', '1024', '-o', work, join(STUDIO, 'electron/icon.svg')]);
  const png = join(work, 'icon.svg.png');
  const set = join(work, 'icon.iconset');
  mkdirSync(set);
  for (const size of [16, 32, 128, 256, 512]) {
    run('sips', ['-z', String(size), String(size), png, '--out', join(set, `icon_${size}x${size}.png`)]);
    run('sips', ['-z', String(size * 2), String(size * 2), png, '--out', join(set, `icon_${size}x${size}@2x.png`)]);
  }
  run('iconutil', ['-c', 'icns', set, '-o', join(work, 'icon.icns')]);
  return join(work, 'icon.icns');
}

function destination() {
  for (const dir of ['/Applications', join(homedir(), 'Applications')]) {
    try {
      mkdirSync(dir, { recursive: true });
      accessSync(dir, constants.W_OK);
      return dir;
    } catch {
      // try the next one
    }
  }
  throw new Error('Neither /Applications nor ~/Applications is writable.');
}

/** Whether this checkout is a linked git worktree: a temporary folder for one branch. */
export function linkedWorktree(cwd = STUDIO) {
  // A GIT_DIR or GIT_WORK_TREE left in the environment, as under a git hook, would make git answer for another repository.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const dir = (flag) => {
    const result = spawnSync('git', ['rev-parse', '--path-format=absolute', flag], { cwd, encoding: 'utf8', env });
    return result.status === 0 ? result.stdout.trim() : '';
  };
  const own = dir('--git-dir');
  const shared = dir('--git-common-dir');
  return Boolean(own && shared && own !== shared);
}

/**
 * The app's entry file. It runs the Studio from the repo, and when that fails
 * it says why: most often the PROBE folder was moved after the install.
 */
export function loaderSource(mainUrl, repo) {
  return `// Runs the Studio from the PROBE repo, so the app always uses its current code.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MAIN = ${JSON.stringify(mainUrl)};
const REPO = ${JSON.stringify(repo)};

try {
  await import(MAIN);
} catch (error) {
  const electron = await import('electron');
  const { app, dialog } = electron.default ?? electron;
  const text = existsSync(fileURLToPath(MAIN))
    ? 'PROBE Studio could not load its code from ' + REPO + '.\\n\\n' + (error?.message ?? error)
    : 'The PROBE folder is no longer at ' + REPO + '.\\n\\nIf it moved, open a terminal in its new place and run "npm run studio:install".';
  dialog.showErrorBox('PROBE Studio could not start', text);
  app.exit(1);
}
`;
}

/** Puts the built app at `target`. It is copied beside the old app first, so a copy that fails leaves the old app in place. */
export function replaceApp(app, target) {
  const staged = `${target}.new`;
  rmSync(staged, { recursive: true, force: true });
  try {
    cpSync(app, staged, { recursive: true, verbatimSymlinks: true });
  } catch (error) {
    rmSync(staged, { recursive: true, force: true });
    throw error;
  }
  rmSync(target, { recursive: true, force: true });
  renameSync(staged, target);
}

async function main() {
  if (process.platform !== 'darwin') throw new Error(`${NAME}.app can only be built on macOS.`);
  // The app runs the code and data of the checkout that installed it, so that must be the folder that stays.
  if (linkedWorktree()) throw new Error(`${REPO} is a git worktree. Run "npm run studio:install" in the main folder, or the app stops working when this worktree is removed.`);
  const work = mkdtempSync(join(tmpdir(), 'probe-studio-'));
  try {
    const stage = join(work, 'stage');
    mkdirSync(stage);
    const mainUrl = pathToFileURL(join(STUDIO, 'electron/main.mjs')).href;
    writeFileSync(join(stage, 'package.json'), JSON.stringify({ name: 'probe-studio', productName: NAME, version: '1.0.0', type: 'module', main: 'loader.mjs' }, null, 2));
    writeFileSync(join(stage, 'loader.mjs'), loaderSource(mainUrl, REPO.replace(/\/$/, '')));
    const electronVersion = JSON.parse(readFileSync(join(STUDIO, 'node_modules/electron/package.json'), 'utf8')).version;
    console.log(`Building ${NAME} with Electron ${electronVersion}`);
    // Loaded here, so the helpers above can be used and tested without the packager.
    const { packager } = await import('@electron/packager');
    const [built] = await packager({
      dir: stage,
      name: NAME,
      out: join(work, 'out'),
      platform: 'darwin',
      arch: process.arch,
      electronVersion,
      icon: makeIcon(work),
      appBundleId: 'com.probedaily.studio',
      appCategoryType: 'public.app-category.productivity',
      asar: false,
      overwrite: true,
    });
    const app = join(built, `${NAME}.app`);
    // Renaming the bundle invalidates Electron's signature; an ad-hoc one lets macOS run it.
    run('codesign', ['--force', '--deep', '--sign', '-', app]);
    const target = join(destination(), `${NAME}.app`);
    replaceApp(app, target);
    console.log(`Installed ${target}, which runs the Studio from ${REPO}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
