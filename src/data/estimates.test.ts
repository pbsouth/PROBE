import { describe, expect, it } from 'vitest';
import { findViolations } from '../../scripts/check-emoji.mjs';
import { ESTIMATE_PROMPTS, niceNumber, scaleProblems, sliderPosition, sliderValue, SLIDER_STEPS } from '../game/round';
import { ESTIMATES } from './estimates';

describe('estimate content', () => {
  it('has enough questions for rounds to vary', () => {
    expect(ESTIMATES.length).toBeGreaterThanOrEqual(12);
    expect(ESTIMATES.length).toBeGreaterThanOrEqual(ESTIMATE_PROMPTS * 3);
  });

  it('has unique ids', () => {
    expect(new Set(ESTIMATES.map((e) => e.id)).size).toBe(ESTIMATES.length);
  });

  it.each(ESTIMATES.map((e) => [e.id, e] as const))('#%i is well formed', (_id, e) => {
    expect(e.question.length).toBeLessThan(72);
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

  it('puts answers at varied spots along their sliders', () => {
    // Each side of the middle, split into its outer and inner part, so no
    // one spot becomes where the answer usually is.
    const zones = [0, 0, 0, 0];
    for (const e of ESTIMATES) {
      const t = sliderPosition(e.answer, e.min, e.max) as number;
      zones[t < 0.3 ? 0 : t < 0.5 ? 1 : t < 0.7 ? 2 : 3]! += 1;
    }
    for (const n of zones) expect(n).toBeGreaterThanOrEqual(ESTIMATES.length * 0.15);
    expect(zones[0]! + zones[1]!).toBeGreaterThanOrEqual(ESTIMATES.length * 0.35);
    expect(zones[2]! + zones[3]!).toBeGreaterThanOrEqual(ESTIMATES.length * 0.35);
  });
});
