import { describe, expect, it } from 'vitest';
import { emptyCounts, histogram, isScore, standing, totalRounds, withScore, type Counts } from './distribution';

const counts = (...scores: number[]): Counts => scores.reduce(withScore, emptyCounts());

describe('completed-round counts', () => {
  it('accepts only integer scores from zero through seven thousand', () => {
    for (const value of [0, 1, 499, 500, 6999, 7000]) expect(isScore(value)).toBe(true);
    for (const value of [-1, 7001, 2.5, NaN, Infinity, '1000', null, undefined, {}]) expect(isScore(value)).toBe(false);
  });

  it('counts repeated scores without mutating the prior snapshot', () => {
    const first = withScore(emptyCounts(), 1234);
    const next = withScore(withScore(first, 1234), 7000);
    expect(first).toEqual({ 1234: 1 });
    expect(next).toEqual({ 1234: 2, 7000: 1 });
    expect(totalRounds(next)).toBe(3);
    expect(totalRounds(emptyCounts())).toBe(0);
    expect(withScore(first, -1)).toBe(first);
    expect(withScore(first, Infinity)).toBe(first);
  });
});

describe('score standing', () => {
  it('has no comparison before other completed rounds exist', () => {
    expect(standing(emptyCounts(), 0)).toEqual({ rank: 0, rounds: 0, beat: null });
    expect(standing(counts(0), 0)).toEqual({ rank: 1, rounds: 1, beat: null });
    expect(standing(counts(7000), 7000)).toEqual({ rank: 1, rounds: 1, beat: null });
  });

  it('uses shared rank for ties and compares against other rounds only', () => {
    const sample = counts(1000, 1000, 2000, 2000, 2000, 4000);
    expect(standing(sample, 2000)).toEqual({ rank: 2, rounds: 6, beat: 40 });
    expect(standing(sample, 4000)).toEqual({ rank: 1, rounds: 6, beat: 100 });
    expect(standing(sample, 1000)).toEqual({ rank: 5, rounds: 6, beat: 0 });
  });

  it('never reports a tied round as beaten', () => {
    expect(standing(counts(2500, 2500, 2500), 2500)).toEqual({ rank: 1, rounds: 3, beat: 0 });
    expect(standing(counts(0, 7000, 7000), 7000)).toEqual({ rank: 1, rounds: 3, beat: 50 });
  });

  it('rounds down the percentage instead of overstating a result', () => {
    expect(standing(counts(0, 1000, 2000, 3000), 1000).beat).toBe(33);
    expect(standing(counts(0, 1000, 2000, 3000), 2000).beat).toBe(66);
  });

  it('does not produce a rank for an invalid score', () => {
    expect(standing(counts(500), NaN)).toEqual({ rank: 0, rounds: 1, beat: null });
  });
});

describe('histogram', () => {
  it('always supplies fourteen empty bins, with inclusive display boundaries', () => {
    const bins = histogram(emptyCounts());
    expect(bins).toHaveLength(14);
    expect(bins[0]).toEqual({ from: 0, to: 499, count: 0 });
    expect(bins[1]).toEqual({ from: 500, to: 999, count: 0 });
    expect(bins[13]).toEqual({ from: 6500, to: 7000, count: 0 });
    expect(bins.every((bin) => bin.count === 0)).toBe(true);
  });

  it('places every valid score exactly once, including zero and the perfect score', () => {
    const sample = counts(0, 499, 500, 999, 1000, 6499, 6500, 6999, 7000);
    const bins = histogram(sample);
    expect(bins[0]?.count).toBe(2);
    expect(bins[1]?.count).toBe(2);
    expect(bins[2]?.count).toBe(1);
    expect(bins[12]?.count).toBe(1);
    expect(bins[13]?.count).toBe(3);
    expect(bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(totalRounds(sample));
    expect(sample[7000]).toBe(1);
  });
});
