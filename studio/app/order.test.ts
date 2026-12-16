import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../src/game/random';
import { spreadOrder, type Spreadable } from './order';

/** A made-up idea: the lens, theme and quoted source are what the order spreads apart. */
const idea = (id: string, lens: string, theme: string, source: string, kind = 'estimate'): Spreadable => ({
  id, kind, lens, theme, q: `According to ${source}, how many ${id} are there?`,
});

/** 12 ideas over 4 lenses, 3 themes and 6 sources: a pile that can be laid out with no two alike side by side. */
const PILE = Array.from({ length: 12 }, (_, n) => idea(`i${n}`, `lens-${n % 4}`, `theme-${n % 3}`, `Source ${n % 6}`));

const sourceOf = (s: Spreadable) => s.q.replace(/^According to (the )?/i, '').split(',')[0]!.toLowerCase();
const alike = (a: Spreadable, b: Spreadable) => a.lens === b.lens || a.theme === b.theme || sourceOf(a) === sourceOf(b);
const seeds = Array.from({ length: 50 }, (_, n) => n + 1);

describe('spreadOrder', () => {
  it('keeps every idea exactly once', () => {
    const out = spreadOrder(PILE, mulberry32(7));
    expect(out).toHaveLength(PILE.length);
    expect(new Set(out.map((i) => i.id))).toEqual(new Set(PILE.map((i) => i.id)));
  });

  it('gives the same order for the same seed, whatever order the pile comes in', () => {
    const a = spreadOrder(PILE, mulberry32(42)).map((i) => i.id);
    const b = spreadOrder([...PILE].reverse(), mulberry32(42)).map((i) => i.id);
    expect(b).toEqual(a);
  });

  it('shuffles: different seeds give different orders', () => {
    // Nothing alike here, so any order will do and the seed alone decides it.
    const loose = Array.from({ length: 20 }, (_, n) => idea(`u${n}`, `lens-${n}`, `theme-${n}`, `Source ${n}`));
    const orders = new Set(seeds.map((s) => spreadOrder(loose, mulberry32(s)).map((i) => i.id).join()));
    const openers = new Set(seeds.map((s) => spreadOrder(loose, mulberry32(s))[0]!.id));
    expect(orders.size).toBe(seeds.length);
    expect(openers.size).toBeGreaterThan(12);
    expect(new Set(seeds.map((s) => spreadOrder(PILE, mulberry32(s))[0]!.id)).size).toBeGreaterThan(6);
  });

  it('never puts two ideas with the same lens, theme or source side by side when the pile allows it', () => {
    for (const s of seeds) {
      const out = spreadOrder(PILE, mulberry32(s));
      for (let n = 1; n < out.length; n++) expect(alike(out[n - 1]!, out[n]!), `seed ${s} at ${n}`).toBe(false);
    }
  });

  it('reads the source from the question, ignoring "the" and capitals', () => {
    const pile = [
      idea('a', 'lens-a', 'theme-a', 'the SSA'),
      idea('b', 'lens-b', 'theme-b', 'SSA'),
      idea('c', 'lens-c', 'theme-c', 'NOAA'),
      idea('d', 'lens-d', 'theme-d', 'the ssa'),
      idea('e', 'lens-e', 'theme-e', 'Pew Research'),
    ];
    for (const s of seeds) {
      const ids = spreadOrder(pile, mulberry32(s)).map((i) => i.id).join('');
      expect(ids, `seed ${s}`).not.toMatch(/[abd][abd]/);
    }
  });

  it('still spreads the lenses when every idea shares a theme', () => {
    const pile = PILE.map((i) => ({ ...i, theme: 'sports' }));
    for (const s of seeds) {
      const out = spreadOrder(pile, mulberry32(s));
      for (let n = 1; n < out.length; n++) expect(out[n - 1]!.lens === out[n]!.lens, `seed ${s} at ${n}`).toBe(false);
    }
  });

  it('spreads a big lens through the pile instead of bunching it at the end', () => {
    // One lens holds a third of the pile; every other idea has a lens, theme and source of its own.
    const pile = Array.from({ length: 30 }, (_, n) => (n < 10
      ? idea(`big${n}`, 'big', `t${n}`, `Big ${n}`)
      : idea(`x${n}`, `lens${n}`, `t${n}`, `Other ${n}`)));
    for (const s of seeds) {
      const out = spreadOrder(pile, mulberry32(s));
      for (let n = 1; n < out.length; n++) expect(out[n - 1]!.lens === 'big' && out[n]!.lens === 'big', `seed ${s} at ${n}`).toBe(false);
    }
  });

  it('keeps clashes it cannot avoid to the fewest', () => {
    // Six ideas from one lens and two others: at best three of the six sit apart, so three pairs must touch.
    const pile = Array.from({ length: 8 }, (_, n) => idea(`m${n}`, n < 6 ? 'big' : `lens-${n}`, `t${n}`, `S${n}`));
    for (const s of seeds) {
      const out = spreadOrder(pile, mulberry32(s));
      const touching = out.filter((i, n) => n > 0 && i.lens === 'big' && out[n - 1]!.lens === 'big').length;
      expect(touching, `seed ${s}`).toBe(3);
    }
  });

  it('puts the ideas `first` picks ahead of the rest, spread out among themselves', () => {
    const pile = PILE.map((i, n) => ({ ...i, kind: n < 6 ? 'rank' : 'estimate' }));
    for (const s of seeds) {
      const out = spreadOrder(pile, mulberry32(s), { first: (i) => i.kind === 'rank' });
      expect(out.slice(0, 6).every((i) => i.kind === 'rank'), `seed ${s}`).toBe(true);
    }
  });

  it('opens with an idea unlike the one shown just before', () => {
    const shown = PILE[0]!;
    const rest = PILE.slice(1);
    for (const s of seeds) {
      expect(alike(shown, spreadOrder(rest, mulberry32(s), { after: [shown] })[0]!), `seed ${s}`).toBe(false);
    }
  });

  it('keeps ideas that quote no source or have no theme', () => {
    const pile: Spreadable[] = [
      { id: 'raw1', kind: 'raw', q: 'Tallest dogs' },
      { id: 'raw2', kind: 'raw', q: 'Longest rivers' },
      idea('a', 'lens-a', 'theme-a', 'NOAA'),
    ];
    expect(spreadOrder(pile, mulberry32(3)).map((i) => i.id).sort()).toEqual(['a', 'raw1', 'raw2']);
  });
});
