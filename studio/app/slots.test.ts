import { describe, expect, it } from 'vitest';
import { daySlots, pickLimit, slotsLabel } from './slots';

const rank = (check?: string) => ({ kind: 'rank', ...(check && { check }) });
const estimate = (check?: string) => ({ kind: 'estimate', ...(check && { check }) });

describe('daySlots', () => {
  it('lays out an empty day as three open rank slots and four open estimate slots', () => {
    expect(daySlots([])).toEqual([
      ...Array(3).fill({ kind: 'rank', state: 'open' }),
      ...Array(4).fill({ kind: 'estimate', state: 'open' }),
    ]);
  });

  it('fills verified prompts first, then the ones being written, and ignores extras', () => {
    const slots = daySlots([rank('pass'), ...Array(5).fill(estimate('pass'))], { rank: 1, estimate: 0 });
    expect(slots.map((s) => `${s.kind}:${s.state}`)).toEqual([
      'rank:verified', 'rank:writing', 'rank:open',
      'estimate:verified', 'estimate:verified', 'estimate:verified', 'estimate:verified',
    ]);
  });

  it('marks a prompt that has not passed its fact check, and trusts one with no check recorded', () => {
    expect(daySlots([rank('fail'), rank()]).slice(0, 2).map((s) => s.state)).toEqual(['unchecked', 'verified']);
  });
});

describe('slotsLabel', () => {
  it('reads the slots out for a screen reader', () => {
    expect(slotsLabel(daySlots([rank('pass'), ...Array(5).fill(estimate('pass'))], { rank: 1, estimate: 0 })))
      .toBe('1 of 3 rank and 4 of 4 estimate ready, 1 being written');
  });
});

describe('pickLimit', () => {
  it('is the most ideas Pick a day can say yes to for one empty day, at the measured pass rates', () => {
    expect(pickLimit({ rank: 0.7, estimate: 0.7 })).toBe(11);
    expect(pickLimit({ rank: 0.5, estimate: 0.68 })).toBe(12);
  });
});
