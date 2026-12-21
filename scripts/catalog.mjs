/**
 * Writes prompts back into the TypeScript catalogs (src/data/surveys.ts and
 * estimates.ts) and names into the lexicon, in the files' own format. Only the
 * entry being saved is rewritten; every other line stays byte for byte, so a
 * diff shows exactly what changed. The catalogs hold no comments inside
 * entries, which is what makes replacing one entry safe.
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const FILES = {
  rank: join(ROOT, 'src/data/surveys.ts'),
  estimate: join(ROOT, 'src/data/estimates.ts'),
  lexicon: join(ROOT, 'src/data/lexicon.ts'),
};

const SURVEY_KEYS = ['id', 'question', 'qualifier', 'unit', 'category', 'theme', 'difficulty', 'noise', 'items', 'source', 'asOf'];
const ESTIMATE_KEYS = ['id', 'question', 'qualifier', 'unit', 'answer', 'decimals', 'theme', 'difficulty', 'min', 'max', 'source', 'asOf'];
const ITEM_KEYS = ['name', 'aliases', 'value', 'noise', 'alike'];

/** A string literal the way the catalogs write them: single quotes unless the text holds one. */
export function quote(text) {
  const body = text.replace(/\\/g, '\\\\').replace(/\n/g, '\\n');
  if (!body.includes("'")) return `'${body}'`;
  if (!body.includes('"')) return `"${body}"`;
  return `'${body.replace(/'/g, "\\'")}'`;
}

/** Numbers as the catalogs write them: 1_000 and up grouped with underscores. */
export function number(n) {
  if (!Number.isFinite(n)) throw new Error(`not a number: ${n}`);
  const [whole, frac] = String(Math.abs(n)).split('.');
  const grouped = whole.length > 3 ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, '_') : whole;
  return `${n < 0 ? '-' : ''}${grouped}${frac ? `.${frac}` : ''}`;
}

function literal(v) {
  if (typeof v === 'string') return quote(v);
  if (typeof v === 'number') return number(v);
  if (typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return `[${v.map(literal).join(', ')}]`;
  throw new Error(`cannot write ${JSON.stringify(v)}`);
}

const ordered = (obj, keys) => [...keys.filter((k) => obj[k] !== undefined), ...Object.keys(obj).filter((k) => !keys.includes(k) && obj[k] !== undefined)];

function item(it) {
  return `{ ${ordered(it, ITEM_KEYS).map((k) => `${k}: ${literal(it[k])}`).join(', ')} }`;
}

/** One catalog entry, from the opening brace to the closing "}," line. */
export function serialize(kind, prompt) {
  const keys = ordered(prompt, kind === 'rank' ? SURVEY_KEYS : ESTIMATE_KEYS);
  const lines = ['  {'];
  for (const k of keys) {
    if (k === 'items') {
      lines.push('    items: [', ...prompt.items.map((it) => `      ${item(it)},`), '    ],');
    } else {
      lines.push(`    ${k}: ${literal(prompt[k])},`);
    }
  }
  lines.push('  },');
  return `${lines.join('\n')}\n`;
}

/** Where entry `id` sits in a catalog's text, or null. */
export function findEntry(text, id) {
  const start = [number(id), String(id)].map((n) => text.indexOf(`\n  {\n    id: ${n},\n`)).find((i) => i !== -1) ?? -1;
  if (start === -1) return null;
  const end = text.indexOf('\n  },\n', start + 1);
  if (end === -1) throw new Error(`catalog: entry ${id} has no closing "  }," line`);
  return { start: start + 1, end: end + '\n  },\n'.length };
}

/** The catalog text with `prompt` written in: replacing the entry with its id, or added at the end. */
export function withPrompt(text, kind, prompt) {
  const block = serialize(kind, prompt);
  const at = findEntry(text, prompt.id);
  if (at) return text.slice(0, at.start) + block + text.slice(at.end);
  const close = text.lastIndexOf('\n];');
  if (close === -1) throw new Error('catalog: no closing ]; found');
  return `${text.slice(0, close + 1)}${block}${text.slice(close + 1)}`;
}

function save(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}

/** Write a prompt in. With `create`, refuse if its id is taken, so a clash never overwrites another prompt. */
export function writePrompt(kind, prompt, files = FILES, { create = false } = {}) {
  const text = readFileSync(files[kind], 'utf8');
  if (create && findEntry(text, prompt.id)) throw new Error(`catalog: ${kind} ${prompt.id} already exists`);
  save(files[kind], withPrompt(text, kind, prompt));
}

/** The lexicon text with `names` added to the pool `category` maps to. Throws when the category has no pool. */
export function withLexiconNames(text, category, names) {
  const key = /^[a-z]+$/.test(category) ? category : `'${category}'`;
  const mapped = text.match(new RegExp(`\\n  ${key.replace(/[-']/g, (c) => `\\${c}`)}: ([A-Z_]+),\\n`));
  if (!mapped) throw new Error(`lexicon: category ${category} has no pool`);
  const open = text.indexOf(`\nconst ${mapped[1]}: LexiconEntry[] = [\n`);
  if (open === -1) throw new Error(`lexicon: ${mapped[1]} not found`);
  const close = text.indexOf('\n];', open);
  const lines = names.map((n) => `\n  e(${quote(n)}),`).join('');
  return text.slice(0, close) + lines + text.slice(close);
}

export function addLexiconNames(category, names, files = FILES) {
  if (!names.length) return;
  save(files.lexicon, withLexiconNames(readFileSync(files.lexicon, 'utf8'), category, names));
}
