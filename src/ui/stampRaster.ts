/**
 * Rubber-stamp rasteriser. Builds an over-inked stamp (text in a thick notched
 * frame, optionally slashed through) and rotates it in pixel space by three
 * shears, so the stamp stays hard-edged at any angle instead of being rotated,
 * and smoothed, as DOM text. Each shear only slides whole rows or columns, so
 * strokes never break or double the way nearest-neighbour rotation makes them.
 * Deterministic: the same spec always yields the same bitmap.
 */
import { emptyBitmap, GLYPH_HEIGHT, renderText, type Bitmap } from './bitmap';

export interface StampSpec {
  /** One or more lines, separated by "\n", centred on each other. */
  text: string;
  /** Degrees, clockwise. */
  angle: number;
  /** A heavy diagonal stroke through the stamp, for voided results. */
  slashed?: boolean;
  /** Varies the ink wear between stamps that share text. */
  seed?: number;
  /**
   * Glyph pixels per stamp pixel. Size 2 doubles the lettering inside the
   * raster and over-inks it, so a big stamp still steps its slope one pixel
   * at a time instead of in two-pixel chunks.
   */
  size?: 1 | 2;
}

/** Border thickness and padding inside it, per size. */
const BORDER = { 1: 2, 2: 3 } as const;
const PADDING = { 1: 2, 2: 3 } as const;
/** Share of ink pixels printed light, and of ink pixels that fail to print. */
const WORN = 0.08;
const GAP = 0.02;
/** Share of empty pixels touching ink that pick up stray light ink. */
const BLEED = 0.03;
/** Empty rows between stamped lines. */
const LINE_GAP = 2;

export function rasterizeStamp({ text, angle, slashed = false, seed = 0, size = 1 }: StampSpec): Bitmap {
  const letters = lines(text);
  const flat = frame(size === 2 ? embolden(upscale(letters, 2)) : letters, BORDER[size], PADDING[size]);
  if (slashed) slash(flat, size + 1);
  const turned = crop(rotate(flat, angle));
  wear(turned, mulberry32(hash(text) ^ seed));
  return turned;
}

/** Each line laid out in the 5x7 face, centred under the widest. */
function lines(text: string): Bitmap {
  const rendered = text.split('\n').map((line) => renderText(line, 1));
  const w = Math.max(...rendered.map((b) => b.w));
  const out = emptyBitmap(w, rendered.length * GLYPH_HEIGHT + (rendered.length - 1) * LINE_GAP);
  rendered.forEach((line, i) => {
    const x0 = Math.floor((w - line.w) / 2);
    const y0 = i * (GLYPH_HEIGHT + LINE_GAP);
    for (let y = 0; y < line.h; y++) {
      for (let x = 0; x < line.w; x++) out.data[(y0 + y) * w + x0 + x] = line.data[y * line.w + x] ?? 0;
    }
  });
  return out;
}

function upscale(src: Bitmap, k: number): Bitmap {
  const out = emptyBitmap(src.w * k, src.h * k);
  for (let y = 0; y < out.h; y++) {
    for (let x = 0; x < out.w; x++) out.data[y * out.w + x] = src.data[Math.floor(y / k) * src.w + Math.floor(x / k)] ?? 0;
  }
  return out;
}

/** Over-inking: every stroke spreads one pixel to the right. Only safe on doubled glyphs, whose gaps are two pixels. */
function embolden(src: Bitmap): Bitmap {
  const out = emptyBitmap(src.w + 1, src.h);
  for (let y = 0; y < src.h; y++) {
    for (let x = 0; x < src.w; x++) {
      if (!src.data[y * src.w + x]) continue;
      out.data[y * out.w + x] = 1;
      out.data[y * out.w + x + 1] = 1;
    }
  }
  return out;
}

/** Thick border with the corner pixel knocked out, then padding, then the text. */
function frame(text: Bitmap, border: number, padding: number): Bitmap {
  const inset = border + padding;
  const out = emptyBitmap(text.w + inset * 2, text.h + inset * 2);
  for (let y = 0; y < out.h; y++) {
    for (let x = 0; x < out.w; x++) {
      const inBorder = x < border || y < border || x >= out.w - border || y >= out.h - border;
      const corner = (x === 0 || x === out.w - 1) && (y === 0 || y === out.h - 1);
      if (inBorder && !corner) out.data[y * out.w + x] = 1;
    }
  }
  for (let y = 0; y < text.h; y++) {
    for (let x = 0; x < text.w; x++) {
      if (text.data[y * text.w + x]) out.data[(y + inset) * out.w + x + inset] = 1;
    }
  }
  return out;
}

/** A stroke `thickness` pixels tall from the bottom-left corner to the top-right. */
function slash(b: Bitmap, thickness: number): void {
  for (let x = 0; x < b.w; x++) {
    const y = Math.round((1 - x / (b.w - 1)) * (b.h - thickness));
    for (let t = 0; t < thickness; t++) b.data[(y + t) * b.w + x] = 1;
  }
}

/** Clockwise rotation by three shears (x, then y, then x). */
function rotate(src: Bitmap, degrees: number): Bitmap {
  if (degrees === 0) return src;
  const rad = (degrees * Math.PI) / 180;
  const t = -Math.tan(rad / 2);
  return shear(shear(shear(src, 'x', t), 'y', Math.sin(rad)), 'x', t);
}

/**
 * Slides each row (axis 'x') or column (axis 'y') by its distance from the
 * centre times `k`, rounded to whole pixels, growing the bitmap to fit.
 */
function shear(src: Bitmap, axis: 'x' | 'y', k: number): Bitmap {
  const lines = axis === 'x' ? src.h : src.w;
  const shifts = Array.from({ length: lines }, (_, i) => Math.round((i - (lines - 1) / 2) * k));
  const min = Math.min(...shifts);
  const grow = Math.max(...shifts) - min;
  const out = axis === 'x' ? emptyBitmap(src.w + grow, src.h) : emptyBitmap(src.w, src.h + grow);
  for (let y = 0; y < src.h; y++) {
    for (let x = 0; x < src.w; x++) {
      const v = src.data[y * src.w + x];
      if (!v) continue;
      const nx = axis === 'x' ? x + (shifts[y] ?? 0) - min : x;
      const ny = axis === 'y' ? y + (shifts[x] ?? 0) - min : y;
      out.data[ny * out.w + nx] = v;
    }
  }
  return out;
}

/** Trims empty rows and columns, leaving a one-pixel margin for bleed. */
function crop(src: Bitmap): Bitmap {
  let x0 = src.w;
  let y0 = src.h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < src.h; y++) {
    for (let x = 0; x < src.w; x++) {
      if (!src.data[y * src.w + x]) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  if (x1 < 0) return src;
  const out = emptyBitmap(x1 - x0 + 3, y1 - y0 + 3);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) out.data[(y - y0 + 1) * out.w + (x - x0 + 1)] = src.data[y * src.w + x] ?? 0;
  }
  return out;
}

function wear(b: Bitmap, rand: () => number): void {
  const before = b.data.slice();
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      const i = y * b.w + x;
      if (before[i]) {
        const r = rand();
        if (r < GAP) b.data[i] = 0;
        else if (r < GAP + WORN) b.data[i] = 2;
      } else {
        const touchesInk =
          (x > 0 && before[i - 1]) ||
          (x < b.w - 1 && before[i + 1]) ||
          (y > 0 && before[i - b.w]) ||
          (y < b.h - 1 && before[i + b.w]);
        if (touchesInk && rand() < BLEED) b.data[i] = 2;
      }
    }
  }
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
