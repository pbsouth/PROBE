import { describe, expect, it } from 'vitest';
import { findViolations } from '../../scripts/check-emoji.mjs';
import { ESTIMATE_PROMPTS, niceNumber, sliderPosition, sliderValue, SLIDER_STEPS } from '../game/round';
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
    expect(e.min).toBeGreaterThan(0);
    expect(e.min).toBeLessThan(e.answer);
    expect(e.max).toBeGreaterThan(e.answer);
    const t = sliderPosition(e.answer, e.min, e.max) as number;
    expect(t).toBeGreaterThanOrEqual(0.2);
    expect(t).toBeLessThanOrEqual(0.8);
    expect(Math.abs(t - 0.5)).toBeGreaterThanOrEqual(0.08);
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
    const whole = /^(hearts|keys|bones|countries|elements|years|seconds|feet|tonnes|Earths|Earth days|Earth years|teeth|legs|states|symphonies|time zones)$/;
    for (const e of ESTIMATES.filter((x) => whole.test(x.unit))) expect([e.id, e.decimals]).toEqual([e.id, 0]);
  });

  it('puts answers at varied spots along their sliders', () => {
    const below = ESTIMATES.filter((e) => (sliderPosition(e.answer, e.min, e.max) as number) < 0.5).length;
    expect(below).toBeGreaterThanOrEqual(4);
    expect(ESTIMATES.length - below).toBeGreaterThanOrEqual(4);
  });
});
