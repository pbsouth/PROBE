#!/usr/bin/env node
/**
 * Helpers for the slush pile.
 *
 *   node .claude/skills/ideas/prepare.mjs existing <file>
 *       write every prompt in the game, one per line, for idea writers to avoid
 *   node .claude/skills/ideas/prepare.mjs add <ideasDir> [--dry]
 *       check <ideasDir>/<lens>.json, drop malformed ideas and near-repeats of the
 *       game's prompts or the pile, and append the rest to archive/ideas.jsonl
 *       (the pile PROBE Studio reviews)
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addIdeas, readIdeas } from '../../../scripts/ideas.mjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const THEMES = ['geography', 'space', 'science', 'nature', 'body', 'history', 'culture', 'sports', 'everyday', 'records'];
const STOP = new Set('a an and are at by can do does each ever for from has have how in is it its long many much of on or per the their there to was were what which who with you your most biggest highest'.split(' '));
/** Share this much of their question words and two ideas count as the same idea. */
const SAME_QUESTION = 0.7;
/** A rank list sharing this many of its five with another is the same list. */
const SAME_LIST = 3;

async function gamePrompts() {
  const { createServer } = await import(join(ROOT, 'node_modules/vite/dist/node/index.js'));
  process.chdir(ROOT);
  const server = await createServer({ appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false } });
  try {
    const [{ SURVEYS }, { ESTIMATES }] = await Promise.all([server.ssrLoadModule('/src/data/surveys.ts'), server.ssrLoadModule('/src/data/estimates.ts')]);
    return [
      ...SURVEYS.map((s) => ({ ref: `r${s.id}`, theme: s.theme, q: s.question, five: s.items.map((i) => i.name) })),
      ...ESTIMATES.map((e) => ({ ref: `e${e.id}`, theme: e.theme, q: e.question, answer: `${e.answer} ${e.unit}` })),
    ];
  } finally {
    await server.close();
  }
}

const words = (text) => new Set(text.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w)).map((w) => w.replace(/s$/, '')));
const key = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

function closeTo(a, b) {
  const shared = [...a.words].filter((w) => b.words.has(w)).length;
  if (shared / Math.max(1, new Set([...a.words, ...b.words]).size) >= SAME_QUESTION) return true;
  return a.five.length > 0 && b.five.filter((n) => a.five.includes(n)).length >= SAME_LIST;
}

const shape = (idea) => ({ q: idea.q, words: words(idea.q), five: (idea.five ?? []).map(key) });

function problem(idea) {
  if (typeof idea.q !== 'string' || !idea.q.trim()) return 'no question';
  if (!/^[\x20-\x7e]+$/.test(idea.q)) return 'question is not plain ASCII';
  if (!THEMES.includes(idea.theme)) return `unknown theme ${idea.theme}`;
  if (idea.kind === 'rank') {
    if (!Array.isArray(idea.five) || idea.five.length !== 5) return 'not exactly five';
    if (new Set(idea.five.map(key)).size !== 5) return 'repeats a name';
    return null;
  }
  if (idea.kind === 'estimate') return idea.answer ? null : 'no answer';
  return `unknown kind ${idea.kind}`;
}

async function add(ideasDir, dry) {
  const seen = (await gamePrompts()).map(shape);
  seen.push(...readIdeas().filter((d) => d.q).map(shape));
  const ready = [];
  const dropped = [];
  for (const file of readdirSync(ideasDir).filter((f) => f.endsWith('.json')).sort()) {
    const lens = file.slice(0, -5);
    let kept = 0;
    for (const idea of JSON.parse(readFileSync(join(ideasDir, file), 'utf8'))) {
      const wrong = problem(idea);
      const near = wrong ? null : seen.find((s) => closeTo(shape(idea), s));
      if (wrong || near) {
        dropped.push(`${lens}: ${idea.q}  (${wrong ?? `close to: ${near.q}`})`);
        continue;
      }
      seen.push(shape(idea));
      const { kind, q, five, answer, hook, theme, difficulty, shaky, source } = idea;
      ready.push({
        kind, q, hook: hook ?? '', theme, difficulty: difficulty ?? '', lens,
        ...(five && { five }), ...(answer && { answer }), ...(shaky && { shaky: true }), ...(source && { source }),
      });
      kept += 1;
    }
    console.log(`${lens}: ${kept}`);
  }
  if (!dry) addIdeas(ready);
  console.log(`\n${ready.length} ${dry ? 'would be added' : 'added to archive/ideas.jsonl'}, ${dropped.length} dropped`);
  for (const line of dropped) console.log(`  ${line}`);
}

const [mode, ...args] = process.argv.slice(2);
if (mode === 'existing' && args[0]) {
  const lines = (await gamePrompts()).map((p) => `${p.ref} [${p.theme}] ${p.q}: ${p.five?.join(', ') ?? p.answer}`);
  writeFileSync(args[0], `${lines.join('\n')}\n`);
  console.log(`${lines.length} prompts written`);
} else if (mode === 'add' && args[0]) {
  await add(args[0], args.includes('--dry'));
} else {
  console.error('usage: prepare.mjs existing <file> | add <ideasDir> [--dry]');
  process.exitCode = 1;
}
