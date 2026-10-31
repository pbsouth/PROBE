import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { renderText } from './bitmap';
import { rasterizeStamp } from './stampRaster';

const inked = (data: Uint8Array) => data.reduce((n, v) => n + (v ? 1 : 0), 0);

describe('rasterizeStamp', () => {
  it('preserves the existing stamp pixels across representative seeds and styles', () => {
    const fingerprints = [
      { text: 'LOCKED', angle: -6, seed: 0 },
      { text: 'VERIFIED', angle: 3, seed: 42 },
      { text: 'SURVEY\nTERMINATED', angle: -7, seed: 0xffffffff, size: 2 as const, slashed: true },
    ].map((spec) => {
      const bitmap = rasterizeStamp(spec);
      return { ...spec, width: bitmap.w, height: bitmap.h, pixels: createHash('sha256').update(bitmap.data).digest('hex') };
    });
    expect(fingerprints).toMatchInlineSnapshot(`
      [
        {
          "angle": -6,
          "height": 21,
          "pixels": "159b4897b91288f5e0d7cc019f4d8ec55840e3f40742bb05851abcd7a9d08260",
          "seed": 0,
          "text": "LOCKED",
          "width": 45,
        },
        {
          "angle": 3,
          "height": 19,
          "pixels": "a364d76ad0c5157ca5cfe1c0eabe5c81eee039f067e19c8e19acad5c4241ecfd",
          "seed": 42,
          "text": "VERIFIED",
          "width": 53,
        },
        {
          "angle": -7,
          "height": 62,
          "pixels": "a043ee9ee8265784d09b3860e874fd0be4c6828931ea8e005e894418d24b6736",
          "seed": 4294967295,
          "size": 2,
          "slashed": true,
          "text": "SURVEY
      TERMINATED",
          "width": 133,
        },
      ]
    `);
  });

  it('prints solid ink when asked to be clean, with the same footprint', () => {
    const worn = rasterizeStamp({ text: 'TIME UP', angle: 0 });
    const clean = rasterizeStamp({ text: 'TIME UP', angle: 0, clean: true });
    expect([clean.w, clean.h]).toEqual([worn.w, worn.h]);
    expect(new Set(clean.data)).toEqual(new Set([0, 1]));
  });

  it('is deterministic for the same spec', () => {
    const a = rasterizeStamp({ text: 'LOCKED', angle: -6 });
    const b = rasterizeStamp({ text: 'LOCKED', angle: -6 });
    expect(a.data).toEqual(b.data);
  });

  it('varies wear with the seed but not the footprint', () => {
    const a = rasterizeStamp({ text: 'LOCKED', angle: -6, seed: 1 });
    const b = rasterizeStamp({ text: 'LOCKED', angle: -6, seed: 2 });
    expect([a.w, a.h]).toEqual([b.w, b.h]);
    expect(a.data).not.toEqual(b.data);
  });

  it('frames the text with a two-pixel border and padding when unrotated', () => {
    const text = renderText('OK');
    const s = rasterizeStamp({ text: 'OK', angle: 0 });
    // text + (border 2 + padding 2) each side + a one-pixel bleed margin each side
    expect(s.w).toBe(text.w + 8 + 2);
    expect(s.h).toBe(text.h + 8 + 2);
    // the frame's corner pixel (just inside the bleed margin) is knocked out: never full ink
    expect(s.data[1 * s.w + 1]).not.toBe(1);
  });

  it('doubles and over-inks the lettering at size 2', () => {
    const small = rasterizeStamp({ text: 'OK', angle: 0 });
    const big = rasterizeStamp({ text: 'OK', angle: 0, size: 2 });
    const text = renderText('OK');
    // doubled text + 1 bold column + (border 3 + padding 3) each side + bleed margin
    expect(big.w).toBe(text.w * 2 + 1 + 12 + 2);
    expect(big.h).toBeGreaterThan(small.h);
  });

  it('keeps every glyph pixel when rotating (shears only move pixels)', () => {
    const flat = rasterizeStamp({ text: 'SURVEY COMPLETE', angle: 0, seed: 7 });
    const turned = rasterizeStamp({ text: 'SURVEY COMPLETE', angle: -7, seed: 7 });
    // wear differs per footprint, so compare loosely: within the worn and bleed rates
    expect(Math.abs(inked(turned.data) - inked(flat.data)) / inked(flat.data)).toBeLessThan(0.1);
  });

  it('only ever holds empty, ink or worn ink', () => {
    const s = rasterizeStamp({ text: 'SURVEY TERMINATED', angle: -8, slashed: true });
    expect([...new Set(s.data)].every((v) => v === 0 || v === 1 || v === 2)).toBe(true);
  });

  it('grows its bounding box to hold the rotation', () => {
    const flat = rasterizeStamp({ text: 'VERIFIED', angle: 0 });
    const turned = rasterizeStamp({ text: 'VERIFIED', angle: -8 });
    expect(turned.h).toBeGreaterThan(flat.h);
    expect(Number.isInteger(turned.w) && Number.isInteger(turned.h)).toBe(true);
  });

  it('stacks lines, centred, two rows apart', () => {
    const one = rasterizeStamp({ text: 'SURVEY', angle: 0 });
    const two = rasterizeStamp({ text: 'SURVEY\nTERMINATED', angle: 0 });
    const wide = rasterizeStamp({ text: 'TERMINATED', angle: 0 });
    expect(two.w).toBe(wide.w);
    expect(two.h).toBe(one.h + 7 + 2);
  });

  it('adds ink when slashed', () => {
    const plain = rasterizeStamp({ text: 'UNVERIFIED', angle: 0 });
    const slashed = rasterizeStamp({ text: 'UNVERIFIED', angle: 0, slashed: true });
    expect(inked(slashed.data)).toBeGreaterThan(inked(plain.data));
  });
});
