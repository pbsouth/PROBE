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
import { openingProblems, splitAccording } from '../../../scripts/according.mjs';
import { readDays } from '../../../scripts/archive.mjs';
import { addIdeas, readIdeas } from '../../../scripts/ideas.mjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const THEMES = ['geography', 'space', 'science', 'nature', 'body', 'history', 'culture', 'sports', 'everyday', 'records'];
const STOP = new Set('a an and are at by can do does each ever for from has have how in is it its long many much of on or per the their there to was were what which who with you your most biggest highest'.split(' '));
/** Share this much of their question words and two ideas count as the same idea. */
const SAME_QUESTION = 0.7;
/** A rank list sharing this many of its five with another is the same list. */
const SAME_LIST = 3;
/** The game's question limits (scripts/validate-surveys.mjs, src/data/estimates.test.ts). */
const Q_MAX = { rank: 80, estimate: 110 };

async function gamePrompts() {
  const { createServer } = await import(join(ROOT, 'node_modules/vite/dist/node/index.js'));
  // The root is given to Vite, not set with chdir, so a relative <file> or <ideasDir> still means the folder the command ran in.
  const server = await createServer({ root: ROOT, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
  try {
    const [{ SURVEYS }, { ESTIMATES }] = await Promise.all([server.ssrLoadModule('/src/data/surveys.ts'), server.ssrLoadModule('/src/data/estimates.ts')]);
    const catalog = [
      ...SURVEYS.map((s) => ({ ref: `r${s.id}`, theme: s.theme, q: s.question, five: s.items.map((i) => i.name) })),
      ...ESTIMATES.map((e) => ({ ref: `e${e.id}`, theme: e.theme, q: e.question, answer: `${e.answer} ${e.unit}` })),
    ];
    // Questions players have had outlive the catalog: the archive keeps each day's prompts.
    const inCatalog = new Set(catalog.map((p) => p.ref));
    const played = new Map();
    for (const p of readDays().flatMap((d) => [...(d.prompts ?? []), ...(d.earlier ?? []).flatMap((e) => e.prompts ?? [])])) {
      if (p?.question && !inCatalog.has(p.ref) && !played.has(p.ref)) {
        played.set(p.ref, { ref: p.ref, theme: p.theme, q: p.question, five: Array.isArray(p.five) ? p.five.map((n) => (typeof n === 'string' ? n : n?.name)).filter(Boolean) : [], answer: p.answer !== undefined ? `${p.answer} ${p.unit ?? ''}`.trim() : undefined });
      }
    }
    return [...catalog, ...played.values()];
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

// Compared without the "According to <source>, " opening, so a shared source never makes two ideas look alike.
const shape = (idea) => ({ q: idea.q, words: words(splitAccording(idea.q)?.rest ?? idea.q), five: (idea.five ?? []).map(key) });

/** Why an idea is malformed, or null. */
export function problem(idea) {
  if (!idea || typeof idea !== 'object' || Array.isArray(idea)) return 'not an object';
  if (typeof idea.q !== 'string' || !idea.q.trim()) return 'no question';
  if (!/^[\x20-\x7e]+$/.test(idea.q)) return 'question is not plain ASCII';
  const opening = openingProblems(idea.q)[0];
  if (opening) return opening;
  if (Q_MAX[idea.kind] && idea.q.length > Q_MAX[idea.kind]) return `question is ${idea.q.length} characters; the limit is ${Q_MAX[idea.kind]}`;
  if (!THEMES.includes(idea.theme)) return `unknown theme ${idea.theme}`;
  if (idea.kind === 'rank') {
    if (!Array.isArray(idea.five) || idea.five.length !== 5) return 'not exactly five';
    if (idea.five.some((n) => typeof n !== 'string' || !n.trim())) return 'a name is not text';
    if (new Set(idea.five.map(key)).size !== 5) return 'repeats a name';
    return null;
  }
  if (idea.kind === 'estimate') return idea.answer ? null : 'no answer';
  return `unknown kind ${idea.kind}`;
}

/**
 * Sort each lens file's ideas into those ready for the pile and those dropped, with why.
 * `files` holds { lens, text }; `seen` holds the shapes of what exists and grows with each idea kept.
 * A file or an idea that is malformed is dropped, never thrown on, so one bad entry cannot lose a batch.
 */
export function sift(files, seen) {
  const ready = [];
  const dropped = [];
  const kept = {};
  for (const { lens, text } of files) {
    kept[lens] = 0;
    let list;
    try {
      list = JSON.parse(text);
    } catch {
      dropped.push(`${lens}: file is not valid JSON`);
      continue;
    }
    if (!Array.isArray(list)) {
      dropped.push(`${lens}: file is not a JSON array`);
      continue;
    }
    for (const idea of list) {
      const wrong = problem(idea);
      const mine = wrong ? null : shape(idea);
      const near = mine ? seen.find((s) => closeTo(mine, s)) : null;
      if (wrong || near) {
        dropped.push(`${lens}: ${typeof idea?.q === 'string' ? idea.q : JSON.stringify(idea)}  (${wrong ?? `close to: ${near.q}`})`);
        continue;
      }
      seen.push(mine);
      const { kind, q, five, answer, hook, theme, difficulty, shaky, source } = idea;
      ready.push({
        kind, q, hook: hook ?? '', theme, difficulty: difficulty ?? '', lens,
        ...(five && { five }), ...(answer && { answer }), ...(shaky && { shaky: true }), ...(source && { source }),
      });
      kept[lens] += 1;
    }
  }
  return { ready, dropped, kept };
}

async function add(ideasDir, dry) {
  const seen = (await gamePrompts()).map(shape);
  seen.push(...readIdeas().filter((d) => d.q).map(shape));
  const files = readdirSync(ideasDir).filter((f) => f.endsWith('.json')).sort().map((file) => ({ lens: file.slice(0, -5), text: readFileSync(join(ideasDir, file), 'utf8') }));
  const { ready, dropped, kept } = sift(files, seen);
  for (const [lens, count] of Object.entries(kept)) console.log(`${lens}: ${count}`);
  if (!dry) addIdeas(ready);
  console.log(`\n${ready.length} ${dry ? 'would be added' : 'added to archive/ideas.jsonl'}, ${dropped.length} dropped`);
  for (const line of dropped) console.log(`  ${line}`);
}

async function main() {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === 'existing' && args[0]) {
    const lines = (await gamePrompts()).map((p) => `${p.ref} [${p.theme}] ${p.q}: ${p.five?.length ? p.five.join(', ') : p.answer ?? ''}`);
    writeFileSync(args[0], `${lines.join('\n')}\n`);
    console.log(`${lines.length} prompts written`);
  } else if (mode === 'add' && args[0]) {
    await add(args[0], args.includes('--dry'));
  } else {
    console.error('usage: prepare.mjs existing <file> | add <ideasDir> [--dry]');
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
