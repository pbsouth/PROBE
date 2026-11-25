import { describe, expect, it } from 'vitest';
import { findViolations } from '../../scripts/check-emoji.mjs';
import { niceNumber, scaleProblems, sliderValue, SLIDER_STEPS } from '../game/round';
import { ESTIMATES } from './estimates';

describe('estimate content', () => {
  it('has unique ids', () => {
    expect(new Set(ESTIMATES.map((e) => e.id)).size).toBe(ESTIMATES.length);
  });

  it.each(ESTIMATES.map((e) => [e.id, e] as const))('#%i is well formed', (_id, e) => {
    expect(e.question.length).toBeLessThanOrEqual(110);
    expect(e.question).toMatch(/^[\x20-\x7E]+$/);
    expect(findViolations(`${e.question} ${e.qualifier ?? ''} ${e.unit}`)).toEqual([]);
    expect(e.answer).toBeGreaterThan(0);
    expect(Number.isFinite(e.answer)).toBe(true);
    expect(e.unit.trim()).not.toBe('');
    expect(e.source.trim()).not.toBe('');
    expect(e.asOf.trim()).not.toBe('');
  });

  it.each(ESTIMATES.map((e) => [e.id, e] as const))('#%i has a slider range that does not give the answer away', (_id, e) => {
    expect(scaleProblems(e)).toEqual([]);
  });

  it.each(ESTIMATES.map((e) => [e.id, e] as const))('#%i only offers numbers its unit can have', (_id, e) => {
    expect(Number.isInteger(e.decimals)).toBe(true);
    expect(e.decimals).toBeGreaterThanOrEqual(0);
    expect(e.decimals).toBeLessThanOrEqual(3);
    // The low end of the slider must still be a number this question allows.
    expect(e.min).toBeGreaterThanOrEqual(10 ** -e.decimals);
    for (let i = 0; i <= SLIDER_STEPS; i += 5) {
      const v = niceNumber(sliderValue(i / SLIDER_STEPS, e.min, e.max), e.decimals);
      expect(v).toBeGreaterThan(0);
      expect(Math.round(v * 10 ** e.decimals) / 10 ** e.decimals).toBe(v);
    }
  });

  it('counts things that only come whole in whole numbers', () => {
    const whole = /^(hearts|keys|bones|countries|elements|years|seconds|tonnes|Earths|Earth days|Earth years|teeth|legs|states|symphonies|time zones)$/;
    for (const e of ESTIMATES.filter((x) => whole.test(x.unit))) expect([e.id, e.decimals]).toEqual([e.id, 0]);
  });
});
