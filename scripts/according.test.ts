import { describe, expect, it } from 'vitest';
import { listQuestion, openingProblems, repairOpening, splitAccording } from './according.mjs';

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

  it('reads the WHO as a source, not the word "who"', () => {
    expect(openingProblems('According to the WHO, how many people get malaria a year?')).toEqual([]);
    expect(openingProblems('According to NOAA who keeps lobster records, how many legs?').join(' ')).toMatch(/must open/);
  });
});

describe('putting the opening right without a Claude run', () => {
  const earlier = 'According to Forbes, cities home to the most billionaires in 2025, most first';

  it('leaves a good opening as it is', () => {
    expect(repairOpening(earlier, { citation: 'Forbes, World Billionaires List 2025' })).toBe(earlier);
  });

  it('puts back an opening a fix-up dropped, in the case it had', () => {
    expect(repairOpening('Cities home to the most billionaires in 2025', { earlier })).toBe('According to Forbes, cities home to the most billionaires in 2025');
    expect(repairOpening('Christopher Nolan films by worldwide gross', { earlier: 'According to Box Office Mojo, Christopher Nolan films' })).toBe('According to Box Office Mojo, Christopher Nolan films by worldwide gross');
  });

  it('takes the case a word had anywhere in the earlier question', () => {
    expect(repairOpening('Cities home to the most billionaires in 2025', { earlier: 'According to Forbes, the cities that are home to the most billionaires' }))
      .toBe('According to Forbes, cities home to the most billionaires in 2025');
    expect(repairOpening('Nolan films by worldwide gross', { earlier: 'According to Box Office Mojo, the films of Christopher Nolan' }))
      .toBe('According to Box Office Mojo, Nolan films by worldwide gross');
  });

  it('adds the missing comma after the source', () => {
    expect(repairOpening("According to the IMF Africa's biggest economies", { citation: 'IMF, World Economic Outlook (October 2025)' })).toBe("According to the IMF, Africa's biggest economies");
    expect(repairOpening('According to NOAA how many legs does a lobster have, claws included?', { citation: 'NOAA Fisheries' })).toBeNull();
  });

  it('turns Per and a trailing according to into the opening', () => {
    expect(repairOpening('Per Guinness World Records, the tallest wave ever surfed', {})).toBe('According to Guinness World Records, the tallest wave ever surfed');
    expect(repairOpening('How tall was Robert Wadlow, in inches, according to Guinness World Records?', {})).toBe('According to Guinness World Records, how tall was Robert Wadlow, in inches?');
    expect(repairOpening("according to the IMF, Africa's biggest economies", {})).toBe("According to the IMF, Africa's biggest economies");
  });

  it('lowercases a first word only when it is plainly not a name', () => {
    const nfl = 'According to the NFL, the teams with the most Super Bowl wins';
    expect(repairOpening('Biggest teams by Super Bowl wins', { earlier: nfl })).toBe('According to the NFL, biggest teams by Super Bowl wins');
    expect(repairOpening('NFL teams with the most Super Bowl wins', { earlier: nfl })).toBe('According to the NFL, NFL teams with the most Super Bowl wins');
    expect(repairOpening('Tom Brady and the most Super Bowl wins', { earlier: nfl })).toBe('According to the NFL, Tom Brady and the most Super Bowl wins');
    expect(repairOpening("Africa's biggest economies", { earlier: 'According to the IMF, the biggest economies in Africa' })).toBeNull();
  });

  it('leaves a first word that may open a name to the fix-up, and lowercases it when a plain word follows', () => {
    expect(repairOpening("Per the US Census Bureau, West Virginia's biggest cities by population", {})).toBeNull();
    expect(repairOpening("Per Box Office Mojo, Top Gun's highest-grossing markets", {})).toBeNull();
    expect(repairOpening("Per Forbes, Best Buy's biggest markets", {})).toBeNull();
    expect(repairOpening("Per the Nobel Foundation, Ernest Hemingway's novels by year", {})).toBeNull();
    expect(repairOpening("West Virginia's biggest cities by population, according to the US Census Bureau", {})).toBeNull();
    expect(repairOpening('Per FIFA, Most World Cup wins by country', {})).toBe('According to FIFA, most World Cup wins by country');
    expect(repairOpening('Per the NFL, Biggest teams by Super Bowl wins', {})).toBe('According to the NFL, biggest teams by Super Bowl wins');
    expect(repairOpening('Per the US Census Bureau, Largest US cities by population', {})).toBe('According to the US Census Bureau, largest US cities by population');
    expect(repairOpening('Per Box Office Mojo, Top films by worldwide gross', {})).toBe('According to Box Office Mojo, top films by worldwide gross');
  });

  it('leaves a missing opening to the fix-up when no earlier draft had one, so the citation never writes it', () => {
    expect(repairOpening('How tall was Robert Wadlow, in inches?', { citation: 'Guinness World Records, Tallest man ever (2024)' })).toBeNull();
    expect(repairOpening('How tall was Robert Wadlow?', {})).toBeNull();
    expect(repairOpening('How tall was Robert Wadlow?', { earlier: 'According to Wikipedia, how tall was Robert Wadlow?' })).toBeNull();
    expect(repairOpening('Per Wikipedia, the tallest wave ever surfed', {})).toBeNull();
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
