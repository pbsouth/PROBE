import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('./check-protected.sh', import.meta.url));

// A scratch repository with a base commit on main and one branch per case.
let repo: string;
const git = (...args: string[]) => {
  const result = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
};
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
};
const check = (...args: string[]) => spawnSync('sh', [SCRIPT, ...args], { cwd: repo, encoding: 'utf8' });

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'check-protected-'));
  git('init', '-q', '-b', 'main');
  write('README.md', 'one\n');
  write('firestore.rules', 'rules\n');
  write('src/game/engine.ts', 'export {};\n');
  git('add', '.');
  git('commit', '-q', '-m', 'Base');

  git('checkout', '-q', '-b', 'clean');
  write('README.md', 'two\n');
  git('commit', '-q', '-am', 'Change the readme');

  git('checkout', '-q', '-b', 'touched', 'main');
  write('firestore.rules', 'other rules\n');
  write('src/game/engine.ts', 'export const a = 1;\n');
  write('README.md', 'three\n');
  git('commit', '-q', '-am', 'Change protected files');
});

afterAll(() => rmSync(repo, { recursive: true, force: true }));

describe('check-protected.sh', () => {
  it('prints nothing and exits 0 when no protected file changed', () => {
    const result = check('main...clean');
    expect(result.stdout).toBe('');
    expect(result.status).toBe(0);
  });

  it('prints each protected path and exits 1 when one changed', () => {
    const result = check('main...touched');
    expect(result.stdout.trim().split('\n').sort()).toEqual(['firestore.rules', 'src/game/engine.ts']);
    expect(result.status).toBe(1);
  });

  it('exits 2 with a message on stderr when git cannot read the base', () => {
    const result = check('no-such-ref...touched');
    expect(result.stdout).toBe('');
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/check-protected: git diff failed/);
  });

  it('uses origin/main...HEAD by default, and fails when that base is missing', () => {
    const result = check();
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/origin\/main\.\.\.HEAD/);
  });
});
