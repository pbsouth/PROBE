import { describe, expect, it } from 'vitest';
import * as daily from '../../src/data/daily';
import * as estimates from '../../src/data/estimates';
import * as lexicon from '../../src/data/lexicon';
import * as surveys from '../../src/data/surveys';
import * as match from '../../src/game/match';
import * as round from '../../src/game/round';
import * as calendar from '../../src/game/schedule';
import * as scheduler from '../../src/game/scheduler';
import { createStudio, fitSlider } from './studio.mjs';

// The real catalog and rules, with the live site never read.
const game = { load: async () => ({ daily, estimates, lexicon, surveys, match, round, calendar, scheduler }) };
const studio = createStudio({ game, live: async () => ({ ok: false, error: 'offline', dates: {} }), clock: () => new Date('2026-11-27T12:00:00-05:00') });

const olympus = {
  question: 'According to NASA, how tall is Olympus Mons, in meters?', qualifier: 'height above the Mars datum', unit: 'meters',
  answer: 21900, decimals: 0, min: 1000, max: 2000, theme: 'space', difficulty: 'medium', source: 'NASA, Olympus Mons fact sheet', asOf: '2024',
};
const cities1790 = {
  question: 'According to the US Census Bureau, the biggest US cities in 1790', qualifier: 'by population', category: 'city',
  items: [
    { name: 'New York', aliases: ['NYC'] },
    { name: 'Philadelphia', aliases: [] },
    { name: 'Boston', aliases: [] },
    { name: 'Charleston', aliases: [] },
    { name: 'Baltimore', aliases: [] },
  ],
  theme: 'history', difficulty: 'hard', source: 'US Census Bureau, 1790 census', asOf: '1790',
};
const walmart = {
  question: 'According to Walmart, what percent of Americans live within 10 miles of a Walmart?', qualifier: 'share of the US population', unit: 'percent',
  answer: 90, decimals: 0, min: 50, max: 100, theme: 'everyday', difficulty: 'medium', source: 'Walmart, Corporate facts', asOf: '2024',
};

describe('slider ends that fit the rules', () => {
  const fits = (p: { answer: number; decimals: number; min: number; max: number }) => round.scaleProblems(p);

  it('moves broken ends to the nearest round ones that fit, keeping an end that was fine', () => {
    const ends = fitSlider(olympus, round)!;
    expect(fits({ ...olympus, ...ends })).toEqual([]);
    expect(ends.min).toBe(1000);
  });

  it('keeps ends that already fit', () => {
    expect(fitSlider({ ...olympus, min: 1000, max: 150000 }, round)).toEqual({ min: 1000, max: 150000 });
  });

  it('never runs a percent past 100', () => {
    const ends = fitSlider({ ...walmart, answer: 40, min: 1, max: 500 }, round)!;
    expect(ends.max).toBeLessThanOrEqual(100);
    expect(fits({ answer: 40, decimals: 0, ...ends })).toEqual([]);
  });

  it('finds none for a percent too high to sit on the slider', () => {
    expect(fitSlider(walmart, round)).toBeNull();
  });

  it('leaves the ends of every estimate in the catalog as they are', () => {
    for (const e of estimates.ESTIMATES) expect(fitSlider(e, round), `e${e.id}`).toEqual({ min: e.min, max: e.max });
  });

  it('fits every estimate in the catalog again when its ends are broken', async () => {
    for (const e of estimates.ESTIMATES) {
      const broken = { ...e, min: e.answer * 0.9, max: e.answer * 1.1 };
      const ends = fitSlider(broken, round);
      expect(ends, `e${e.id}`).not.toBeNull();
      // The Studio's own check, decimals and slider positions included, finds nothing left to fix.
      const { problems } = await studio.checkIdeaDraft('estimate', { ...broken, ...ends });
      expect(problems.filter((p: string) => p.startsWith('Slider')), `e${e.id}`).toEqual([]);
    }
  });

  it('keeps the low end a number the decimals allow', () => {
    const ends = fitSlider({ answer: 2.5, decimals: 1, unit: 'kilograms', min: 0.01, max: 3 }, round)!;
    expect(ends.min).toBeGreaterThanOrEqual(0.1);
    expect(fits({ answer: 2.5, decimals: 1, ...ends })).toEqual([]);
  });
});

describe('repairing a write-up draft before its check', () => {
  it('sets slider ends that fit, so the draft needs no fix-up run', async () => {
    expect((await studio.checkIdeaDraft('estimate', olympus)).problems.join(' ')).toMatch(/Slider/);
    const { draft, repairs } = await studio.repairIdeaDraft('estimate', olympus);
    expect((await studio.checkIdeaDraft('estimate', draft)).problems).toEqual([]);
    expect(repairs.join(' ')).toMatch(/slider/i);
  });

  it('sets slider ends the writer left out', async () => {
    const { draft, repairs } = await studio.repairIdeaDraft('estimate', { ...olympus, min: undefined, max: undefined });
    expect(repairs).toEqual([`Set the slider to ${round.formatNumber(draft.min)}-${round.formatNumber(draft.max)} so it fits the rules.`]);
    expect((await studio.checkIdeaDraft('estimate', draft)).problems).toEqual([]);
  });

  it('puts back an According to opening the fix-up dropped', async () => {
    const dropped = { ...olympus, question: 'How tall is Olympus Mons, in meters?', max: 150000 };
    const { draft, repairs } = await studio.repairIdeaDraft('estimate', dropped, { earlier: olympus.question });
    expect(draft.question).toBe(olympus.question);
    expect(repairs.join(' ')).toMatch(/According to NASA/);
    expect((await studio.checkIdeaDraft('estimate', draft)).problems).toEqual([]);
  });

  it('names an item as the lexicon does, so New York is not two answers', async () => {
    expect((await studio.checkIdeaDraft('rank', cities1790)).problems.join(' ')).toMatch(/ambiguous/);
    const { draft, repairs } = await studio.repairIdeaDraft('rank', cities1790);
    expect(draft.items[0]).toMatchObject({ name: 'New York City', aliases: expect.arrayContaining(['New York', 'NYC']) });
    expect(repairs.join(' ')).toMatch(/New York City/);
    expect((await studio.checkIdeaDraft('rank', draft)).problems).toEqual([]);
  });

  it('never renames an item just because one of its aliases matches a different lexicon entry', async () => {
    const hockey = {
      question: 'According to a league almanac, the clubs with the most titles as of 2025',
      qualifier: 'championships won',
      category: 'team',
      items: [
        { name: 'Montreal Canadiens', aliases: ['Canadiens', 'Montreal'] },
        { name: 'Toronto Maple Leafs', aliases: ['Maple Leafs', 'Toronto'] },
        { name: 'Detroit Red Wings', aliases: ['Red Wings', 'Detroit'] },
        { name: 'Boston Bruins', aliases: ['Bruins', 'Boston'] },
        { name: 'Chicago Blackhawks', aliases: ['Blackhawks', 'Hawks', 'Chicago'] },
      ],
      theme: 'sports', difficulty: 'easy', source: 'League Almanac, Titles (2025)', asOf: '2025',
    };
    const { draft, repairs } = await studio.repairIdeaDraft('rank', hockey);
    expect(draft.items.map((i: { name: string }) => i.name)).toEqual([
      'Montreal Canadiens', 'Toronto Maple Leafs', 'Detroit Red Wings', 'Boston Bruins', 'Chicago Blackhawks',
    ]);
    expect(repairs).toEqual([]);
  });

  it('marks two of the five alike when their spellings are a typo apart', async () => {
    const africa = { ...cities1790, question: "According to the IMF, Africa's biggest economies by nominal GDP in 2025", category: 'country', items: ['South Africa', 'Egypt', 'Algeria', 'Nigeria', 'Morocco'].map((name) => ({ name, aliases: [] })) };
    expect((await studio.checkIdeaDraft('rank', africa)).problems.join(' ')).toMatch(/within 2 edits/);
    const { draft, repairs } = await studio.repairIdeaDraft('rank', africa);
    expect(draft.items[2]).toMatchObject({ name: 'Algeria', alike: ['Nigeria'] });
    expect(draft.items[3]).toMatchObject({ name: 'Nigeria', alike: ['Algeria'] });
    expect(repairs.join(' ')).toMatch(/Algeria and Nigeria/);
    expect((await studio.checkIdeaDraft('rank', draft)).problems).toEqual([]);
  });

  it('reads a category the way the lexicon spells it, and leaves one it has no pool for', async () => {
    expect((await studio.repairIdeaDraft('rank', { ...cities1790, category: 'Cities' })).draft.category).toBe('city');
    expect((await studio.repairIdeaDraft('rank', { ...cities1790, category: 'US states' })).draft.category).toBe('us-state');
    expect((await studio.repairIdeaDraft('rank', { ...cities1790, category: 'airport' })).draft.category).toBe('airport');
  });

  it('changes nothing in a draft that is already fine', async () => {
    const fine = { ...olympus, max: 150000 };
    expect(await studio.repairIdeaDraft('estimate', fine)).toEqual({ draft: fine, repairs: [] });
  });
});

describe('what a write-up check tells the fix-up', () => {
  it('asks for the missing fifth item, once, from the same source', async () => {
    const four = { ...cities1790, items: cities1790.items.slice(0, 4) };
    const { problems, advice } = await studio.checkIdeaDraft('rank', four);
    expect(problems.filter((p: string) => /five/.test(p))).toEqual(['The list has 4 items; a rank prompt needs exactly five.']);
    expect(advice.join(' ')).toMatch(/#5/);
  });

  it('asks for the top five of a longer list, or a give-up on a tie', async () => {
    const six = { ...cities1790, items: [...cities1790.items, { name: 'Salem', aliases: [] }] };
    const { problems, advice } = await studio.checkIdeaDraft('rank', six);
    expect(problems).toContain('The list has 6 items; a rank prompt needs exactly five.');
    expect(advice.join(' ')).toMatch(/top five.*tie/);
  });

  it('says what to ask instead when a percent is too high for the slider', async () => {
    const { problems, advice } = await studio.checkIdeaDraft('estimate', walmart);
    expect(problems.join(' ')).toMatch(/too high for the slider/);
    expect(advice.join(' ')).toMatch(/do not.*10 percent/);
  });

  it('names the cited source when the question has no opening', async () => {
    const { advice } = await studio.checkIdeaDraft('estimate', { ...olympus, question: 'How tall is Olympus Mons, in meters?', max: 150000 });
    expect(advice.join(' ')).toMatch(/Start the question "According to NASA, "/);
  });

  it('says how much room the opening leaves when the question is too long', async () => {
    const long = { ...cities1790, question: `According to the US Census Bureau, the biggest cities in the United States in 1790 by people` };
    const { advice } = await studio.checkIdeaDraft('rank', long);
    expect(advice.join(' ')).toMatch(/Keep "According to the US Census Bureau, " and cut the rest to 45 characters or fewer/);
  });
});
