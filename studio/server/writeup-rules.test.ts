import { describe, expect, it } from 'vitest';
import * as daily from '../../src/data/daily';
import * as estimates from '../../src/data/estimates';
import * as lexicon from '../../src/data/lexicon';
import * as surveys from '../../src/data/surveys';
import * as match from '../../src/game/match';
import * as round from '../../src/game/round';
import * as calendar from '../../src/game/schedule';
import * as scheduler from '../../src/game/scheduler';
import { createLock, writeUp } from '../../scripts/writeup.mjs';
import { failureGroup } from '../app/failures';
import { createStudio } from './studio.mjs';

/**
 * The write-up's rule cases, each from a real failed write-up, run through
 * the Studio's own checks and repairs. Claude, the save, the fact check and
 * the idea file are faked, so nothing here costs a run or writes a file.
 */
const game = { load: async () => ({ daily, estimates, lexicon, surveys, match, round, calendar, scheduler }) };
const real = createStudio({ game, live: async () => ({ ok: false, error: 'offline', dates: {} }), clock: () => new Date('2026-11-27T12:00:00-05:00') });

type Draft = { ok: boolean; why: string; kind: 'rank' | 'estimate'; prompt: Record<string, any>; nearMisses: string[]; sources: string[] };

function harness(kind: 'rank' | 'estimate', answers: Draft[]) {
  const lines: string[] = [];
  const failures: Record<string, unknown>[] = [];
  const briefs: string[] = [];
  const saves: Record<string, any>[] = [];
  let checks = 0;
  const studio = {
    checkIdeaDraft: real.checkIdeaDraft,
    repairIdeaDraft: real.repairIdeaDraft,
    createFromIdea: async (_id: string, k: string, prompt: Record<string, any>) => {
      // The real save would run the same checks; here it only records what would be written.
      const { problems } = await real.checkIdeaDraft(k, prompt);
      if (problems.length) throw Object.assign(new Error(`Not saved: ${problems.join(' ')}`), { problems });
      saves.push(prompt);
      return { ref: k === 'rank' ? 'r999' : 'e999' };
    },
  };
  const withSaved = async () => {
    const saved = { id: 999, ...saves.at(-1) };
    return {
      daily, round,
      surveys: { SURVEYS: kind === 'rank' ? [...surveys.SURVEYS, saved] : surveys.SURVEYS },
      estimates: { ESTIMATES: kind === 'estimate' ? [...estimates.ESTIMATES, saved] : estimates.ESTIMATES },
    };
  };
  const queue = [...answers];
  const idea = { id: 'i1', kind, q: 'An idea', status: 'keep' };
  const run = () => writeUp({
    idea, studio, game: { load: withSaved }, lock: createLock(), log: (l: string) => lines.push(l),
    ask: async (brief: string) => { briefs.push(brief); return queue.shift(); },
    check: async () => { checks += 1; return { verdict: 'pass', summary: 'Matches.', sources: [] }; },
    record: () => {},
    recordFailure: (_id: string, fields: Record<string, unknown>) => failures.push(fields),
    recordRun: () => {},
  });
  return { run, lines, failures, briefs, saves, checks: () => checks };
}

const rank = (prompt: Record<string, any>): Draft => ({ ok: true, why: '', kind: 'rank', prompt, nearMisses: [], sources: [] });
const estimate = (prompt: Record<string, any>): Draft => ({ ok: true, why: '', kind: 'estimate', prompt, nearMisses: [], sources: [] });
const items = (...names: string[]) => names.map((name) => ({ name, aliases: [] }));

const billionaires = {
  question: 'According to Forbes, the cities that are home to the most billionaires in 2025, most first',
  qualifier: 'billionaire residents', category: 'city', items: items('New York City', 'Moscow', 'Hong Kong', 'London', 'Beijing'),
  theme: 'culture', difficulty: 'medium', source: "Forbes, World's Billionaires List 2025", asOf: '2025',
};
const wadlow = {
  question: 'How tall was Robert Wadlow, the tallest person ever measured, in inches?', qualifier: 'height in 1940', unit: 'inches',
  answer: 107.1, decimals: 1, min: 40, max: 400, theme: 'records', difficulty: 'medium', source: 'Guinness World Records, Tallest man ever', asOf: '1940',
};
const africa = {
  question: "According to the IMF, Africa's biggest economies by nominal GDP in 2025", qualifier: 'nominal GDP, US dollars',
  category: 'country', items: items('South Africa', 'Egypt', 'Algeria', 'Nigeria'),
  theme: 'geography', difficulty: 'hard', source: 'IMF, World Economic Outlook (October 2025)', asOf: '2025',
};
const airports = {
  question: 'According to ACI-NA, the busiest US airports by passengers in 2024', qualifier: 'total passengers',
  category: 'airport', items: items('Atlanta', 'Dallas/Fort Worth', 'Denver', "Chicago O'Hare", 'Los Angeles'),
  theme: 'everyday', difficulty: 'medium', source: 'Airports Council International - North America, 2024 traffic', asOf: '2024',
};
const cities1790 = {
  question: 'According to the US Census Bureau, the biggest US cities in 1790', qualifier: 'by population', category: 'city',
  items: [{ name: 'New York', aliases: ['NYC'] }, ...items('Philadelphia', 'Boston', 'Charleston', 'Baltimore')],
  theme: 'history', difficulty: 'hard', source: 'US Census Bureau, 1790 census', asOf: '1790',
};
const walmart = {
  question: 'According to Walmart, what percent of Americans live within 10 miles of a Walmart?', qualifier: 'share of the US population',
  unit: 'percent', answer: 90, decimals: 0, min: 50, max: 100, theme: 'everyday', difficulty: 'medium', source: 'Walmart, Corporate facts', asOf: '2024',
};

describe('a write-up fixes rule errors instead of failing the idea', () => {
  it('puts back the opening a fix-up dropped while shortening the question', async () => {
    const short = { ...billionaires, question: 'Cities home to the most billionaires in 2025, most first' };
    const h = harness('rank', [rank(billionaires), rank(short)]);
    expect(await h.run()).toBe(true);
    expect(h.briefs).toHaveLength(2);
    expect(h.briefs[1]).toMatch(/Keep "According to Forbes, " and cut the rest to 59 characters or fewer/);
    expect(h.saves[0]!.question).toBe('According to Forbes, cities home to the most billionaires in 2025, most first');
  });

  it('asks the fix-up for the opening the citation names when the writer left it out', async () => {
    const opened = { ...wadlow, question: 'According to Guinness World Records, how tall was Robert Wadlow, in inches?' };
    const h = harness('estimate', [estimate(wadlow), estimate(opened)]);
    expect(await h.run()).toBe(true);
    expect(h.briefs[1]).toMatch(/Start the question "According to Guinness World Records, "/);
    expect(h.saves[0]!.question).toBe(opened.question);
  });

  it('asks the fix-up for the fifth item of a list of four', async () => {
    const five = { ...africa, items: items('South Africa', 'Egypt', 'Algeria', 'Nigeria', 'Morocco') };
    const h = harness('rank', [rank(africa), rank(five)]);
    expect(await h.run()).toBe(true);
    expect(h.briefs[1]).toMatch(/The list has 4 items; a rank prompt needs exactly five/);
    expect(h.briefs[1]).toMatch(/ranked #5 in the same source/);
    expect(h.saves[0]!.items).toHaveLength(5);
    // Algeria and Nigeria are two edits apart, so the Studio marks them alike rather than paying for another fix-up.
    expect(h.briefs).toHaveLength(2);
    expect(h.saves[0]!.items.find((i: { name: string }) => i.name === 'Algeria').alike).toEqual(['Nigeria']);
  });

  it('names an item as the lexicon does, with no fix-up run', async () => {
    const h = harness('rank', [rank(cities1790)]);
    expect(await h.run()).toBe(true);
    expect(h.briefs).toHaveLength(1);
    expect(h.saves[0]!.items[0].name).toBe('New York City');
    expect(h.lines.join('\n')).toMatch(/REPAIRED .*New York City/);
  });

  it('sets slider ends that fit, with no fix-up run', async () => {
    const h = harness('estimate', [estimate({ ...wadlow, question: 'According to Guinness World Records, how tall was Robert Wadlow, in inches?', min: 100, max: 120 })]);
    expect(await h.run()).toBe(true);
    expect(h.briefs).toHaveLength(1);
    expect(round.scaleProblems(h.saves[0] as never)).toEqual([]);
  });

  it('asks for the other share when a percent is too high for the slider', async () => {
    const other = { ...walmart, question: 'According to Walmart, what percent of Americans do not live within 10 miles of a Walmart?', answer: 10 };
    const h = harness('estimate', [estimate(walmart), estimate(other)]);
    expect(await h.run()).toBe(true);
    expect(h.briefs[1]).toMatch(/too high for the slider/);
    expect(h.briefs[1]).toMatch(/which is 10 percent/);
    expect(h.saves[0]).toMatchObject({ answer: 10, max: 100 });
  });

  it('fails at once, in plain words, when no answer category fits, before a fix-up or fact check', async () => {
    const h = harness('rank', [rank(airports)]);
    expect(await h.run()).toBe(false);
    expect(h.briefs).toHaveLength(1);
    expect(h.checks()).toBe(0);
    const why = String(h.failures[0]!.failed);
    expect(why).toMatch(/^No answer category fits/);
    expect(why).toMatch(/"airport"/);
    expect(why).toMatch(/Atlanta/);
    expect(failureGroup(why)).toBe('rule');
  });

  it('tries one more fix when a fix-up trades one problem for another', async () => {
    const tooLong = { ...billionaires };
    const noSource = { ...billionaires, question: 'According to Forbes, cities home to the most billionaires in 2025', source: '' };
    const fixed = { ...billionaires, question: 'According to Forbes, cities home to the most billionaires in 2025' };
    const h = harness('rank', [rank(tooLong), rank(noSource), rank(fixed)]);
    expect(await h.run()).toBe(true);
    expect(h.briefs).toHaveLength(3);
  });

  it('gives up when a fix-up leaves the same problems', async () => {
    const h = harness('rank', [rank(africa), rank(africa)]);
    expect(await h.run()).toBe(false);
    expect(h.briefs).toHaveLength(2);
    expect(String(h.failures[0]!.failed)).toMatch(/The list has 4 items/);
  });
});
