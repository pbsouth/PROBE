#!/usr/bin/env node
/**
 * The idea pile: rough puzzle ideas waiting for a yes or a no, one JSON object
 * per line in archive/ideas.jsonl so a diff shows exactly which ideas changed.
 *
 *   node scripts/ideas.mjs stats                   counts by status and kind
 *   node scripts/ideas.mjs list keep               print the ideas with one status, as JSON
 *   node scripts/ideas.mjs promote <id> <ref>      mark a kept idea as written up as prompt <ref>
 *   node scripts/ideas.mjs import <dir>            one-off: load exported documents (<id>.json each)
 *
 * Fields: id, kind (rank | estimate | raw), q, five or answer, hook, theme,
 * difficulty, lens, status (new | keep | nope | promoted), note, shaky, source,
 * ref (the prompt it became), ts (created), decidedAt, failed (why the last
 * write-up failed), picked (the Studio said yes for the editor).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJsonl, writeJsonl } from './archive.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const IDEAS_FILE = join(ROOT, 'archive/ideas.jsonl');
export const STATUSES = ['new', 'keep', 'nope', 'promoted'];

export const readIdeas = (file = IDEAS_FILE) => readJsonl(file);
export const writeIdeas = (ideas, file = IDEAS_FILE) => writeJsonl(file, ideas);

/** Merge fields into one idea and save. Returns the updated idea. */
export function updateIdea(id, fields, file = IDEAS_FILE) {
  const ideas = readIdeas(file);
  const at = ideas.findIndex((i) => i.id === id);
  if (at === -1) throw new Error(`no idea ${id}`);
  if (fields.status !== undefined && !STATUSES.includes(fields.status)) throw new Error(`unknown status ${fields.status}`);
  const next = { ...ideas[at], ...fields };
  for (const [k, v] of Object.entries(next)) if (v === null || v === '') delete next[k];
  ideas[at] = next;
  writeIdeas(ideas, file);
  return next;
}

/** Append new ideas, giving each an id. Returns them as saved. */
export function addIdeas(fresh, file = IDEAS_FILE) {
  const ideas = readIdeas(file);
  const stamp = Date.now();
  const taken = new Set(ideas.map((i) => i.id));
  const added = fresh.map((idea, n) => {
    let id = `${stamp.toString(36)}-${idea.lens ?? 'idea'}-${n}`;
    while (taken.has(id)) id += 'x';
    taken.add(id);
    return { id, status: 'new', ts: stamp, ...idea };
  });
  writeIdeas([...ideas, ...added], file);
  return added;
}

export function stats(ideas) {
  const out = Object.fromEntries(STATUSES.map((s) => [s, { rank: 0, estimate: 0, raw: 0 }]));
  for (const i of ideas) if (out[i.status]) out[i.status][i.kind] = (out[i.status][i.kind] ?? 0) + 1;
  return out;
}

function main() {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === 'stats') {
    console.table(stats(readIdeas()));
  } else if (mode === 'list' && args[0]) {
    console.log(JSON.stringify(readIdeas().filter((i) => i.status === args[0]), null, 2));
  } else if (mode === 'promote' && args[1]) {
    const idea = updateIdea(args[0], { status: 'promoted', ref: args[1] });
    console.log(`${idea.id} is now ${idea.ref}`);
  } else if (mode === 'import' && args[0]) {
    const docs = readdirSync(args[0]).filter((f) => f.endsWith('.json')).sort().map((f) => {
      const raw = JSON.parse(readFileSync(join(args[0], f), 'utf8'));
      return { id: f.slice(0, -5), ...(raw.data ?? raw) };
    });
    const known = new Set(readIdeas().map((i) => i.id));
    const fresh = docs.filter((d) => !known.has(d.id));
    writeIdeas([...readIdeas(), ...fresh]);
    console.log(`imported ${fresh.length} ideas (${docs.length - fresh.length} already here)`);
    console.table(stats(readIdeas()));
  } else {
    console.error('usage: ideas.mjs stats | list <status> | promote <id> <ref> | import <dir>');
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
