#!/usr/bin/env node
/**
 * Builds "PROBE Studio.app" and puts it in /Applications (or ~/Applications when
 * /Applications is not writable). The app holds only a small loader that runs
 * studio/electron/main.mjs from this repo, so it always runs the repo's current
 * code and data: rebuild only after moving the repo or updating Electron.
 *
 *   npm run studio:install
 */
import { packager } from '@electron/packager';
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
  const dir = (flag) => {
    const result = spawnSync('git', ['rev-parse', '--path-format=absolute', flag], { cwd, encoding: 'utf8' });
    return result.status === 0 ? result.stdout.trim() : '';
  };
  const own = dir('--git-dir');
  const shared = dir('--git-common-dir');
  return Boolean(own && shared && own !== shared);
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
    writeFileSync(join(stage, 'loader.mjs'), `// Runs the Studio from the PROBE repo, so the app always uses its current code.\nawait import(${JSON.stringify(mainUrl)});\n`);
    const electronVersion = JSON.parse(readFileSync(join(STUDIO, 'node_modules/electron/package.json'), 'utf8')).version;
    console.log(`Building ${NAME} with Electron ${electronVersion}`);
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
    // Copied beside the old app first, so a copy that fails leaves the old app in place.
    const staged = `${target}.new`;
    rmSync(staged, { recursive: true, force: true });
    cpSync(app, staged, { recursive: true, verbatimSymlinks: true });
    rmSync(target, { recursive: true, force: true });
    renameSync(staged, target);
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
