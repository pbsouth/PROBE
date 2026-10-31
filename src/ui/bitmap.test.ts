import { describe, expect, it } from 'vitest';
import { bitmapFromRows, bitmapToPath, GLYPH_HEIGHT, logotype, missingGlyphs, renderText } from './bitmap';

describe('renderText', () => {
  it('lays glyphs out left to right with one column of tracking', () => {
    // I is 3 wide, O is 5 wide: 3 + 1 + 5.
    const b = renderText('IO');
    expect(b.w).toBe(9);
    expect(b.h).toBe(GLYPH_HEIGHT);
    expect(b.data[3]).toBe(0); // the tracking column on the top row
  });

  it('is case-insensitive', () => {
    expect(renderText('probe').data).toEqual(renderText('PROBE').data);
  });

  it('draws unknown characters as spaces', () => {
    expect(renderText('A?').w).toBe(renderText('A ').w);
  });
});

describe('logotype', () => {
  it.each([2, 3])('draws the wordmark at %i pixels to the pixel with a margin for its outline', (scale) => {
    const logo = logotype(scale);
    const text = renderText('PROBE');
    expect(logo.w).toBe(text.w * scale + 2);
    expect(logo.h).toBe(text.h * scale + 2);
    expect(logo.face.data.reduce((sum, v) => sum + v, 0)).toBe(text.data.reduce((sum, v) => sum + v, 0) * scale * scale);
  });

  it('lights only face pixels, and outlines only around them', () => {
    const { face, lit, outline } = logotype(2);
    lit.data.forEach((v, i) => v && expect(face.data[i]).toBe(1));
    outline.data.forEach((v, i) => v && expect(face.data[i]).toBe(0));
  });
});

describe('missingGlyphs', () => {
  it('covers every stamp and wordmark the game prints', () => {
    const texts = ['PROBE', 'LOCKED', 'VERIFIED', 'UNVERIFIED', 'SURVEY COMPLETE', 'SURVEY TERMINATED', 'SURVEY ABANDONED', 'ALL FIVE VERIFIED', 'THREE STRIKES', 'TIME UP', 'SKIPPED', 'PROBE #11'];
    for (const text of texts) expect(missingGlyphs(text)).toEqual([]);
  });

  it('reports characters it cannot draw, once each', () => {
    expect(missingGlyphs('a?b?')).toEqual(['?']);
  });
});

describe('bitmapToPath', () => {
  it('merges horizontal runs into one subpath each', () => {
    const b = bitmapFromRows(['##.#', '....', '####']);
    expect(bitmapToPath(b)).toBe('M0 0h2v1h-2zM3 0h1v1h-1zM0 2h4v1h-4z');
  });

  it('draws nothing for an empty bitmap', () => {
    expect(bitmapToPath(bitmapFromRows(['...']))).toBe('');
  });
});
