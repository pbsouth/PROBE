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
import { accessSync, constants, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const STUDIO = fileURLToPath(new URL('..', import.meta.url));
const NAME = 'PROBE Studio';

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed:\n${result.stderr || result.stdout}`);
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

async function main() {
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
    rmSync(target, { recursive: true, force: true });
    cpSync(app, target, { recursive: true, verbatimSymlinks: true });
    console.log(`Installed ${target}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
