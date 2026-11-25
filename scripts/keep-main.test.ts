import { describe, expect, it } from 'vitest';
import { blockedSwitch } from '../.claude/hooks/keep-main.mjs';

// The folder the Studio publishes from is /repo; its worktrees live under it.
const isMain = (dir: string) => dir === '/repo';
const REFS = ['main', 'HEAD', 'claude/according-to', 'origin/main', '9776e1b'];
const isRef = (_dir: string, name: string) => REFS.includes(name);
const check = (command: string, cwd = '/repo') => blockedSwitch(command, cwd, isMain, isRef);

describe('keeping the main folder on main', () => {
  it.each([
    'git checkout -b claude/according-to',
    'git checkout -B claude/x origin/main',
    'git checkout --orphan scratch',
    'git checkout claude/according-to',
    'git checkout origin/main',
    'git checkout 9776e1b',
    'git checkout -',
    'git checkout --detach',
    'git switch -c claude/x',
    'git switch --create claude/x',
    'git switch claude/according-to',
    'git switch --detach main',
    'git switch -',
    'gh pr checkout 1',
    'git status && git checkout -b claude/x',
    'git add . ; git switch -c claude/x',
    '(git checkout -b claude/x)',
    'git -C /repo checkout -b claude/x',
    '/usr/bin/git checkout -b claude/x',
    'GIT_TRACE=1 git checkout -b claude/x',
  ])('stops %s in the main folder', (command) => {
    expect(check(command)).toMatch(/stays on main/);
  });

  it.each([
    'git status',
    'git log --oneline main..claude/according-to',
    'git checkout main',
    'git switch main',
    'git checkout HEAD',
    'git checkout -- src/data/schedule.json',
    'git checkout claude/according-to -- scripts/ship.mjs',
    'git checkout HEAD src/data/schedule.json',
    'git checkout src/app/App.tsx',
    'git checkout .',
    'git worktree add .claude/worktrees/x -b claude/x',
    'git fetch . claude/according-to:main',
    'git commit -m "Never git checkout -b in the main folder; use a worktree"',
    "git commit -m 'git switch -c is blocked here'",
    'echo git checkout -b claude/x',
    'git commit -F - <<EOF\nKeep main\n\ngit checkout -b claude/x\nEOF',
    "cat > notes.md <<'END'\ngit switch -c claude/x\nEND\ngit status",
  ])('lets %s through', (command) => {
    expect(check(command)).toBeNull();
  });

  it('lets any branch through in a worktree', () => {
    expect(check('git checkout -b claude/x', '/repo/.claude/worktrees/y')).toBeNull();
    expect(check('gh pr checkout 1', '/repo/.claude/worktrees/y')).toBeNull();
  });

  it('follows cd and -C to the folder git runs in', () => {
    expect(check('cd .claude/worktrees/y && git checkout -b claude/x')).toBeNull();
    expect(check('cd /repo && git checkout -b claude/x', '/repo/.claude/worktrees/y')).toMatch(/stays on main/);
    expect(check('git -C /repo switch -c claude/x', '/elsewhere')).toMatch(/stays on main/);
    expect(check('git -C .claude/worktrees/y switch -c claude/x')).toBeNull();
  });

  it('says what to do instead', () => {
    const reason = check('git checkout -b claude/x') ?? '';
    expect(reason).toContain('git checkout -b claude/x');
    expect(reason).toMatch(/Publish/);
    expect(reason).toMatch(/worktree/);
  });
});
