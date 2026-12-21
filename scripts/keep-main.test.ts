import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { blockedSwitch, offMain, isRef as realIsRef } from '../.claude/hooks/keep-main.mjs';

// The folder the Studio publishes from is /repo; its worktrees live under it.
const isMain = (dir: string) => dir === '/repo';
const REFS = ['main', 'HEAD', 'claude/according-to', 'origin/main', '9776e1b'];
const isRef = (_dir: string, name: string) => REFS.includes(name);
const ENV = { HOME: '/home/me', CLAUDE_PROJECT_DIR: '/repo' };
const check = (command: string, cwd = '/repo') => blockedSwitch(command, cwd, isMain, isRef, ENV);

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
    // After a shell keyword.
    'if true; then git checkout -b claude/x; fi',
    'if git checkout -b claude/x; then :; fi',
    'if false; then :; else git checkout -b claude/x; fi',
    'for b in claude/x; do git switch $b; done',
    'while git switch -c claude/x; do :; done',
    '{ git checkout -b claude/x; }',
    '! git switch -c claude/x',
    // A branch name followed by a bare `--` is still a branch switch.
    'git checkout claude/according-to --',
    // Behind a wrapper.
    'timeout 5 git checkout -b claude/x',
    'timeout -k 1 5 git checkout -b claude/x',
    'nohup git checkout -b claude/x',
    'echo claude/x | xargs git checkout -b',
    'echo claude/x | xargs -n 1 git switch -c',
    'bash -c "git checkout -b claude/x"',
    "sh -c 'git status && git switch -c claude/x'",
    'eval git checkout -b claude/x',
    'eval "git checkout -b claude/x"',
    'echo `git checkout -b claude/x`',
    // The folder is named through a variable.
    'git -C $CLAUDE_PROJECT_DIR checkout -b claude/x',
    'git -C "${CLAUDE_PROJECT_DIR}" checkout -b claude/x',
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
    'git checkout -- ',
    'git checkout src/app/App.tsx --',
    'if git diff --quiet; then git status; fi',
    'for f in a b; do git checkout HEAD "$f"; done',
    'timeout 5 git status',
    'git diff --name-only | xargs git checkout --',
    'bash -c "git status"',
    'bash scripts/build.sh',
    'eval "echo git checkout -b claude/x"',
    'git commit -m "Use `git switch -c` only in a worktree"',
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

  it('forgets a cd made inside a subshell', () => {
    expect(check('(cd .claude/worktrees/y && npm ci); git checkout -b claude/x')).toMatch(/stays on main/);
    expect(check('(cd /repo && git status); git checkout -b claude/x', '/repo/.claude/worktrees/y')).toBeNull();
    expect(check('(cd .claude/worktrees/y && git checkout -b claude/x)')).toBeNull();
    expect(check('echo $(cd .claude/worktrees/y && pwd); git switch -c claude/x')).toMatch(/stays on main/);
  });

  it('does not read the ) of a case pattern as the end of a subshell', () => {
    expect(check('( cd .claude/worktrees/y; case $x in a) git checkout -b claude/x;; esac )')).toBeNull();
    expect(check('( cd .claude/worktrees/y; case $x in (a|b) true;; *) git switch -c claude/x;; esac )')).toBeNull();
    expect(check('( cd .claude/worktrees/y; case $x in a) (cd /repo && git status);; esac; git checkout -b claude/x )')).toBeNull();
    // The subshell still ends after esac, and a subshell inside an arm still ends at its own ).
    expect(check('( cd .claude/worktrees/y; case $x in a) true;; esac ); git checkout -b claude/x')).toMatch(/stays on main/);
    expect(check('case $x in a) (cd .claude/worktrees/y && npm ci); git checkout -b claude/x;; esac')).toMatch(/stays on main/);
    expect(check('case $x in a) git checkout -b claude/x;; esac')).toMatch(/stays on main/);
  });

  it('follows cd - back to the folder before', () => {
    expect(check('cd .claude/worktrees/y; cd -; git checkout -b claude/x')).toMatch(/stays on main/);
    expect(check('cd /repo; cd -; git checkout -b claude/x', '/repo/.claude/worktrees/y')).toBeNull();
  });

  it('reads $HOME, $PWD and $CLAUDE_PROJECT_DIR in a folder name', () => {
    expect(check('cd "$CLAUDE_PROJECT_DIR" && git checkout -b claude/x', '/repo/.claude/worktrees/y')).toMatch(/stays on main/);
    expect(check('cd $HOME/../../repo && git switch -c claude/x', '/elsewhere')).toMatch(/stays on main/);
    expect(check('git -C "$PWD" checkout -b claude/x')).toMatch(/stays on main/);
    expect(check('cd "$CLAUDE_PROJECT_DIR/.claude/worktrees/y" && git checkout -b claude/x')).toBeNull();
    expect(check('git -C "$PWD" checkout -b claude/x', '/repo/.claude/worktrees/y')).toBeNull();
  });

  it('never stops a command in a worktree, however it is wrapped', () => {
    for (const command of [
      'if true; then git checkout -b claude/x; fi',
      '{ git switch -c claude/x; }',
      'timeout 5 git checkout -b claude/x',
      'bash -c "git checkout -b claude/x"',
      'eval git switch claude/according-to',
      'echo claude/x | xargs git checkout -b',
      'git checkout claude/according-to --',
      'git rebase origin/main',
      'git merge origin/main',
      'npm run ci',
    ]) {
      expect(check(command, '/repo/.claude/worktrees/y'), command).toBeNull();
    }
  });

  it('says what to do instead', () => {
    const reason = check('git checkout -b claude/x') ?? '';
    expect(reason).toContain('git checkout -b claude/x');
    expect(reason).toMatch(/Publish/);
    expect(reason).toMatch(/worktree/);
  });

  it('never tells a session to commit on main', () => {
    const reason = check('git checkout -b claude/x') ?? '';
    expect(reason).not.toMatch(/commit here/i);
    expect(reason).toContain('-b feat/<name>');
  });
});

describe('telling a branch from a file', () => {
  it('counts a branch that only a remote has, which git checkout would create and switch to', () => {
    const repo = mkdtempSync(join(tmpdir(), 'keep-main-'));
    try {
      const git = (...args: string[]) => {
        const result = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, encoding: 'utf8' });
        if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
      };
      git('init', '-q', '-b', 'main');
      writeFileSync(join(repo, 'notes.txt'), 'one\n');
      git('add', '.');
      git('commit', '-q', '-m', 'Base');
      git('update-ref', 'refs/remotes/origin/feat/remote-only', 'HEAD');

      expect(realIsRef(repo, 'main')).toBe(true);
      expect(realIsRef(repo, 'feat/remote-only')).toBe(true);
      expect(realIsRef(repo, 'notes.txt')).toBe(false);
      expect(realIsRef(repo, 'feat')).toBe(false);
      expect(realIsRef(repo, '*')).toBe(false);
      expect(realIsRef(repo, '.')).toBe(false);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});

describe('reporting a main folder that has left main', () => {
  it('says nothing while the main folder is on main', () => {
    expect(offMain('main', '/repo')).toBeNull();
  });

  it('names the branch and the command that goes back', () => {
    const reason = offMain('feat/x', '/repo') ?? '';
    expect(reason).toContain('feat/x');
    expect(reason).toContain('git -C "/repo" switch main');
    expect(reason).toMatch(/worktree/);
  });

  it('reports a detached HEAD', () => {
    expect(offMain(null, '/repo')).toMatch(/detached/);
  });
});

describe('the hook as Claude Code runs it', () => {
  const HOOK = fileURLToPath(new URL('../.claude/hooks/keep-main.mjs', import.meta.url));

  /** A scratch repository with its own copy of the hook and one worktree, and a way to run the hook in it. */
  function scratch() {
    const repo = mkdtempSync(join(tmpdir(), 'keep-main-'));
    const git = (...args: string[]) => {
      const result = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, encoding: 'utf8' });
      if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
    };
    git('init', '-q', '-b', 'main');
    mkdirSync(join(repo, '.claude/hooks'), { recursive: true });
    copyFileSync(HOOK, join(repo, '.claude/hooks/keep-main.mjs'));
    git('add', '.');
    git('commit', '-q', '-m', 'Base');
    const worktree = join(repo, '.claude/worktrees/y');
    git('worktree', 'add', '-q', worktree, '-b', 'feat/y');
    const hook = (event: string, command: string, cwd: string) => {
      const result = spawnSync('node', [join(repo, '.claude/hooks/keep-main.mjs')], {
        input: JSON.stringify({ hook_event_name: event, tool_name: 'Bash', tool_input: { command }, cwd }),
        encoding: 'utf8',
      });
      expect(result.status).toBe(0);
      return result.stdout;
    };
    return { repo, worktree, git, hook };
  }

  it('stops a branch switch in the main folder and no command in a worktree', () => {
    const { repo, worktree, hook } = scratch();
    try {
      expect(hook('PreToolUse', 'git checkout -b feat/x', repo)).toContain('"permissionDecision":"deny"');
      for (const command of ['git checkout -b feat/x', 'git switch -c feat/x', 'git switch main', 'git rebase main', 'git commit -m "Add a thing"', 'npm run ci', 'gh pr checkout 1']) {
        expect(hook('PreToolUse', command, worktree), command).toBe('');
      }
      expect(hook('PreToolUse', `cd "${repo}" && git status`, worktree)).toBe('');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('reports after a command only when the main folder is off main', () => {
    const { repo, worktree, git, hook } = scratch();
    try {
      expect(hook('PostToolUse', 'git status', repo)).toBe('');
      expect(hook('PostToolUse', 'git commit -m "Add a thing"', worktree)).toBe('');
      git('branch', '-m', 'main', 'old');
      const out = hook('PostToolUse', 'git branch -m main old', repo);
      expect(JSON.parse(out).decision).toBe('block');
      expect(JSON.parse(out).reason).toContain('switch main');
      expect(hook('PostToolUse', 'git status', worktree)).toContain('switch main');
      // A command that names neither git nor gh cannot have moved the folder, so it is not checked.
      expect(hook('PostToolUse', 'npm run ci', worktree)).toBe('');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});
