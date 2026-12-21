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
 * decision. Anything it cannot read, it lets through: it is not a full shell
 * parser. It follows `cd`, subshells, `case`, a few wrappers (`timeout`, `xargs`,
 * `sh -c`, `eval`) and three variables, and it does not know every git
 * command that moves HEAD.
 *
 * The same script is the backstop for what the parser lets through. As a
 * PostToolUse hook it runs after each Bash command that names git or gh,
 * reads the branch of the main folder, and tells the session when that is no
 * longer main. .githooks/post-checkout also warns, and scripts/ship.mjs
 * refuses to publish from any branch but main.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * Split a shell command into simple commands, each a list of words, with the
 * strings '(' and ')' between them where a subshell opens and closes. Quotes
 * and backslashes are honored, redirect targets dropped and heredoc bodies
 * skipped, so text inside a message or a file being written is never read as
 * a command.
 */
function parse(source) {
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
    } else if (';&|()`'.includes(c)) {
      endCommand();
      if (c === '(' || c === ')') out.push(c);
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

/** The simple commands in a shell command, each a list of words. */
export function commands(source) {
  return parse(source).filter(Array.isArray);
}

/** Git's own options that take the next word as their value. */
const GIT_OPTIONS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env']);
/** Words that run the command after them: `env X=1 git ...`, `command git ...`. */
const PREFIXES = new Set(['env', 'command', 'exec', 'sudo', 'nice', 'time', 'nohup']);
/** Shell keywords a command can follow: `then git ...`, `do git ...`, `{ git ...; }`, `! git ...`. */
const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', '{', '!']);
/** Options of `timeout` and `xargs` that take the next word as their value. */
const TIMEOUT_OPTIONS_WITH_VALUE = new Set(['-k', '-s', '--kill-after', '--signal']);
const XARGS_OPTIONS_WITH_VALUE = new Set(['-a', '-d', '-E', '-I', '-J', '-L', '-n', '-P', '-R', '-S', '-s']);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash']);

const base = (word) => word.split('/').at(-1);

/** Where the command itself starts, after assignments, keywords and wrappers such as `timeout 5`. */
function commandStart(words) {
  let i = 0;
  while (i < words.length) {
    const word = words[i];
    if (PREFIXES.has(word) || KEYWORDS.has(word) || /^[A-Za-z_]\w*=/.test(word)) {
      i++;
    } else if (base(word) === 'timeout') {
      for (i++; i < words.length && words[i].startsWith('-'); i++) if (TIMEOUT_OPTIONS_WITH_VALUE.has(words[i])) i++;
      i++; // the duration
    } else if (base(word) === 'xargs') {
      for (i++; i < words.length && words[i].startsWith('-'); i++) if (XARGS_OPTIONS_WITH_VALUE.has(words[i])) i++;
    } else {
      break;
    }
  }
  return i;
}

const isPositional = (arg) => !arg.startsWith('-') || arg === '-';

/** Would `git checkout <args>` leave the current branch? File restores do not. */
function checkoutMoves(args, ref) {
  const dash = args.indexOf('--');
  const before = dash === -1 ? args : args.slice(0, dash);
  if (before.some((a) => /^-[^-]*[bB]/.test(a) || /^--(orphan|detach)(=|$)/.test(a))) return true;
  // Paths after `--` make it a file restore. A bare `--` at the end does not: `git checkout <branch> --` switches.
  if (dash !== -1 && dash < args.length - 1) return false;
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
  'Do branch work in a worktree instead (EnterWorktree, or `git worktree add .claude/worktrees/<name> -b feat/<name> origin/main`).';

/**
 * Why `command`, run from `cwd`, must not run, or null when it may. It follows
 * `cd` and `git -C` to the folder each git command runs in, and stops only
 * commands that would leave main there: `git checkout` to another branch or
 * commit, `git switch`, and `gh pr checkout`. `env` supplies the three
 * variables it reads in a folder name: HOME, PWD and CLAUDE_PROJECT_DIR.
 */
export function blockedSwitch(command, cwd, isMain, isRef, env = process.env) {
  const home = env.HOME ?? homedir();
  let dir = cwd;
  let previous;
  // A `cd` inside `( ... )` ends with the subshell.
  const scopes = [];
  // The number of open subshells at each open `case`. A `)` at that depth ends a pattern, not a subshell.
  const cases = [];
  const expand = (text) =>
    text
      .replace(/^~(?=\/|$)/, home)
      .replace(/\$(\w+)|\$\{(\w+)\}/g, (all, a, b) => ({ HOME: home, PWD: dir, CLAUDE_PROJECT_DIR: env.CLAUDE_PROJECT_DIR })[a ?? b] ?? all);
  for (const words of parse(command)) {
    if (words === '(') {
      scopes.push([dir, previous]);
      continue;
    }
    if (words === ')') {
      if (cases.length && scopes.length === cases.at(-1)) continue;
      if (scopes.length) [dir, previous] = scopes.pop();
      continue;
    }
    const i = commandStart(words);
    if (words[i] === 'case') cases.push(scopes.length);
    else if (words[i] === 'esac') cases.pop();
    const tool = base(words[i] ?? '');
    const rest = words.slice(i + 1);
    if (tool === 'cd') {
      const to = rest[0];
      if (to === '-') {
        if (previous !== undefined) [dir, previous] = [previous, dir];
      } else {
        previous = dir;
        dir = to === undefined ? home : resolve(dir, expand(to));
      }
      continue;
    }
    // A command line handed to a shell runs here too.
    let inner = null;
    if (tool === 'eval') {
      inner = rest.join(' ');
    } else if (SHELLS.has(tool)) {
      const c = rest.findIndex((a) => /^-[A-Za-z]*c$/.test(a));
      if (c !== -1) inner = rest[c + 1] ?? null;
    }
    if (inner !== null) {
      const reason = blockedSwitch(inner, dir, isMain, isRef, { ...env, HOME: home });
      if (reason) return reason;
      continue;
    }
    let at = dir;
    let moves = false;
    if (tool === 'gh') {
      moves = rest[0] === 'pr' && rest[1] === 'checkout';
    } else if (tool === 'git') {
      let j = 0;
      while (j < rest.length && rest[j].startsWith('-')) {
        if (rest[j] === '-C') at = resolve(at, expand(rest[j + 1] ?? '.'));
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
/** The main PROBE folder, the primary checkout that holds this hook or whose worktree does; null outside a repository. */
function mainCheckout() {
  if (mainFolder === undefined) {
    const common = git(HERE, 'rev-parse', '--path-format=absolute', '--git-common-dir');
    mainFolder = common ? real(dirname(common)) : null;
  }
  return mainFolder;
}

/** Is `dir` inside the main PROBE folder itself, not one of its worktrees? */
export function isMainCheckout(dir) {
  const top = git(dir, 'rev-parse', '--show-toplevel');
  return top !== null && mainCheckout() !== null && real(top) === mainCheckout();
}

/**
 * What to tell the session when the main folder at `folder` is on `branch`
 * (null for a detached HEAD), or null when it is on main.
 */
export function offMain(branch, folder) {
  if (branch === 'main') return null;
  const where = branch === null ? 'on a detached HEAD' : `on \`${branch}\``;
  return (
    `The main PROBE folder is ${where}, not on main. PROBE Studio publishes from that folder, and Publish only ships from main. ` +
    `If a rebase is in progress there, finish or abort it first. Then run \`git -C "${folder}" switch main\`, and do branch work in a worktree.`
  );
}

/**
 * Would `git checkout <name>` in the repository at `dir` read `name` as a
 * commit or branch, not a file? That is a name git resolves now, or a branch
 * only a remote has, which checkout creates locally and switches to.
 */
export function isRef(dir, name) {
  if (git(dir, 'rev-parse', '--verify', '--quiet', `${name}^{commit}`) !== null) return true;
  const remote = git(dir, 'for-each-ref', '--format=%(refname)', `refs/remotes/*/${name}`);
  return (remote ?? '').split('\n').some((ref) => ref === `refs/remotes/${ref.split('/')[2]}/${name}`);
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    process.exit(0);
  }
  const command = String(input?.tool_input?.command ?? '');
  if (input?.hook_event_name === 'PostToolUse') {
    // The command has run. Only one that names git or gh can have moved the main folder.
    const folder = /\b(git|gh)\b/.test(command) ? mainCheckout() : null;
    const head = folder === null ? null : spawnSync('git', ['-C', folder, 'symbolic-ref', '--short', '-q', 'HEAD'], { encoding: 'utf8' });
    // Status 1 with no output is a detached HEAD; any other failure means git could not answer.
    const known = head !== null && (head.status === 0 || (head.status === 1 && !head.stderr.trim()));
    const reason = known ? offMain(head.status === 0 ? head.stdout.trim() : null, folder) : null;
    if (reason) process.stdout.write(JSON.stringify({ decision: 'block', reason }));
  } else {
    const reason = blockedSwitch(command, input?.cwd ?? process.cwd(), isMainCheckout, isRef);
    if (reason) {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }));
    }
  }
}
