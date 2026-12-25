#!/usr/bin/env node
/**
 * Fact-checks prompts before players see them: Claude researches each one on
 * the web and says whether the answer is right, the units make sense and the
 * slider is a fair size. Reports go to archive/checks.jsonl, tied to a hash of
 * the prompt, so any edit makes the prompt need checking again.
 *
 *   node scripts/verify.mjs r15 e74          check these prompts
 *   node scripts/verify.mjs --week           every prompt today and in the next 7 days (drafts included) without a current pass
 *   node scripts/verify.mjs --unchecked      every unplayed prompt without a current pass
 *   ... --force                              check again even when a current pass exists
 *   ... --parallel 4                         how many checks run at once (default 3)
 *
 * Exits 1 when any prompt fails or could not be checked. Deploys to the live
 * site refuse days whose prompts lack a current pass (see scripts/ship.mjs).
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDays, readJsonl, SCHEDULE_FILE, writeJsonl } from './archive.mjs';
import { MODELS, recordUsage, usageOf } from './usage.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const CHECKS_FILE = join(ROOT, 'archive/checks.jsonl');
const TIMEOUT_MS = 6 * 60_000;

/** A fingerprint of everything a check looked at; any edit changes it. */
export function promptHash(prompt) {
  const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
  return createHash('sha256').update(JSON.stringify(sorted(prompt))).digest('hex').slice(0, 16);
}

export const readChecks = (file = CHECKS_FILE) => readJsonl(file);

/** Refs whose prompt, as it is now, lacks a passing check, with why. */
export function unverified(refs, promptOf, latest = latestChecks()) {
  return refs.map((ref) => ({ ref, state: checkState(ref, promptOf(ref), latest) })).filter((r) => r.state !== 'pass');
}

/** The newest check per ref. */
export function latestChecks(checks = readChecks()) {
  const latest = new Map();
  for (const c of checks) if (!latest.has(c.ref) || latest.get(c.ref).at <= c.at) latest.set(c.ref, c);
  return latest;
}

/** 'pass' | 'fail' | 'stale' (checked, then edited) | 'none', for a prompt as it is now. */
export function checkState(ref, prompt, latest = latestChecks()) {
  const c = latest.get(ref);
  if (!c) return 'none';
  if (c.hash !== promptHash(prompt)) return 'stale';
  return c.verdict === 'pass' ? 'pass' : 'fail';
}

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['verdict', 'answer', 'units', 'slider', 'summary', 'sources'],
  properties: {
    verdict: { type: 'string', enum: ['pass', 'fail'] },
    answer: {
      type: 'object', additionalProperties: false, required: ['ok', 'note'],
      properties: { ok: { type: 'boolean' }, note: { type: 'string' }, correct: { type: 'string' } },
    },
    units: { type: 'object', additionalProperties: false, required: ['ok', 'note'], properties: { ok: { type: 'boolean' }, note: { type: 'string' } } },
    slider: {
      type: 'object', additionalProperties: false, required: ['ok', 'note'],
      properties: { ok: { type: 'boolean' }, note: { type: 'string' }, suggestion: { type: 'string' } },
    },
    summary: { type: 'string' },
    sources: { type: 'array', items: { type: 'string' } },
  },
};

/** What the fact-checker is asked about one prompt. */
export function checkBrief(kind, prompt, mechanical) {
  const shown = kind === 'rank'
    ? `Players see only the question, then type any of the top five within 60 seconds.`
    : `Players see the question and "In ${prompt.unit}", then guess one number on a log-scale slider from ${prompt.min} to ${prompt.max}. A guess may have ${prompt.decimals} decimal places.`;
  return `You are the fact-checker for PROBE, a daily trivia game at probedaily.com. A prompt is about to go live. Research it on the web with reliable, current sources and report whether it is safe to publish.

The prompt (JSON, as stored):
${JSON.stringify(prompt, null, 2)}

Kind: ${kind === 'rank' ? 'rank (the player names any of the top five; "items" are the five in rank order, "value" is shown after the round)' : 'estimate (one number)'}.
${shown}
"qualifier" is the exact measure, seen only by reviewers. "source" and "asOf" are what the writer cited.

Every question must open "According to <source>, ", naming one original authority with the shortest recognizable name, and players treat that source as the last word. So, as part of the answer check: Does the question open that way? Does that named source itself (check it directly where you can) give this answer? Does the question say everything the answer depends on: where (worldwide or which country), when (which year), how money is counted (that year's dollars, or adjusted for inflation to a named year), and the exact measure (nominal GDP or PPP, by population or by area, worldwide or US gross)? Also check readability and fairness: fail the answer if the question is overly wordy or cluttered with filler words (suggest tighter wording in "correct" or "note"), or if it relies on obscure/unguessable names, niche model numbers, micro-subcategories, or specialist jargon (for ranks, a typical player should plausibly know at least 2-3 of the 5; for estimates, the subject should be recognizable). Fail the answer if the opening is missing, if the named source does not back the answer, or if any required qualifier is left open where it matters.

Check three things:
1. answer: ${kind === 'rank'
    ? 'Are all five items right, in the right order, by the measure in the qualifier, as of the stated year or now? Are the shown values right? Does the question alone tell a player what is ranked and what is #1? Give the correct five in "correct" if they differ.'
    : 'Is the answer right for exactly what the question asks, given the unit? Would a player reading only the question and the unit understand exactly what number is wanted? Give the correct figure in "correct" if it differs.'}
2. units: ${kind === 'rank'
    ? 'Does the unit for the shown values make sense with those values? Pass if there is no unit and none is needed.'
    : 'Is the unit natural for this question, so a typical person can guess in it, and does the answer read as a short typed number in it?'}
3. slider: ${kind === 'rank'
    ? 'Rank prompts have no slider: set ok true and say so.'
    : `Are both ends guesses a real person might make, and neither past a hard limit the thing has (pH stops at 14, there are 195 countries)? Is the range not absurdly wide or narrow? The game's own arithmetic checks ${mechanical.length ? `report: ${mechanical.join('; ')}` : 'pass'}. If you would change the ends, put the new min and max in "suggestion".`}

Rules: pass the answer when the source the question names gives it, within normal rounding. If you cannot open that source itself, pass only when reputable reports attribute this figure to it, and say so in the note. A figure from a different source, however reputable, does not pass. Fail it for a wrong figure, a wrong or contested order, an outdated fact, or a question players could read two ways. Set verdict to "fail" if any of the three is not ok. Keep each note to one or two plain sentences. List the URLs you relied on in "sources". "summary" is one sentence for the editor.`;
}

/**
 * How a researcher Claude runs: web tools only, nothing that can read or change
 * this repo, from an empty folder so the project's own settings, skills and
 * earlier verdicts are out of reach.
 */
export const RESEARCH_FLAGS = [
  '--allowedTools', 'WebSearch', 'WebFetch',
  '--disallowedTools', 'Bash', 'Edit', 'Write', 'NotebookEdit', 'Read', 'Glob', 'Grep', 'Skill', 'Task', 'Agent',
  '--strict-mcp-config',
  '--no-session-persistence',
];
export const researchDir = () => mkdtempSync(join(tmpdir(), 'probe-research-'));

/** Run one check through Claude Code and return its structured report. */
export function runCheck({ ref, kind, prompt, mechanical = [], model = MODELS.check, onUsage = (usage) => recordUsage({ at: new Date().toISOString(), ref, q: prompt?.question, step: 'check', ...usage }) }) {
  return new Promise((resolve, reject) => {
    const args = [
      '-p', checkBrief(kind, prompt, mechanical),
      '--model', model,
      '--output-format', 'json',
      '--json-schema', JSON.stringify(SCHEMA),
      ...RESEARCH_FLAGS,
    ];
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { cwd: researchDir(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`${ref}: no answer within ${TIMEOUT_MS / 60_000} minutes`)); }, TIMEOUT_MS);
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`could not run claude: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let reply;
      try {
        reply = JSON.parse(out);
        if (reply.total_cost_usd || reply.usage?.output_tokens) onUsage(usageOf(reply));
      } catch { /* no reply to read */ }
      if (reply?.is_error) return reject(new Error(`${ref}: ${String(reply.result).trim().slice(0, 300)}`));
      try {
        const report = reply.structured_output ?? JSON.parse(String(reply.result).replace(/^[^{]*/, '').replace(/[^}]*$/, ''));
        if (!['pass', 'fail'].includes(report.verdict)) throw new Error('no verdict');
        if (mechanical.length) report.verdict = 'fail';
        resolve(report);
      } catch {
        reject(new Error(`${ref}: claude exited ${code} without a report. ${(err || out).trim().slice(-400)}`));
      }
    });
  });
}

export function saveCheck(entry, file = CHECKS_FILE) {
  writeJsonl(file, [...readChecks(file), entry]);
}

async function pool(items, size, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(size, queue.length) }, async () => {
    while (queue.length) await work(queue.shift());
  }));
}

async function main() {
  const argv = process.argv.slice(2);
  const force = argv.includes('--force');
  const parallel = Number(argv[argv.indexOf('--parallel') + 1]) || 3;
  const { readFileSync } = await import('node:fs');
  const { openGame } = await import('./game.mjs');
  const game = await openGame();
  let failed = 0;
  try {
    const m = await game.load();
    const byRef = new Map([
      ...m.surveys.SURVEYS.map((s) => [`r${s.id}`, { kind: 'rank', prompt: s }]),
      ...m.estimates.ESTIMATES.map((e) => [`e${e.id}`, { kind: 'estimate', prompt: e }]),
    ]);
    const today = m.calendar.dateKey(new Date());
    const schedule = JSON.parse(readFileSync(SCHEDULE_FILE, 'utf8'));
    let refs = argv.filter((a) => /^[re]\d+$/.test(a));
    if (argv.includes('--week')) {
      // Drafts too: days being filled in the Studio, so they are checked by the time they go live.
      const draftsFile = join(ROOT, 'archive/drafts.json');
      const { existsSync } = await import('node:fs');
      const drafts = existsSync(draftsFile) ? JSON.parse(readFileSync(draftsFile, 'utf8')) : {};
      const dayOf = (date) => schedule[date] ?? drafts[date] ?? [];
      // Prompts players have already had (today's live lineup among them) went out before checks existed or already passed.
      const had = new Set(readDays().flatMap((d) => [...d.refs, ...(d.earlier ?? []).flatMap((e) => e.refs)]));
      refs.push(...[...dayOf(today), ...Array.from({ length: 7 }, (_, i) => dayOf(m.calendar.addDays(today, i + 1))).flat()].filter((r) => !had.has(r)));
    }
    if (argv.includes('--unchecked')) {
      const used = new Set([...Object.values(schedule).flat(), ...readDays().flatMap((d) => d.refs)]);
      const retired = m.daily.RETIRED;
      refs.push(...[...byRef.keys()].filter((r) => !used.has(r) && retired[r] === undefined));
    }
    refs = [...new Set(refs)];
    const unknown = refs.filter((r) => !byRef.has(r));
    if (unknown.length) throw new Error(`no such prompt: ${unknown.join(', ')}`);
    const latest = latestChecks();
    const todo = refs.filter((r) => force || checkState(r, byRef.get(r).prompt, latest) !== 'pass');
    if (!refs.length) {
      console.log('Nothing to check. Name prompts, or use --week or --unchecked.');
      return;
    }
    console.log(`Checking ${todo.length} of ${refs.length} prompt${refs.length === 1 ? '' : 's'}${todo.length < refs.length ? ` (${refs.length - todo.length} already have a current pass)` : ''}.`);
    let done = 0;
    await pool(todo, parallel, async (ref) => {
      const { kind, prompt } = byRef.get(ref);
      const mechanical = kind === 'estimate' ? m.round.scaleProblems(prompt) : [];
      try {
        const report = await runCheck({ ref, kind, prompt, mechanical });
        saveCheck({ ref, hash: promptHash(prompt), at: new Date().toISOString(), question: prompt.question, ...report });
        if (report.verdict !== 'pass') failed += 1;
        done += 1;
        console.log(`[${done}/${todo.length}] ${ref} ${report.verdict.toUpperCase()}: ${report.summary}`);
      } catch (error) {
        failed += 1;
        done += 1;
        console.log(`[${done}/${todo.length}] ${ref} NOT CHECKED: ${error.message}`);
      }
    });
    console.log(failed ? `\n${failed} prompt${failed === 1 ? '' : 's'} need attention.` : '\nAll checked prompts pass.');
  } finally {
    await game.close();
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
