#!/usr/bin/env node
/**
 * Writes kept ideas up as real prompts: Claude researches each idea on the
 * web and drafts a sourced prompt, the fact-checker verifies answer, units and
 * slider on the web, and review combines mechanical rules (with repairIdeaDraft
 * / fitSlider) and the fact-check verdict. Any fixable failure gets up to two
 * fix rounds (each followed by review and a fresh fact-check if changed).
 * A prompt is saved and its idea marked promoted only after it passes both.
 * PROBE Studio runs writeUp for every idea the editor says yes to
 * (studio/server/writer.mjs); this file also works on its own, while the Studio is closed.
 *
 *   node scripts/writeup.mjs <ideaId>...              write these kept ideas up
 *   ... --parallel 3                                  how many at once (default 3)
 *
 * Each idea prints one line per step, which the Studio reads:
 *   [<ideaId>] WRITING <question>
 *   [<ideaId>] REPAIRED <what the Studio put right itself> (the Studio does not show it)
 *   [<ideaId>] CHECKING <question>
 *   [<ideaId>] REVIEWING <summary>
 *   [<ideaId>] FIXING <problems>
 *   [<ideaId>] READY <ref> PASS <summary>
 *   [<ideaId>] FAILED <why>
 * A failed write-up leaves the idea kept, with why in its `failed` field, and
 * never saves or promotes it. Exits 1 when any idea failed.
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

/** Rules a fix-up tends to break while it mends something else. */
const STILL = {
  rank: [
    'The question still opens "According to <source>, " (keep the same source unless the fact-check says another original source owns the data), and the opening counts toward its 80 characters: shorten the words after it.',
    'Exactly five items, in rank order, and a category from the list you were given.',
    'Keep the question short, clean, and unambiguous, with no obscure or unguessable names. If the subject itself is too obscure for a typical player, set ok false and say why.',
  ],
  estimate: [
    'The question still opens "According to <source>, " (keep the same source unless the fact-check says another original source owns the data), and the opening counts toward its 110 characters: shorten the words after it.',
    'If you change the answer or unit, rescale answer, decimals, min, and max together. If the fact-checker suggested slider bounds, use them (or the nearest round ends that fit). Ends that break the slider rules are moved to the nearest round ones that fit, so never set ok false over the ends alone.',
    'Keep the question short, clean, and unambiguous, with no specialist jargon or obscure subject. If the subject itself is too obscure for a typical player, set ok false and say why.',
  ],
};

/** Turn a failed fact-check report into actionable problems and advice for review and fix-up. */
export function factCheckIssues(report, kind) {
  if (!report || report.verdict === 'pass') return { problems: [], advice: [] };
  const problems = [];
  const advice = [];
  if (report.answer && !report.answer.ok) {
    problems.push(`Answer: ${report.answer.note || report.summary || 'did not pass the fact check.'}`);
    if (report.answer.correct?.trim()) {
      advice.push(`Fact-check correction: ${report.answer.correct.trim()}. Update the draft if backed by the named source (or switch to the original source if the fact-check says so); otherwise set ok false and say why.`);
    }
  }
  if (report.units && !report.units.ok) {
    problems.push(`Units: ${report.units.note || 'the unit does not fit.'}`);
    if (kind === 'estimate') {
      advice.push('Pick a natural unit so the answer is a short typed number, and rescale answer, decimals, min, and max together.');
    }
  }
  if (report.slider && !report.slider.ok) {
    problems.push(`Slider: ${report.slider.note || 'the slider bounds are not realistic.'}`);
    if (report.slider.suggestion?.trim()) {
      advice.push(`Fact-checker suggested slider bounds: ${report.slider.suggestion.trim()}. Use those bounds (or the nearest round ends that pass every slider rule).`);
    } else {
      advice.push('Tighten min and max to believable human guesses within any hard limits, keeping the answer 20%-80% along the log scale.');
    }
  }
  if (!problems.length) problems.push(`Fact check: ${report.summary || 'did not pass.'}`);
  return { problems, advice };
}

export const fixBrief = (draft, problems, advice = [], { report } = {}) => {
  const fcLines = report && report.verdict === 'fail' ? [
    report.summary && `Summary: ${report.summary}`,
    report.answer && !report.answer.ok && `Answer note: ${report.answer.note}${report.answer.correct ? ` (correction: ${report.answer.correct})` : ''}`,
    report.units && !report.units.ok && `Units note: ${report.units.note}`,
    report.slider && !report.slider.ok && `Slider note: ${report.slider.note}${report.slider.suggestion ? ` (suggested bounds: ${report.slider.suggestion})` : ''}`,
  ].filter(Boolean) : [];
  return `You wrote this PROBE prompt draft, and the review/fact-check found problems with it. Fix every problem and return the whole draft again in the same shape, changing as little else as you can. Keep the facts true: if a fix needs a different fact or wording, check it on the web. If it cannot be fixed (no settled source, or the subject itself is too obscure to guess), set ok false and say why in one plain sentence the editor can act on.

Draft:
${JSON.stringify(draft, null, 2)}

Problems:
${problems.map((p) => `- ${p}`).join('\n')}
${advice.length ? `\nHow to fix them:\n${advice.map((a) => `- ${a}`).join('\n')}\n` : ''}${fcLines.length ? `\nFact-check report:\n${fcLines.map((l) => `- ${l}`).join('\n')}\n` : ''}
Whatever you change, keep to these:
${(STILL[draft.kind] ?? STILL.estimate).map((r) => `- ${r}`).join('\n')}`;
};

/** Fix-up rounds a draft may have: researcher -> factcheck -> review -> fix -> review -> fix -> final review -> pass | fail. */
const FIX_ROUNDS = 2;

/** Why a rank draft cannot be written: no lexicon pool of wrong answers for its kind of thing. */
export function noCategoryReason(prompt) {
  const five = (prompt.items ?? []).map((i) => i?.name).filter(Boolean).join(', ');
  return `No answer category fits: this list needs a pool of "${prompt.category}" wrong answers, which the game does not have yet${five ? ` (the five: ${five})` : ''}. Add that category, then write it up again.`;
}

/** Run one idea through researcher -> factcheck -> review -> (fix -> review)x2 -> pass (save) | fail. */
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
  let categories = [];
  try {
    const m = await game.load();
    // Questions in the catalog, and every one players have had (the archive outlives the catalog).
    const played = readDays().flatMap((d) => [...d.prompts, ...(d.earlier ?? []).flatMap((e) => e.prompts)]);
    const existing = [...new Set([...m.surveys.SURVEYS, ...m.estimates.ESTIMATES, ...played].map((p) => p.question))];
    ({ categories } = await studio.checkIdeaDraft('rank', {}));
    draft = await ask(writeBrief({ idea, categories, existing, retired: m.daily.RETIRED }), SCHEMA, 'write-up', { onUsage: used('write') });
  } catch (error) {
    return fail(error.message);
  }
  if (!draft.ok) return fail(draft.why || 'the writer could not make it work');

  // The question before the last fix-up, so an opening it dropped can be put back.
  let earlier;
  let last = '';
  let lastReport = null;
  let checkedHash = null;

  for (let round = 0; round <= FIX_ROUNDS; round++) {
    // 1. Apply purely mechanical repairs before checking or paying for a fix-up.
    const repaired = await lock(() => studio.repairIdeaDraft(draft.kind, draft.prompt, { earlier }));
    draft = { ...draft, prompt: repaired.draft };
    if (repaired.repairs.length) log(`${tag} REPAIRED ${repaired.repairs.join(' ')}`);

    // No fix-up or fact-check can make a category the game does not have, so stop before paying for one.
    if (draft.kind === 'rank' && draft.prompt.category && !categories.includes(draft.prompt.category)) {
      return fail(noCategoryReason(draft.prompt));
    }

    // 2. Mechanical rules check.
    const mech = await lock(() => studio.checkIdeaDraft(draft.kind, draft.prompt));
    const currentHash = promptHash(draft.prompt);

    // 3. Fact-check on the candidate draft (always on round 0; after fixes only once mechanical checks pass and the draft changed).
    const shouldCheck = (round === 0 || !mech.problems.length) && currentHash !== checkedHash;
    if (shouldCheck) {
      log(`${tag} CHECKING ${draft.prompt.question || idea.q}`);
      try {
        const m = await game.load();
        const mechanical = draft.kind === 'estimate' ? m.round.scaleProblems(draft.prompt) : [];
        lastReport = await check({ ref: `${idea.id}`, kind: draft.kind, prompt: draft.prompt, mechanical, onUsage: used('check') });
        checkedHash = currentHash;
      } catch (error) {
        return fail(`Fact check could not run: ${error.message}`);
      }
    }

    // 4. Review: combine mechanical problems/advice and the fact-check verdict/notes.
    const reportForDraft = currentHash === checkedHash ? lastReport : null;
    const fc = reportForDraft ? factCheckIssues(reportForDraft, draft.kind) : { problems: [], advice: [] };
    const problems = [...new Set([...mech.problems, ...fc.problems])];
    const advice = [...new Set([...(mech.advice ?? []), ...fc.advice])];
    log(`${tag} REVIEWING ${problems.length ? problems.join(' ') : 'passed'}`);

    // 5. Save and promote only after both mechanical rules and fact-check pass.
    if (!problems.length && reportForDraft?.verdict === 'pass') {
      const saved = await lock(() => studio.createFromIdea(idea.id, draft.kind, draft.prompt, { nearMisses: draft.nearMisses }))
        .catch((error) => (error.problems ? { problems: error.problems } : { error }));
      if (saved.ref) {
        const { ref } = saved;
        let savedPrompt = saved.prompt;
        if (!savedPrompt) {
          const m = await game.load();
          savedPrompt = (draft.kind === 'rank' ? m.surveys.SURVEYS : m.estimates.ESTIMATES).find((p) => p.id === Number(ref.slice(1))) ?? draft.prompt;
        }
        record({
          ref,
          hash: promptHash(savedPrompt),
          at: new Date().toISOString(),
          question: savedPrompt.question,
          ...reportForDraft,
          sources: [...new Set([...(reportForDraft.sources ?? []), ...(draft.sources ?? [])])],
        });
        log(`${tag} READY ${ref} PASS ${String(reportForDraft.summary).replace(/\s+/g, ' ')}`);
        return true;
      }
      if (saved.error) return fail(saved.error.message);
      const saveProblems = saved.problems ?? ['could not be saved'];
      const now = saveProblems.join(' ');
      if (round === FIX_ROUNDS || now === last) return fail(now);
      last = now;
      log(`${tag} FIXING ${now}`);
      earlier = draft.prompt.question;
      try {
        draft = await ask(fixBrief(draft, saveProblems, [], { report: reportForDraft }), SCHEMA, 'fix-up', { onUsage: used('fix') });
      } catch (error) {
        return fail(error.message);
      }
      if (!draft.ok) return fail(draft.why || 'the problems could not be fixed');
      continue;
    }

    // 6. Fail after FIX_ROUNDS or if a fix left the exact same problems unchanged.
    const now = problems.join(' ') || String(reportForDraft?.summary ?? 'did not pass review');
    if (round === FIX_ROUNDS || now === last) return fail(now);
    last = now;
    log(`${tag} FIXING ${now}`);
    earlier = draft.prompt.question;
    try {
      draft = await ask(fixBrief(draft, problems, advice, { report: reportForDraft }), SCHEMA, 'fix-up', { onUsage: used('fix') });
    } catch (error) {
      return fail(error.message);
    }
    if (!draft.ok) return fail(draft.why || 'the problems could not be fixed');
  }
  return fail(last || 'did not pass review');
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
        const ok = await writeUp({ idea, studio, game, lock, log });
        if (!ok) failed += 1;
      }
    }));
    console.log(`\n${failed ? `${failed} idea${failed === 1 ? '' : 's'} could not be written up; the Ideas page shows why.` : 'Every idea is written up, fact-checked and in Ready.'}`);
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
