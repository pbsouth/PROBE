import { describe, expect, it } from 'vitest';
import { ESTIMATES } from '../data/estimates';
import { LEXICON } from '../data/lexicon';
import { SURVEYS } from '../data/surveys';
import { createGame, guess, selectRank } from './engine';
import { mulberry32, pickDistinct, shuffle } from './random';
import {
  bestEstimate,
  bestRank,
  buildRound,
  closeness,
  estimateResult,
  formatNumber,
  niceNumber,
  readEstimate,
  roundTo,
  scaleProblems,
  sliderPosition,
  sliderValue,
  estimateScore,
  parseEstimate,
  rankResult,
  rankScore,
  ratio,
  roundTotal,
  secondsFor,
  ROUND_MAX,
  type PromptResult,
} from './round';
import type { Estimate, Rank, Survey } from './types';

describe('estimateScore: 1000 * exp(-|log10(guess/actual)| / 0.35)', () => {
  it.each([
    // guess   actual  points  (checkpoints from the brief, actual 100)
    [100, 100, 1000],
    [98, 100, 975],
    [85, 100, 817],
    [50, 100, 423],
    [10, 100, 57],
    [1, 100, 3],
    // the same curve at every magnitude
    [98_000, 100_000, 975],
    [0.5, 1, 423],
    // too big costs what too small costs
    [200, 100, 423],
  ])('%d for %d scores %d', (g, a, points) => {
    expect(estimateScore(g, a)).toBe(points);
  });

  it.each<[number | null, string]>([
    [null, 'nothing submitted'],
    [0, 'zero'],
    [-5, 'negative'],
  ])('scores 0 for %s (%s)', (g) => {
    expect(estimateScore(g, 100)).toBe(0);
  });

  it('never leaves 0-1000', () => {
    for (const g of [1e-9, 1e-3, 1, 1e3, 1e9]) {
      const p = estimateScore(g, 100);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1000);
    }
  });
});

describe('closeness: one ratio, two ways of saying it', () => {
  it.each([
    [100, 100, 'Exact'],
    [100.4, 100, 'Under 1% off'],
    [104, 100, '4% off'],
    [96, 100, '4% off'],
    [110, 100, '10% off'], //   1.1 exactly is still a percentage
    [111, 100, '1.1x off'], //  just past it is a ratio
    [230, 100, '2.3x off'],
    [43.5, 100, '2.3x off'], // larger over smaller, whichever way round
    [1, 88, '88x off'], // far off reads as a whole number
    [9.96, 1, '10x off'],
    [2_000_000, 1, '2,000,000x off'],
    [null, 100, 'No estimate'],
    [0, 100, 'No estimate'],
  ])('%s for %d says %j', (g, a, text) => {
    expect(closeness(g, a)).toBe(text);
  });

  it('measures the ratio larger over smaller', () => {
    expect(ratio(50, 100)).toBe(2);
    expect(ratio(200, 100)).toBe(2);
    expect(ratio(-1, 100)).toBeNull();
  });
});

describe('parseEstimate: plain digits, commas, one point', () => {
  it.each([
    ['714', 714],
    [' 12,383 ', 12_383],
    ['1,391,400', 1_391_400],
    ['123.8', 123.8],
    ['.5', 0.5],
    ['12.', 12],
    ['0', 0],
    ['', null],
    ['   ', null],
    ['-5', null],
    ['1.2.3', null],
    ['12k', null],
    ['3e8', null],
    ['abc', null],
  ])('%j reads as %s', (text, value) => {
    expect(parseEstimate(text)).toBe(value);
  });
});

describe('rankScore', () => {
  it('pays 200 per locked slot, whatever the strikes', () => {
    const survey = SURVEYS[0] as Survey; // Russia, China, United States, Canada, Brazil
    const play = (script: Array<[Rank, string]>) =>
      script.reduce((s, [rank, text]) => guess(selectRank(s, rank), survey, text, LEXICON).state, createGame(survey));
    expect(rankScore(createGame(survey))).toBe(0);
    const twoLocksTwoStrikes = play([
      [1, 'Russia'],
      [2, 'Peru'],
      [2, 'Canada'],
      [2, 'China'],
    ]);
    expect(twoLocksTwoStrikes.strikes).toHaveLength(2);
    expect(rankScore(twoLocksTwoStrikes)).toBe(400);
    const all = play([
      [1, 'Russia'],
      [2, 'China'],
      [3, 'USA'],
      [4, 'Canada'],
      [5, 'Brazil'],
    ]);
    expect(rankScore(all)).toBe(1000);
    expect(rankResult(survey, all, 'complete')).toMatchObject({ points: 1000, locked: 5, ended: 'complete' });
  });
});

describe('buildRound', () => {
  it('always has three different surveys and four different estimates', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const round = buildRound(seed, SURVEYS, ESTIMATES);
      expect(round).toHaveLength(7);
      const ranks = round.flatMap((p) => (p.kind === 'rank' ? [p.survey.id] : []));
      const ests = round.flatMap((p) => (p.kind === 'estimate' ? [p.estimate.id] : []));
      expect(ranks).toHaveLength(3);
      expect(ests).toHaveLength(4);
      expect(new Set(ranks).size).toBe(3);
      expect(new Set(ests).size).toBe(4);
    }
  });

  it('is the same for the same seed and varies between seeds', () => {
    const key = (seed: number) =>
      buildRound(seed, SURVEYS, ESTIMATES)
        .map((p) => (p.kind === 'rank' ? `r${p.survey.id}` : `e${p.estimate.id}`))
        .join(',');
    expect(key(42)).toBe(key(42));
    const orders = new Set(Array.from({ length: 50 }, (_, i) => key(i)));
    expect(orders.size).toBeGreaterThan(40);
    // The kinds are mixed, not always rank-first.
    const firstKinds = new Set(Array.from({ length: 50 }, (_, i) => buildRound(i, SURVEYS, ESTIMATES)[0]?.kind));
    expect(firstKinds).toEqual(new Set(['rank', 'estimate']));
  });

  it('refuses a pool too small for a round', () => {
    expect(() => buildRound(1, SURVEYS.slice(0, 2), ESTIMATES)).toThrow(/wanted 3/);
  });

  it('gives rank 60 seconds and estimate 30', () => {
    expect([secondsFor('rank'), secondsFor('estimate')]).toEqual([60, 30]);
  });
});

describe('round summary', () => {
  const est = (id: number, answer: number, g: number | null) =>
    estimateResult({ id, answer } as Estimate, g);
  const rank = (locked: number): PromptResult => ({
    kind: 'rank',
    surveyId: locked,
    points: locked * 200,
    locked,
    slots: [],
    ended: 'time',
  });

  it('totals out of 7000 and picks the best of each kind', () => {
    const results = [rank(2), est(1, 100, 50), est(2, 100, 98), rank(4), est(3, 100, null), rank(4), est(4, 100, 300)];
    expect(roundTotal(results)).toBe(400 + 423 + 975 + 800 + 0 + 800 + estimateScore(300, 100));
    expect(ROUND_MAX).toBe(7000);
    expect(bestEstimate(results)).toBe(2);
    expect(bestRank(results)).toBe(3); // first of the two fours
  });

  it('has no best when nothing qualifies', () => {
    expect(bestEstimate([est(1, 100, null)])).toBeNull();
    expect(bestRank([est(1, 100, 5)])).toBeNull();
  });
});

describe('the estimate slider: a log scale between min and max', () => {
  it('maps the ends and the middle', () => {
    expect(sliderValue(0, 10, 100_000)).toBeCloseTo(10);
    expect(sliderValue(1, 10, 100_000)).toBeCloseTo(100_000);
    expect(sliderValue(0.5, 10, 100_000)).toBeCloseTo(1_000); // the middle is the geometric mean
    expect(sliderValue(2, 10, 1_000)).toBeCloseTo(1_000); // clamped
  });

  it('round-trips a value to its position and back', () => {
    for (const v of [12, 714, 384_400]) {
      const t = sliderPosition(v, 1, 10_000_000) as number;
      expect(sliderValue(t, 1, 10_000_000)).toBeCloseTo(v, 6);
    }
  });

  it('clamps out-of-range values to the ends and has no position for nothing', () => {
    expect(sliderPosition(5, 10, 1_000)).toBe(0);
    expect(sliderPosition(9_999_999, 10, 1_000)).toBe(1);
    expect(sliderPosition(null, 10, 1_000)).toBeNull();
    expect(sliderPosition(0, 10, 1_000)).toBeNull();
  });

  it.each([
    [384_412.7, 384_000],
    [713.6, 714],
    [13.84, 13.8],
    [1.2345, 1.23],
  ])('tidies %d to %d', (raw, nice) => {
    expect(niceNumber(raw)).toBe(nice);
  });

  it.each([
    [75.53, 0, 76],
    [1.04, 0, 1],
    [13.84, 1, 13.8],
    [8.344, 2, 8.34],
    [384_412.7, 0, 384_000],
  ])('tidies %d to %d decimals as %d', (raw, decimals, nice) => {
    expect(niceNumber(raw, decimals)).toBe(nice);
  });

  it('reads a typed estimate to the places its question allows', () => {
    expect(readEstimate('75.5', 0)).toBe(76);
    expect(readEstimate('1,234.56', 1)).toBe(1234.6);
    expect(readEstimate('8.34', 2)).toBe(8.34);
    expect(readEstimate('abc', 0)).toBeNull();
    expect(roundTo(0.4, 0)).toBe(0);
  });

  it('keeps a finite estimate finite when decimal scaling would overflow', () => {
    expect(roundTo(Number.MAX_VALUE, 3)).toBe(Number.MAX_VALUE);
    expect(roundTo(-Number.MAX_VALUE, 3)).toBe(-Number.MAX_VALUE);
    expect(readEstimate(`1${'0'.repeat(308)}`, 3)).toBe(1e308);
  });

  it.each([
    [384_400, '384,400'],
    [13.8, '13.8'],
    [299_792.458, '299,792.458'],
    [1_391_400, '1,391,400'],
  ])('formats %d as %s', (n, text) => {
    expect(formatNumber(n)).toBe(text);
  });
});

describe('scaleProblems: what a slider range may look like', () => {
  const range = (answer: number, min: number, max: number, decimals = 0) => scaleProblems({ answer, min, max, decimals });

  it('passes a range of believable, round ends with the answer off the middle', () => {
    expect(range(11, 1, 30)).toEqual([]);
    expect(range(7, 0.5, 14, 1)).toEqual([]);
    expect(range(1_300_000, 10_000, 10_000_000)).toEqual([]);
  });

  it('keeps every slider between x20 and x1,000 wide, and small whole counts within x100', () => {
    expect(range(1_300_000, 10, 1_000_000_000)).toEqual(['spans x100,000,000, outside x20 to x1000']);
    expect(range(11, 1, 1_000)).toEqual(['spans x1,000, outside x20 to x100']);
    expect(range(11, 1, 1_000, 1)).toEqual([]);
    expect(range(51, 10, 100)).toContain('spans x10, outside x20 to x100');
  });

  it('wants round ends a guess could land on', () => {
    expect(range(30, 12.5, 500, 1)).toEqual(['end 12.5 is not a round number (two significant figures at most)']);
    expect(range(9, 2.5, 100)).toContain('end 2.5 has more decimals than a guess may (0)');
  });

  it('keeps the answer away from both ends and the middle', () => {
    expect(range(54, 2, 100)).toEqual(['answer sits 84% along, outside 20-80%']);
    expect(range(51, 10, 100)).toContain('a guess left on the middle scores 553, over 500');
    expect(range(1.5, 1, 30, 1)).toContain('a guess left on the low end scores 605, over 500');
  });

  it('needs the answer inside the range', () => {
    expect(range(5, 10, 1_000)).toEqual(['the answer must sit inside the range']);
  });
});

describe('random', () => {
  it('is deterministic per seed and shuffles without losing anything', () => {
    const a = mulberry32(7);
    const b = mulberry32(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(shuffle([1, 2, 3, 4, 5], mulberry32(3)).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(pickDistinct([1, 2, 3], 3, mulberry32(1)).sort()).toEqual([1, 2, 3]);
  });
});
