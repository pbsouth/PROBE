import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ESTIMATES } from '../src/data/estimates';
import { SURVEYS } from '../src/data/surveys';
import { ESTIMATES as OLD, SURVEYS as OLD_SURVEYS } from '../src/test/fixtures';
import { FILES, findEntry, number, quote, serialize, withLexiconNames, withPrompt } from './catalog.mjs';

// The catalogs are plain object literals, so a serialized entry reads back as JavaScript.
const evaluate = (block: string) => new Function(`return ${block.trim().replace(/,$/, '')}`)();

describe('catalog writer', () => {
  it('writes every rank prompt back to the same object', () => {
    for (const s of SURVEYS) expect(evaluate(serialize('rank', s))).toEqual(s);
  });

  it('writes every estimate back to the same object', () => {
    for (const e of ESTIMATES) expect(evaluate(serialize('estimate', e))).toEqual(e);
  });

  it('writes made-up prompts back to the same objects, whatever the catalog holds', () => {
    for (const s of OLD_SURVEYS) expect(evaluate(serialize('rank', s))).toEqual(s);
    for (const e of OLD) expect(evaluate(serialize('estimate', e))).toEqual(e);
  });

  it('matches the file byte for byte for almost every entry', () => {
    const text = readFileSync(FILES.rank, 'utf8');
    const same = SURVEYS.filter((s) => {
      const at = findEntry(text, s.id)!;
      return text.slice(at.start, at.end) === serialize('rank', s);
    });
    // Counted as misses, so a catalog with no rank prompt passes.
    expect(SURVEYS.length - same.length).toBeLessThan(SURVEYS.length * 0.05 || 1);
  });

  it('replaces one entry and leaves every other line alone', () => {
    const text = withPrompt(readFileSync(FILES.estimate, 'utf8'), 'estimate', OLD[1]!);
    const edited = { ...OLD[1]!, question: 'How heavy is a blue whale, at most?' };
    const next = withPrompt(text, 'estimate', edited);
    const before = text.split('\n');
    const after = next.split('\n');
    expect(after).toHaveLength(before.length);
    expect(after.filter((line, i) => line !== before[i])).toEqual(["    question: 'How heavy is a blue whale, at most?',"]);
  });

  it('adds a new entry just before the closing bracket', () => {
    const text = readFileSync(FILES.estimate, 'utf8');
    const fresh = { ...OLD[0]!, id: 9999 };
    const next = withPrompt(text, 'estimate', fresh);
    expect(next.startsWith(text.slice(0, text.lastIndexOf('\n];')))).toBe(true);
    expect(next.endsWith(`    asOf: '${fresh.asOf}',\n  },\n];\n`)).toBe(true);
    expect(findEntry(next, 9999)).not.toBeNull();
  });

  it('refuses an entry with no closing line instead of writing over the file', () => {
    const text = `export const X = [\n${serialize('estimate', { ...OLD[0]!, id: 9998 })}${serialize('estimate', { ...OLD[1]!, id: 9999 }).replace(/  \},\n$/, '  }\n')}];\n`;
    expect(findEntry(text, 9998)).not.toBeNull();
    expect(() => findEntry(text, 9999)).toThrow(/no closing/);
    expect(() => withPrompt(text, 'estimate', { ...OLD[1]!, id: 9999 })).toThrow(/no closing/);
  });

  it('quotes and groups like the catalogs do', () => {
    expect(quote('Nile')).toBe("'Nile'");
    expect(quote("Domino's")).toBe('"Domino\'s"');
    expect(quote(`Say "it's"`)).toBe(`'Say "it\\'s"'`);
    expect([number(20), number(3000), number(10_000), number(171.3), number(1_234_567.5)]).toEqual(['20', '3_000', '10_000', '171.3', '1_234_567.5']);
  });

  it('adds names to the pool a category maps to', () => {
    const text = readFileSync(FILES.lexicon, 'utf8');
    const next = withLexiconNames(text, 'us-state', ['Jefferson']);
    const pool = next.slice(next.indexOf('const US_STATES'), next.indexOf('\n];', next.indexOf('const US_STATES')));
    expect(pool.endsWith("  e('Jefferson'),")).toBe(true);
    expect(next.length - text.length).toBe("\n  e('Jefferson'),".length);
    expect(() => withLexiconNames(text, 'ocean', ['Atlantic'])).toThrow(/no pool/);
  });
});
