#!/usr/bin/env node
/**
 * Writes kept ideas up as real prompts: Claude researches each idea on the
 * web and drafts a sourced prompt, the Studio's own checks catch anything
 * mechanical (one fix-up round), the prompt is saved and its idea marked
 * promoted, and then it is fact-checked like any other prompt. PROBE Studio's
 * Write up button runs this; it also works on its own.
 *
 *   node scripts/writeup.mjs <ideaId>...              write these kept ideas up
 *   ... --parallel 3                                  how many at once (default 3)
 *
 * Each idea prints one line per step, which the Studio reads:
 *   [<ideaId>] WRITING <question>
 *   [<ideaId>] FIXING <problems>
 *   [<ideaId>] CHECKING <ref>
 *   [<ideaId>] READY <ref> PASS|FAIL <summary>
 *   [<ideaId>] FAILED <why>
 * A failed write-up leaves the idea kept, with why added to its note.
 * Exits 1 when any idea failed.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readIdeas, updateIdea } from './ideas.mjs';
import { promptHash, runCheck, saveCheck } from './verify.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BRIEF_FILE = join(ROOT, 'scripts/writeup-brief.md');
const TIMEOUT_MS = 10 * 60_000;
const THEMES = ['geography', 'space', 'science', 'nature', 'body', 'history', 'culture', 'sports', 'everyday', 'records'];
/** Retirements that are not the editor judging a prompt, so writers need not learn from them. */
export const RESET_REASON = 'reset 2026-11-04: starting fresh from the idea pile';

const str = { type: 'string' };
const num = { type: 'number' };
export const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['ok', 'why', 'kind', 'prompt', 'nearMisses', 'sources'],
  properties: {
    ok: { type: 'boolean' },
    why: str,
    kind: { type: 'string', enum: ['rank', 'estimate'] },
    prompt: {
      type: 'object',
      additionalProperties: false,
      required: ['question', 'qualifier', 'theme', 'difficulty', 'source', 'asOf'],
      properties: {
        question: str, qualifier: str, unit: str,
        theme: { type: 'string', enum: THEMES },
        difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
        source: str, asOf: str,
        category: str,
        items: {
          type: 'array',
          items: {
            type: 'object', additionalProperties: false, required: ['name', 'aliases'],
            properties: { name: str, aliases: { type: 'array', items: str }, value: str },
          },
        },
        answer: num, decimals: num, min: num, max: num,
      },
    },
    nearMisses: { type: 'array', items: str },
    sources: { type: 'array', items: str },
  },
};

/** What the writer sees of an idea: the parts that matter, not its bookkeeping. */
export function ideaForBrief(idea) {
  const keep = ['kind', 'q', 'five', 'answer', 'hook', 'theme', 'difficulty', 'source', 'note', 'shaky'];
  const shown = Object.fromEntries(keep.filter((k) => idea[k] !== undefined).map((k) => [k, idea[k]]));
  if (idea.kind === 'raw') shown.kind = 'raw (the editor typed only a line: work out the prompt they mean, rank or estimate)';
  return JSON.stringify(shown, null, 2);
}

export function writeBrief({ idea, categories, existing, retired }) {
  const reasons = Object.values(retired).filter((why) => why && why !== RESET_REASON && why !== 'rewritten');
  return readFileSync(BRIEF_FILE, 'utf8')
    .replace('{{IDEA}}', ideaForBrief(idea))
    .replace('{{CATEGORIES}}', categories.join(', '))
    .replace('{{EXISTING}}', existing.map((q) => `- ${q}`).join('\n') || '(none)')
    .replace('{{RETIRED}}', [...new Set(reasons)].map((r) => `- ${r}`).join('\n') || '(none)');
}

/** One structured answer from Claude Code, with web research only. */
export function askClaude(prompt, schema = SCHEMA, label = 'write-up') {
  return new Promise((resolve, reject) => {
    const args = [
      '-p', prompt,
      '--output-format', 'json',
      '--json-schema', JSON.stringify(schema),
      '--allowedTools', 'WebSearch', 'WebFetch',
      '--disallowedTools', 'Bash', 'Edit', 'Write', 'NotebookEdit',
      '--strict-mcp-config',
      '--no-session-persistence',
    ];
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`no answer within ${TIMEOUT_MS / 60_000} minutes`)); }, TIMEOUT_MS);
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`could not run claude: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const reply = JSON.parse(out);
        resolve(reply.structured_output ?? JSON.parse(String(reply.result).replace(/^[^{]*/, '').replace(/[^}]*$/, '')));
      } catch {
        reject(new Error(`${label}: claude exited ${code} without an answer. ${(err || out).trim().slice(-300)}`));
      }
    });
  });
}

const fixBrief = (draft, problems) => `You wrote this PROBE prompt draft, and the game's checks found problems with it. Fix every problem and return the whole draft again in the same shape, changing as little else as you can. Keep the facts true: if a fix needs a different fact, check it on the web. If it cannot be fixed, set ok false and say why.

Draft:
${JSON.stringify(draft, null, 2)}

Problems:
${problems.map((p) => `- ${p}`).join('\n')}`;

/** Run one idea from kept to Ready (or back to kept with a reason). Returns true on success. */
export async function writeUp({ idea, studio, game, lock, log, ask = askClaude, check = runCheck, record = saveCheck, noteIdea = updateIdea }) {
  const tag = `[${idea.id}]`;
  const fail = (why) => {
    log(`${tag} FAILED ${why}`);
    const note = [idea.note, `Write-up failed: ${why}`].filter(Boolean).join('\n');
    try { noteIdea(idea.id, { note }); } catch { /* the idea went away; nothing to note */ }
    return false;
  };
  log(`${tag} WRITING ${idea.q}`);
  let draft;
  try {
    const m = await game.load();
    const existing = [...m.surveys.SURVEYS, ...m.estimates.ESTIMATES].map((p) => p.question);
    const { categories } = await studio.checkIdeaDraft('rank', {});
    draft = await ask(writeBrief({ idea, categories, existing, retired: m.daily.RETIRED }));
  } catch (error) {
    return fail(error.message);
  }
  if (!draft.ok) return fail(draft.why || 'the writer could not make it work');

  let saved;
  for (let attempt = 0; attempt < 2 && !saved; attempt++) {
    // Ids are taken in order, so saves happen one at a time.
    const result = await lock(async () => {
      const { problems } = await studio.checkIdeaDraft(draft.kind, draft.prompt);
      if (problems.length) return { problems };
      return studio.createFromIdea(idea.id, draft.kind, draft.prompt, { nearMisses: draft.nearMisses });
    }).catch((error) => ({ problems: error.problems ?? [error.message] }));
    if (result.ref) { saved = result; break; }
    if (attempt === 1) return fail(result.problems.join(' '));
    log(`${tag} FIXING ${result.problems.join(' ')}`);
    try {
      draft = await ask(fixBrief(draft, result.problems), SCHEMA, 'fix-up');
    } catch (error) {
      return fail(error.message);
    }
    if (!draft.ok) return fail(draft.why || 'the problems could not be fixed');
  }

  const { ref } = saved;
  log(`${tag} CHECKING ${ref}`);
  try {
    const m = await game.load();
    const kind = ref.startsWith('r') ? 'rank' : 'estimate';
    const prompt = (kind === 'rank' ? m.surveys.SURVEYS : m.estimates.ESTIMATES).find((p) => p.id === Number(ref.slice(1)));
    const mechanical = kind === 'estimate' ? m.round.scaleProblems(prompt) : [];
    const report = await check({ ref, kind, prompt, mechanical });
    record({ ref, hash: promptHash(prompt), at: new Date().toISOString(), question: prompt.question, ...report, sources: [...new Set([...(report.sources ?? []), ...(draft.sources ?? [])])] });
    log(`${tag} READY ${ref} ${report.verdict.toUpperCase()} ${report.summary}`);
  } catch (error) {
    // The prompt is written and in Ready; only its check is missing, and Check week can run it again.
    log(`${tag} READY ${ref} UNCHECKED ${error.message}`);
  }
  return true;
}

/** A queue that runs one task at a time. */
export function createLock() {
  let tail = Promise.resolve();
  return (task) => {
    const run = tail.then(task, task);
    tail = run.catch(() => {});
    return run;
  };
}

async function main() {
  const argv = process.argv.slice(2);
  const at = argv.indexOf('--parallel');
  const parallel = at === -1 ? 3 : Number(argv[at + 1]) || 3;
  const ids = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--parallel');
  if (!ids.length) throw new Error('Name the kept ideas to write up.');
  const ideas = readIdeas();
  const chosen = ids.map((id) => ideas.find((i) => i.id === id) ?? { id, missing: true });
  const { openGame } = await import('./game.mjs');
  const { createStudio } = await import('../studio/server/studio.mjs');
  const game = await openGame();
  const studio = createStudio({ game, live: async () => ({ ok: false, error: 'not needed', dates: {} }) });
  const lock = createLock();
  const log = (line) => console.log(line);
  let failed = 0;
  try {
    console.log(`Writing up ${chosen.length} idea${chosen.length === 1 ? '' : 's'}, ${Math.min(parallel, chosen.length)} at a time.`);
    const queue = [...chosen];
    await Promise.all(Array.from({ length: Math.min(parallel, queue.length) }, async () => {
      while (queue.length) {
        const idea = queue.shift();
        if (idea.missing) { log(`[${idea.id}] FAILED no such idea`); failed += 1; continue; }
        if (idea.status !== 'keep') { log(`[${idea.id}] FAILED it is ${idea.status}, not kept`); failed += 1; continue; }
        if (!(await writeUp({ idea, studio, game, lock, log }))) failed += 1;
      }
    }));
    console.log(failed ? `\n${failed} idea${failed === 1 ? '' : 's'} could not be written up; why is in each note.` : '\nEvery idea is written up and in Ready.');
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
