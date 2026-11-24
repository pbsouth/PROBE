#!/usr/bin/env node
/**
 * Writes kept ideas up as real prompts: Claude researches each idea on the
 * web and drafts a sourced prompt, the Studio's own checks catch anything
 * mechanical (one fix-up round), the prompt is saved and its idea marked
 * promoted, and then it is fact-checked like any other prompt. PROBE Studio
 * runs writeUp for every idea the editor says yes to (studio/server/writer.mjs);
 * this file also works on its own, while the Studio is closed.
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
 * A failed write-up leaves the idea kept, with why in its `failed` field.
 * Exits 1 when any idea failed.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDays } from './archive.mjs';
import { readIdeas, updateIdea } from './ideas.mjs';
import { isSignInError, MODELS, recordUsage, usageOf } from './usage.mjs';
import { promptHash, RESEARCH_FLAGS, researchDir, runCheck, saveCheck } from './verify.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BRIEF_FILE = join(ROOT, 'scripts/writeup-brief.md');
const TIMEOUT_MS = 10 * 60_000;
const THEMES = ['geography', 'space', 'science', 'nature', 'body', 'history', 'culture', 'sports', 'everyday', 'records'];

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
            properties: {
              name: str, aliases: { type: 'array', items: str }, value: str,
              // Close spellings that are both right answers (NES and SNES), and words a player might add that mean nothing.
              alike: { type: 'array', items: str }, noise: { type: 'array', items: str },
            },
          },
        },
        answer: num, decimals: num, min: num, max: num,
      },
    },
    nearMisses: { type: 'array', items: str },
    sources: { type: 'array', items: str },
  },
};

/**
 * What the writer sees of an idea: the question and its shape only. The pile's
 * draft answers are unchecked sketches, so the writer finds the answer itself.
 */
export function ideaForBrief(idea) {
  const keep = ['kind', 'q', 'theme', 'difficulty'];
  const shown = Object.fromEntries(keep.filter((k) => idea[k] !== undefined).map((k) => [k, idea[k]]));
  if (idea.kind === 'raw') shown.kind = 'raw (the editor typed only a line: work out the prompt they mean, rank or estimate)';
  return JSON.stringify(shown, null, 2);
}

export function writeBrief({ idea, categories, existing, retired }) {
  const reasons = Object.values(retired).filter((why) => why && why !== 'rewritten');
  // Replacements as functions, so a $ in a question is never read as a pattern.
  return readFileSync(BRIEF_FILE, 'utf8')
    .replace('{{IDEA}}', () => ideaForBrief(idea))
    .replace('{{CATEGORIES}}', () => categories.join(', '))
    .replace('{{EXISTING}}', () => existing.map((q) => `- ${q}`).join('\n') || '(none)')
    .replace('{{RETIRED}}', () => [...new Set(reasons)].map((r) => `- ${r}`).join('\n') || '(none)');
}

/** One structured answer from Claude Code, with web research only. */
export function askClaude(prompt, schema = SCHEMA, label = 'write-up', { model = MODELS.write, onUsage = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    const args = [
      '-p', prompt,
      '--model', model,
      '--output-format', 'json',
      '--json-schema', JSON.stringify(schema),
      ...RESEARCH_FLAGS,
    ];
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { cwd: researchDir(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`no answer within ${TIMEOUT_MS / 60_000} minutes`)); }, TIMEOUT_MS);
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`could not run claude: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let reply;
      try {
        reply = JSON.parse(out);
        // A run that used nothing (signed out, say) is not worth a line.
        if (reply.total_cost_usd || reply.usage?.output_tokens) onUsage(usageOf(reply));
      } catch { /* no reply to read */ }
      // Claude's own error (signed out, over a limit) reads better than a parse failure.
      if (reply?.is_error) return reject(new Error(`${label}: ${String(reply.result).trim().slice(0, 300)}`));
      try {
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
export async function writeUp({ idea, studio, game, lock, log, ask = askClaude, check = runCheck, record = saveCheck, recordFailure = updateIdea, recordRun = recordUsage, onUsage = () => {} }) {
  const tag = `[${idea.id}]`;
  const fail = (reason) => {
    // One line, so the Studio reads all of it.
    const why = String(reason).replace(/\s+/g, ' ').trim();
    log(`${tag} FAILED ${why}`);
    // Signed out is not the idea's fault: it stays a yes and is tried again.
    if (isSignInError(why)) return false;
    try { recordFailure(idea.id, { failed: why }); } catch { /* the idea went away; nothing to record */ }
    return false;
  };
  // Every Claude run is logged with what it used, and reported to whoever is watching.
  const used = (step, ref) => (usage) => {
    const row = { at: new Date().toISOString(), idea: idea.id, q: idea.q, ...(ref && { ref }), step, ...usage };
    try { recordRun(row); } catch { /* the log is a nicety */ }
    onUsage(row);
  };
  log(`${tag} WRITING ${idea.q}`);
  let draft;
  try {
    const m = await game.load();
    // Questions in the catalog, and every one players have had (the archive outlives the catalog).
    const played = readDays().flatMap((d) => [...d.prompts, ...(d.earlier ?? []).flatMap((e) => e.prompts)]);
    const existing = [...new Set([...m.surveys.SURVEYS, ...m.estimates.ESTIMATES, ...played].map((p) => p.question))];
    const { categories } = await studio.checkIdeaDraft('rank', {});
    draft = await ask(writeBrief({ idea, categories, existing, retired: m.daily.RETIRED }), SCHEMA, 'write-up', { onUsage: used('write') });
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
    }).catch((error) => (error.problems ? { problems: error.problems } : { error }));
    if (result.ref) { saved = result; break; }
    // Only the draft's own problems are worth a fix-up; anything else will not change on a second try.
    if (result.error) return fail(result.error.message);
    if (attempt === 1) return fail(result.problems.join(' '));
    log(`${tag} FIXING ${result.problems.join(' ')}`);
    try {
      draft = await ask(fixBrief(draft, result.problems), SCHEMA, 'fix-up', { onUsage: used('fix') });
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
    const report = await check({ ref, kind, prompt, mechanical, onUsage: used('check', ref) });
    record({ ref, hash: promptHash(prompt), at: new Date().toISOString(), question: prompt.question, ...report, sources: [...new Set([...(report.sources ?? []), ...(draft.sources ?? [])])] });
    log(`${tag} READY ${ref} ${report.verdict.toUpperCase()} ${String(report.summary).replace(/\s+/g, ' ')}`);
    return report.verdict === 'pass' ? true : 'unverified';
  } catch (error) {
    // The prompt is written and in Ready; only its check is missing, and the Editor's Check again can run it.
    log(`${tag} READY ${ref} UNCHECKED ${String(error.message).replace(/\s+/g, ' ')}`);
    return 'unverified';
  }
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
  let unverified = 0;
  try {
    console.log(`Writing up ${chosen.length} idea${chosen.length === 1 ? '' : 's'}, ${Math.min(parallel, chosen.length)} at a time.`);
    const queue = [...chosen];
    await Promise.all(Array.from({ length: Math.min(parallel, queue.length) }, async () => {
      while (queue.length) {
        const idea = queue.shift();
        if (idea.missing) { log(`[${idea.id}] FAILED no such idea`); failed += 1; continue; }
        if (idea.status !== 'keep') { log(`[${idea.id}] FAILED it is ${idea.status}, not kept`); failed += 1; continue; }
        const result = await writeUp({ idea, studio, game, lock, log });
        if (!result) failed += 1;
        else if (result === 'unverified') unverified += 1;
      }
    }));
    const lines = [
      failed && `${failed} idea${failed === 1 ? '' : 's'} could not be written up; the Ideas page shows why.`,
      unverified && `${unverified} written up but not passing the fact check: open ${unverified === 1 ? 'it' : 'them'} in Ready to fix.`,
    ].filter(Boolean);
    console.log(`\n${lines.length ? lines.join(' ') : 'Every idea is written up, fact-checked and in Ready.'}`);
  } finally {
    await game.close();
  }
  if (failed || unverified) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
