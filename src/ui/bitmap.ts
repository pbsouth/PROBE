/**
 * Tiny 1-bit (plus one worn level) bitmaps, and the hand-drawn 5x7 face used
 * for stamps and the wordmark. Pure data and pure functions, no DOM.
 */

/** 0 = empty, 1 = ink, 2 = worn ink (drawn lighter). */
export interface Bitmap {
  readonly w: number;
  readonly h: number;
  readonly data: Uint8Array;
}

export const GLYPH_HEIGHT = 7;

// '#' is ink. Glyphs are proportional; every row of a glyph is the same width.
const GLYPHS: Record<string, readonly string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.####'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['###', '.#.', '.#.', '.#.', '.#.', '.#.', '###'],
  J: ['..###', '...#.', '...#.', '...#.', '#..#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '#.#.#', '.#.#.'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['.#.', '##.', '.#.', '.#.', '.#.', '.#.', '###'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  ' ': ['...', '...', '...', '...', '...', '...', '...'],
  '#': ['.#.#.', '.#.#.', '#####', '.#.#.', '#####', '.#.#.', '.#.#.'],
  '-': ['...', '...', '...', '###', '...', '...', '...'],
  '.': ['.', '.', '.', '.', '.', '.', '#'],
  ':': ['.', '#', '.', '.', '.', '#', '.'],
  '!': ['#', '#', '#', '#', '#', '.', '#'],
  '/': ['....#', '...#.', '...#.', '..#..', '.#...', '.#...', '#....'],
};

/** Characters in `text` that the bitmap face cannot draw (after upper-casing). */
export function missingGlyphs(text: string): string[] {
  return [...new Set([...text.toUpperCase()].filter((c) => !(c in GLYPHS)))];
}

export function emptyBitmap(w: number, h: number): Bitmap {
  return { w, h, data: new Uint8Array(w * h) };
}

/** Bitmap from rows of '#' (ink) and anything else (empty). */
export function bitmapFromRows(rows: readonly string[]): Bitmap {
  const h = rows.length;
  const w = Math.max(0, ...rows.map((r) => r.length));
  const out = emptyBitmap(w, h);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === '#') out.data[y * w + x] = 1;
  });
  return out;
}

/** Lays out `text` in the 5x7 face with `tracking` empty columns between glyphs. Unknown characters render as spaces. */
export function renderText(text: string, tracking = 1): Bitmap {
  const space = GLYPHS[' '] as readonly string[];
  const glyphs = [...text.toUpperCase()].map((c) => GLYPHS[c] ?? space);
  const widths = glyphs.map((g) => g[0]?.length ?? 0);
  const w = widths.reduce((sum, gw) => sum + gw, 0) + Math.max(0, glyphs.length - 1) * tracking;
  const out = emptyBitmap(w, GLYPH_HEIGHT);
  let x0 = 0;
  glyphs.forEach((rows, i) => {
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) if (row[x] === '#') out.data[y * w + x0 + x] = 1;
    });
    x0 += (widths[i] ?? 0) + tracking;
  });
  return out;
}

/**
 * SVG path data covering every non-empty pixel with value `value`, one
 * subpath per horizontal run. Coordinates are in bitmap pixels.
 */
export function bitmapToPath(bitmap: Bitmap, value = 1): string {
  const parts: string[] = [];
  for (let y = 0; y < bitmap.h; y++) {
    let x = 0;
    while (x < bitmap.w) {
      if (bitmap.data[y * bitmap.w + x] !== value) {
        x++;
        continue;
      }
      const start = x;
      while (x < bitmap.w && bitmap.data[y * bitmap.w + x] === value) x++;
      parts.push(`M${start} ${y}h${x - start}v1h${start - x}z`);
    }
  }
  return parts.join('');
}

/** A bitmap with every pixel drawn `scale` pixels square, on a one-pixel margin all round. */
function enlarged(bitmap: Bitmap, scale: number): Bitmap {
  const w = bitmap.w * scale + 2;
  const h = bitmap.h * scale + 2;
  const out = emptyBitmap(w, h);
  for (let y = 0; y < h - 2; y++) {
    for (let x = 0; x < w - 2; x++) {
      out.data[(y + 1) * w + x + 1] = bitmap.data[Math.floor(y / scale) * bitmap.w + Math.floor(x / scale)] ?? 0;
    }
  }
  return out;
}

export interface Logotype {
  readonly w: number;
  readonly h: number;
  /** The letters. */
  readonly face: Bitmap;
  /** The lit top row of every stroke. */
  readonly lit: Bitmap;
  /** One pixel round the letters, so they stand off any sky. */
  readonly outline: Bitmap;
}

/** The wordmark as a two-tone logotype, its 5x7 letters `scale` pixels to the pixel. */
export function logotype(scale: number): Logotype {
  const face = enlarged(renderText('PROBE'), scale);
  const { w, h } = face;
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? (face.data[y * w + x] ?? 0) : 0);
  const lit = emptyBitmap(w, h);
  const outline = emptyBitmap(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (at(x, y)) lit.data[y * w + x] = at(x, y - 1) ? 0 : 1;
      else outline.data[y * w + x] = at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1) ? 1 : 0;
    }
  }
  return { w, h, face, lit, outline };
}
