#!/usr/bin/env node
/**
 * A PreToolUse hook on Bash that keeps the main PROBE folder on main.
 *
 * PROBE Studio runs from the main folder, writes the puzzle data there and
 * publishes from it, and Publish (scripts/ship.mjs) only ships from main. On
 * 2026-11-25 a session ran `git checkout -b` there, and the next Publish
 * stopped with "The live site ships only from main." Branch work belongs in a
 * worktree (.claude/worktrees/), where any branch is fine; this hook only
 * looks at git commands that would run in the main folder itself.
 *
 * It reads the hook input on stdin and, to stop a command, prints a deny
 * decision. Anything it cannot read, it lets through.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * Split a shell command into simple commands, each a list of words. Quotes
 * and backslashes are honored, redirect targets dropped and heredoc bodies
 * skipped, so text inside a message or a file being written is never read as
 * a command.
 */
export function commands(source) {
  const out = [];
  let words = [];
  let word = null;
  let dropNext = false;
  let heredocs = [];
  const endWord = () => {
    if (word === null) return;
    if (dropNext) dropNext = false;
    else words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length) out.push(words);
    words = [];
  };
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "'") {
      const close = source.indexOf("'", i + 1);
      const end = close === -1 ? source.length : close;
      word = (word ?? '') + source.slice(i + 1, end);
      i = end;
    } else if (c === '"') {
      let j = i + 1;
      let text = '';
      while (j < source.length && source[j] !== '"') {
        if (source[j] === '\\' && j + 1 < source.length) j++;
        text += source[j++];
      }
      word = (word ?? '') + text;
      i = j;
    } else if (c === '\\') {
      if (source[i + 1] !== '\n') word = (word ?? '') + (source[i + 1] ?? '');
      i++;
    } else if (c === '<' && source[i + 1] === '<' && source[i + 2] !== '<') {
      endWord();
      let j = i + 2;
      const strip = source[j] === '-';
      if (strip) j++;
      while (source[j] === ' ' || source[j] === '\t') j++;
      let tag = '';
      for (; j < source.length && !/[\s;&|()<>]/.test(source[j]); j++) if (!`"'\\`.includes(source[j])) tag += source[j];
      if (tag) heredocs.push({ tag, strip });
      i = j - 1;
    } else if (c === '<' || c === '>') {
      if (word !== null && /^\d+$/.test(word)) word = null;
      else endWord();
      let j = i + 1;
      while (source[j] === '<' || source[j] === '>') j++;
      if (source[j] === '&') {
        for (j++; /[\d-]/.test(source[j] ?? ''); j++);
      } else {
        dropNext = true;
      }
      i = j - 1;
    } else if (c === '\n') {
      endCommand();
      for (const { tag, strip } of heredocs) {
        while (i < source.length) {
          const next = source.indexOf('\n', i + 1);
          const line = source.slice(i + 1, next === -1 ? source.length : next);
          i = next === -1 ? source.length : next;
          if ((strip ? line.replace(/^\t+/, '') : line) === tag) break;
        }
      }
      heredocs = [];
    } else if (';&|()'.includes(c)) {
      endCommand();
    } else if (c === ' ' || c === '\t') {
      endWord();
    } else if (c === '#' && word === null) {
      const eol = source.indexOf('\n', i);
      i = (eol === -1 ? source.length : eol) - 1;
    } else {
      word = (word ?? '') + c;
    }
  }
  endCommand();
  return out;
}

/** Git's own options that take the next word as their value. */
const GIT_OPTIONS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env']);
/** Words that run the command after them: `env X=1 git ...`, `command git ...`. */
const PREFIXES = new Set(['env', 'command', 'exec', 'sudo', 'nice', 'time']);

const isPositional = (arg) => !arg.startsWith('-') || arg === '-';

/** Would `git checkout <args>` leave the current branch? File restores do not. */
function checkoutMoves(args, ref) {
  const dash = args.indexOf('--');
  const before = dash === -1 ? args : args.slice(0, dash);
  if (before.some((a) => /^-[^-]*[bB]/.test(a) || /^--(orphan|detach)(=|$)/.test(a))) return true;
  if (dash !== -1) return false;
  const positional = before.filter(isPositional);
  // None, or a tree-ish followed by paths: that restores files.
  if (positional.length !== 1) return false;
  const [target] = positional;
  if (target === '-') return true;
  if (target === 'main' || target === 'HEAD') return false;
  return ref(target);
}

/** Would `git switch <args>` leave main? */
function switchMoves(args) {
  if (args.some((a) => /^-[^-]*[cCd]/.test(a) || /^--(create|force-create|orphan|detach)(=|$)/.test(a))) return true;
  const target = args.find(isPositional);
  return target !== undefined && target !== 'main';
}

const message = (command) =>
  `\`${command}\` would take the main PROBE folder off main, and this folder stays on main: PROBE Studio writes the puzzle data here and Publish only ships from main. ` +
  'Commit here on main, or do branch work in a worktree (EnterWorktree, or `git worktree add .claude/worktrees/<name> -b claude/<name>`).';

/**
 * Why `command`, run from `cwd`, must not run, or null when it may. It follows
 * `cd` and `git -C` to the folder each git command runs in, and stops only
 * commands that would leave main there: `git checkout` to another branch or
 * commit, `git switch`, and `gh pr checkout`.
 */
export function blockedSwitch(command, cwd, isMain, isRef) {
  let dir = cwd;
  for (const words of commands(command)) {
    let i = 0;
    while (i < words.length && (PREFIXES.has(words[i]) || /^[A-Za-z_]\w*=/.test(words[i]))) i++;
    const tool = (words[i] ?? '').split('/').at(-1);
    const rest = words.slice(i + 1);
    if (tool === 'cd') {
      const to = rest[0];
      if (to === undefined || to === '~') dir = homedir();
      else if (to !== '-') dir = resolve(dir, to.replace(/^~(?=\/)/, homedir()));
      continue;
    }
    let at = dir;
    let moves = false;
    if (tool === 'gh') {
      moves = rest[0] === 'pr' && rest[1] === 'checkout';
    } else if (tool === 'git') {
      let j = 0;
      while (j < rest.length && rest[j].startsWith('-')) {
        if (rest[j] === '-C') at = resolve(at, rest[j + 1] ?? '.');
        j += GIT_OPTIONS_WITH_VALUE.has(rest[j]) ? 2 : 1;
      }
      const args = rest.slice(j + 1);
      if (rest[j] === 'checkout') moves = checkoutMoves(args, (name) => isRef(at, name));
      else if (rest[j] === 'switch') moves = switchMoves(args);
    }
    if (moves && isMain(at)) return message(words.slice(i).join(' '));
  }
  return null;
}

function git(dir, ...args) {
  const result = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : null;
}

function real(path) {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

let mainFolder;
/** Is `dir` inside the main PROBE folder itself, not one of its worktrees? */
export function isMainCheckout(dir) {
  if (mainFolder === undefined) {
    const common = git(HERE, 'rev-parse', '--path-format=absolute', '--git-common-dir');
    mainFolder = common ? real(dirname(common)) : null;
  }
  const top = git(dir, 'rev-parse', '--show-toplevel');
  return top !== null && mainFolder !== null && real(top) === mainFolder;
}

/** Does `name` name a commit in the repository at `dir`? */
export function isRef(dir, name) {
  return git(dir, 'rev-parse', '--verify', '--quiet', `${name}^{commit}`) !== null;
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    process.exit(0);
  }
  const reason = blockedSwitch(String(input?.tool_input?.command ?? ''), input?.cwd ?? process.cwd(), isMainCheckout, isRef);
  if (reason) {
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }));
  }
}
