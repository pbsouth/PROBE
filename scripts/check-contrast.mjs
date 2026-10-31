#!/usr/bin/env node
/**
 * Prints WCAG contrast ratios for the palette's text pairs and fails if any is
 * under 4.5:1. Colours come from src/styles/tokens.css and key labels from the
 * tones in src/ui/Button.module.css, so a token change is checked as written.
 * Non-text surfaces (lamps, the glass) are printed for review and never fail.
 * Usage: node scripts/check-contrast.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');

const TEXT_MIN = 4.5;

/** Every plain #rrggbb token in tokens.css, by name. */
function readTokens(css) {
  const tokens = new Map();
  for (const [, name, hex] of css.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)) tokens.set(name, hex);
  return tokens;
}

/** The custom properties set in one CSS rule, with var() wrappers removed. */
function readRule(css, selector) {
  const open = css.indexOf(`${selector} {`);
  if (open < 0) throw new Error(`no rule for ${selector}`);
  const body = css.slice(open, css.indexOf('}', open));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*var\(--([\w-]+)\)/g)].map(([, key, value]) => [key, value]));
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5]
    .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The pairs named in tokens.css, then each key tone at rest, hovered and disabled. */
function textPairs(button) {
  const pairs = [];
  for (const ink of ['ink', 'ink-dim']) {
    for (const ground of ['pad', 'screen', 'void-0', 'void-1', 'void-2', 'void-3']) pairs.push([ink, ground, 'label']);
  }
  for (const lit of ['phos', 'scan', 'warn', 'ok', 'rare']) pairs.push([lit, 'screen', 'lit text']);
  pairs.push(['phos-ink', 'phos', 'phosphor key']);
  for (const tone of ['pad', 'phos', 'warn', 'tip']) {
    const rule = readRule(button, `.${tone}`);
    pairs.push([rule.label, rule.face, `${tone} key at rest`]);
    pairs.push([rule['label-hover'], rule['face-hover'], `${tone} key hover`]);
  }
  const disabled = readRule(button, '.button:disabled');
  pairs.push([disabled.label, disabled.face, 'disabled key']);
  return pairs;
}

/** Non-text pairs worth watching, with the target each one is working towards. */
const surfaces = (panel) => [
  ['screen-hi', 'screen', 'glass lit band', 1.5],
  [readRule(panel, '.sunken').edge, 'pad', 'glass outline', 1.4],
  ['pad-lo', 'pad', 'dead lamp', null],
  ['phos-soft', 'pad', 'dim phos lamp', null],
  ['scan-soft', 'pad', 'dim scan lamp', null],
  ['warn-soft', 'pad', 'dim warn lamp', null],
  ['ok-soft', 'pad', 'dim ok lamp', null],
  ['rare-soft', 'pad', 'dim rare lamp', null],
];

const tokens = readTokens(read('src/styles/tokens.css'));
const color = (name) => {
  const hex = tokens.get(name);
  if (!hex) throw new Error(`tokens.css: --${name} is not a #rrggbb token`);
  return hex;
};
const row = (fore, back, value, note) => `${value.toFixed(2).padStart(6)}:1  ${`${fore} on ${back}`.padEnd(30)} ${note}`;

let failed = 0;
for (const [fore, back, note] of textPairs(read('src/ui/Button.module.css'))) {
  const value = ratio(color(fore), color(back));
  const low = value < TEXT_MIN;
  if (low) failed++;
  console.log(`${low ? 'FAIL' : 'ok  '} ${row(fore, back, value, note)}`);
}
for (const [fore, back, note, target] of surfaces(read('src/ui/Panel.module.css'))) {
  const value = ratio(color(fore), color(back));
  console.log(`info ${row(fore, back, value, target ? `${note} (target ${target}:1)` : note)}`);
}

if (failed) {
  console.error(`${failed} text pair${failed === 1 ? '' : 's'} under ${TEXT_MIN}:1`);
  process.exitCode = 1;
}
