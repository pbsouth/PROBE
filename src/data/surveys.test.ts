import { describe, expect, it } from 'vitest';
import { validateSurveys } from '../../scripts/validate-surveys.mjs';
import * as match from '../game/match';
import type { Survey } from '../game/types';
import { LEXICON } from './lexicon';
import { SURVEYS as OLD } from '../test/fixtures';
import { SURVEYS } from './surveys';

const validate = (surveys: readonly Survey[]) => validateSurveys({ surveys, lexicon: LEXICON, ...match });

describe('the survey lineup', () => {
  it('passes the validator', () => {
    expect(validate(SURVEYS)).toEqual([]);
  });

  it('has unique ids', () => {
    expect(new Set(SURVEYS.map((s) => s.id)).size).toBe(SURVEYS.length);
  });
});

describe('the validator catches', () => {
  const good = OLD[0] as Survey; // Russia, China, United States, Canada, Brazil
  const items = good.items;

  it('allows an 80-character question with its According to opening', () => {
    const question = 'According to the CIA World Factbook, the biggest countries by land area, in km2.';
    expect(question.length).toBe(80);
    expect(validate([{ ...good, question }]).join('\n')).not.toMatch(/question must be/);
  });

  it.each<[string, Partial<Survey>, RegExp]>([
    ['a long question', { question: `According to the CIA World Factbook, ${'x'.repeat(45)}` }, /question must be/],
    ['a non-ASCII question', { question: 'Biggest países' }, /printable ASCII/],
    ['a long qualifier', { qualifier: 'by a qualifier that goes on far too long for the pad' }, /qualifier/],
    ['a missing source', { source: undefined }, /missing source/],
    ['a missing date', { asOf: undefined }, /missing asOf/],
    ['four items', { items: items.slice(0, 4) as unknown as Survey['items'] }, /exactly five/],
    ['an unknown category', { category: 'ocean' }, /no lexicon pool/],
    [
      'two items answering to the same spelling',
      { items: [items[0], { ...items[1], aliases: ['Russia'] }, items[2], items[3], items[4]] as unknown as Survey['items'] },
      /both answer to/,
    ],
    [
      'an alias a typo away from another item',
      { items: [items[0], { ...items[1], aliases: ['Rusia'] }, items[2], items[3], items[4]] as unknown as Survey['items'] },
      /within \d edits/,
    ],
    [
      'an alias that matches something else',
      { items: [{ ...items[0], aliases: ['Austria'] }, items[1], items[2], items[3], items[4]] as unknown as Survey['items'] },
      /should match Russia/,
    ],
  ])('%s', (_name, change, message) => {
    const problems = validate([{ ...good, ...change }]);
    expect(problems.join('\n')).toMatch(message);
  });

  it('a close pair only when it is not marked alike', () => {
    const continents = OLD.find((x) => x.id === 43) as Survey;
    expect(validate([continents])).toEqual([]);
    const unmarked = continents.items.map(({ alike: _alike, ...item }) => item) as unknown as Survey['items'];
    expect(validate([{ ...continents, items: unmarked }]).join('\n')).toMatch(/northamerica.*within \d edits.*southamerica|southamerica.*within \d edits.*northamerica/);
  });

  it('a duplicate id, and one name meaning two kinds of thing', () => {
    const river = OLD.find((s) => s.category === 'river') as Survey;
    const clash: Survey = { ...river, id: good.id, items: [{ name: 'Russia', aliases: [] }, ...river.items.slice(1)] as unknown as Survey['items'] };
    const text = validate([good, clash]).join('\n');
    expect(text).toMatch(/duplicate id/);
    expect(text).toMatch(/"Russia" is a river here but a country elsewhere/);
  });
});
