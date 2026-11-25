import { describe, expect, it } from 'vitest';
import { listQuestion, openingProblems, splitAccording } from './according.mjs';

describe('the According to opening', () => {
  it('splits at the first comma', () => {
    expect(splitAccording('According to Box Office Mojo, Nolan films by worldwide gross'))
      .toEqual({ source: 'Box Office Mojo', rest: 'Nolan films by worldwide gross' });
    expect(splitAccording('According to the US Census Bureau, 2020 census, biggest US cities')?.source).toBe('the US Census Bureau');
  });

  it('passes a good opening', () => {
    expect(openingProblems('According to the USDA, how many pounds of beef does an Argentine eat a year?')).toEqual([]);
  });

  it.each([
    ['How many saunas are in Finland?', /must open/],
    ["according to the IMF, Africa's biggest economies", /must open/],
    ['Per Guinness World Records, the tallest wave surfed', /must open/],
    ["According to the IMF Africa's biggest economies", /must open/],
    ['According to NOAA how many legs does a lobster have, claws included?', /must open/],
    ["According to the IMF Africa's biggest economies, by nominal GDP in 2025", /must open/],
    ['According to Wikipedia, the longest rivers', /Wikipedia/],
    [`According to ${'x'.repeat(41)}, something`, /40 characters/],
  ])('flags %s', (q, msg) => {
    expect(openingProblems(q).join(' ')).toMatch(msg);
  });
});

describe('a question in a one-line list', () => {
  it('leads with what is asked and ends with the source', () => {
    expect(listQuestion('According to Box Office Mojo, the top films by worldwide gross')).toBe('The top films by worldwide gross \u00b7 Box Office Mojo');
  });
  it('leaves a question without the opening as it is', () => {
    expect(listQuestion('How many saunas are in Finland?')).toBe('How many saunas are in Finland?');
  });
});
