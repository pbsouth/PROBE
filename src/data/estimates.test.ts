import { describe, expect, it } from 'vitest';
import { findViolations } from '../../scripts/check-emoji.mjs';
import { ESTIMATE_PROMPTS, sliderPosition } from '../game/round';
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

  it('puts answers at varied spots along their sliders', () => {
    const below = ESTIMATES.filter((e) => (sliderPosition(e.answer, e.min, e.max) as number) < 0.5).length;
    expect(below).toBeGreaterThanOrEqual(4);
    expect(ESTIMATES.length - below).toBeGreaterThanOrEqual(4);
  });
});
