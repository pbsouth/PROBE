#!/usr/bin/env node
/**
 * Fails if any source file contains emoji, or a glyph from a symbol range
 * the pixel faces do not draw. Usage: node scripts/check-emoji.mjs <dir|file>...
 *
 * Allowed: everything from ASCII through the Latin, punctuation and currency
 * blocks, plus box drawing, block elements and geometric shapes (the share
 * text's cells), as long as the character is not emoji-capable.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCANNED = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.css', '.html', '.json', '.md', '.svg', '.txt']);

/** Emoji, and the joiners and selectors that build emoji sequences. */
const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u{200D}\u{20E3}\u{FE0E}\u{FE0F}\u{E0020}-\u{E007F}]/u;

/** Symbol blocks that no pixel face here draws. */
const NON_PIXEL = [
  [0x2190, 0x21ff, 'arrows'],
  [0x2300, 0x23ff, 'miscellaneous technical'],
  [0x2400, 0x24ff, 'control pictures and enclosed alphanumerics'],
  [0x2600, 0x27bf, 'miscellaneous symbols and dingbats'],
  [0x27f0, 0x27ff, 'supplemental arrows'],
  [0x2900, 0x297f, 'supplemental arrows'],
  [0x2b00, 0x2bff, 'miscellaneous symbols and arrows'],
  [0xe000, 0xf8ff, 'private use'],
  [0x10000, 0x10ffff, 'astral plane'],
];

/**
 * @param {string} text
 * @returns {{ line: number, column: number, char: string, codePoint: string, reason: string }[]}
 */
export function findViolations(text) {
  const found = [];
  let line = 1;
  let column = 1;
  for (const char of text) {
    const cp = /** @type {number} */ (char.codePointAt(0));
    let reason = null;
    if (EMOJI.test(char)) reason = 'emoji';
    else {
      const range = NON_PIXEL.find(([lo, hi]) => cp >= lo && cp <= hi);
      if (range) reason = range[2];
    }
    if (reason) {
      found.push({ line, column, char, codePoint: `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`, reason });
    }
    if (char === '\n') {
      line++;
      column = 1;
    } else column++;
  }
  return found;
}

function* walk(path) {
  if (statSync(path).isDirectory()) {
    for (const entry of readdirSync(path)) {
      if (entry === 'node_modules' || entry.startsWith('.')) continue;
      yield* walk(join(path, entry));
    }
  } else if (SCANNED.has(extname(path))) yield path;
}

function main(roots) {
  let hits = 0;
  for (const root of roots) {
    for (const file of walk(root)) {
      for (const v of findViolations(readFileSync(file, 'utf8'))) {
        hits++;
        console.error(`${relative(process.cwd(), file)}:${v.line}:${v.column}  ${v.codePoint}  ${v.reason}`);
      }
    }
  }
  if (hits) {
    console.error(`\ncheck:emoji: ${hits} disallowed glyph${hits === 1 ? '' : 's'}. PROBE draws its symbols as pixels.`);
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2).length ? process.argv.slice(2) : ['src']);
