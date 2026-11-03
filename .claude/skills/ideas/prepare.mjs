#!/usr/bin/env node
/**
 * Helpers for the slush pile.
 *
 *   node .claude/skills/ideas/prepare.mjs existing <file>
 *       write every prompt in the game, one per line, for idea writers to avoid
 *   node .claude/skills/ideas/prepare.mjs docs <ideasDir> <outDir> [pileDir]
 *       check <ideasDir>/<lens>.json, drop malformed ideas and near-repeats of the
 *       game's prompts or the pile, and write one document per idea plus index.json
 *
 * Nothing here touches the project or the pile itself.
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

function loadPile(dir) {
  const found = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) found.push(...loadPile(path));
    else if (entry.endsWith('.json')) found.push(JSON.parse(readFileSync(path, 'utf8')));
  }
  return found;
}

async function docs(ideasDir, outDir, pileDir) {
  const seen = (await gamePrompts()).map(shape);
  if (pileDir) seen.push(...loadPile(pileDir).filter((d) => d.q).map(shape));
  mkdirSync(outDir, { recursive: true });
  const stamp = Date.now();
  const index = [];
  const dropped = {};
  for (const file of readdirSync(ideasDir).filter((f) => f.endsWith('.json')).sort()) {
    const lens = file.slice(0, -5);
    let kept = 0;
    JSON.parse(readFileSync(join(ideasDir, file), 'utf8')).forEach((idea, n) => {
      const wrong = problem(idea);
      const near = wrong ? null : seen.find((s) => closeTo(shape(idea), s));
      if (wrong || near) {
        dropped[wrong ?? `close to: ${near.q}`] = `${lens}: ${idea.q}`;
        return;
      }
      seen.push(shape(idea));
      const docId = `${stamp.toString(36)}-${lens}-${n}`;
      const path = join(outDir, `${docId}.json`);
      const { kind, q, five, answer, hook, theme, difficulty, shaky, source } = idea;
      writeFileSync(path, JSON.stringify({
        kind, q, hook: hook ?? '', theme, difficulty: difficulty ?? '', lens, status: 'new', ts: stamp,
        ...(five && { five }), ...(answer && { answer }), ...(shaky && { shaky: true }), ...(source && { source }),
      }));
      index.push({ doc_id: docId, file_path: path });
      kept += 1;
    });
    console.log(`${lens}: ${kept}`);
  }
  writeFileSync(join(outDir, 'index.json'), JSON.stringify(index));
  console.log(`\n${index.length} ready, ${Object.keys(dropped).length} dropped`);
  for (const [why, what] of Object.entries(dropped)) console.log(`  ${what}  (${why})`);
}

const [mode, ...args] = process.argv.slice(2);
if (mode === 'existing' && args[0]) {
  const lines = (await gamePrompts()).map((p) => `${p.ref} [${p.theme}] ${p.q}: ${p.five?.join(', ') ?? p.answer}`);
  writeFileSync(args[0], `${lines.join('\n')}\n`);
  console.log(`${lines.length} prompts written`);
} else if (mode === 'docs' && args[1]) {
  await docs(...args);
} else {
  console.error('usage: prepare.mjs existing <file> | docs <ideasDir> <outDir> [pileDir]');
  process.exitCode = 1;
}
