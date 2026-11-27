import { describe, expect, it } from 'vitest';
import { failureGroup, plainFailure } from './failures';

/** Reasons as the write-ups gave them (archive/ideas.jsonl, 2026-11-26), shortened. */
const NO_SETTLED_ANSWER = [
  'No source settles a single price: the 2009 Wired report has an iStockphoto spokeswoman saying $10 to $15.',
  'Sources disagree on the savings (Wikipedia, citing the NYT, and Forbes say $40,000 a year).',
  'No stable primary source gives one yearly zipper count for YKK.',
  'Twitter never disclosed what it paid for Vine, and the roughly $30 million figure appears only as a secondhand estimate.',
  "Spotify publishes no official per-stream rate and says it doesn't pay per stream.",
  "Duke and Indiana are tied for fifth with 5 men's NCAA titles each, so no clean top five exists.",
  "Medscape's own report is paywalled, and the trade-press summaries disagree on the order of places 2 to 5.",
];
const BROKE_A_RULE = [
  'The question must open "According to <source>, ".',
  'must have exactly five items A rank prompt needs exactly five items, not 4.',
  'The facts are settled (ACI-NA 2024 top five), but none of the allowed categories fits airports, so add an airport category.',
  '"New York" should match New York but matched {"kind":"ambiguous","names":["New York","New York City"]}',
  "The only figure found is Walmart's own claim of about 90%, and a percent answer that high cannot sit 20-80% along a log slider capped at 100, so it can't fit the estimate rules.",
];

describe('failureGroup', () => {
  it('puts reasons where no source settles the answer together', () => {
    for (const reason of NO_SETTLED_ANSWER) expect(failureGroup(reason), reason).toBe('source');
  });

  it('puts broken format rules together', () => {
    for (const reason of BROKE_A_RULE) expect(failureGroup(reason), reason).toBe('rule');
  });

  it('leaves anything else as other', () => {
    expect(failureGroup('Two fixes are applied. (1) The SNES item is renamed "Super Nintendo" so it merges with the console lexicon entry.')).toBe('other');
  });
});

describe('plainFailure', () => {
  it('turns a lexicon clash into words', () => {
    expect(plainFailure('"NYC" should match New York but matched {"kind":"ambiguous","names":["New York","New York City"]}'))
      .toBe('"NYC" should match New York but matched more than one answer ("New York" or "New York City")');
  });

  it('leaves a plain reason alone', () => {
    expect(plainFailure('No source settles it.')).toBe('No source settles it.');
  });
});
