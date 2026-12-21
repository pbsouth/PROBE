#!/usr/bin/env node
/**
 * Draws the link preview and the touch icon from the game's own sprites and
 * logotype, with Node's built-ins only. Run it after the sprites or the palette
 * change, and commit the PNGs. The favicon stays hand-drawn: a 56-pixel sprite
 * can't reduce to 16.
 * The sprites and the logotype are loaded through Vite, as scripts/game.mjs loads the game.
 * Usage: node scripts/render-brand.mjs [out-dir]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] ?? join(root, 'public');
const { createServer } = await import('vite');
const server = await createServer({ root, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
let sprites;
let logotype;
try {
  sprites = await server.ssrLoadModule('/src/motion/sprites.ts');
  ({ logotype } = await server.ssrLoadModule('/src/ui/bitmap.ts'));
} finally {
  await server.close();
}
const { BELLY_LAMPS, BELLY_Y, RIM_LIGHTS, RIM_Y, SAUCER, SAUCER_H, SAUCER_W } = sprites;

const tokens = new Map([...readFileSync(join(root, 'src/styles/tokens.css'), 'utf8').matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(([, name, hex]) => [name, hex]));
const rgb = (name) => {
  const hex = tokens.get(name);
  if (!hex) throw new Error(`tokens.css: --${name} is not a #rrggbb token`);
  return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
};
const mix = (a, b, t) => a.map((v, i) => Math.round(v + ((b[i] ?? v) - v) * t));

/** The sprite keys the saucer uses, as the scene colours them. */
const SHIP = {
  k: rgb('pad-edge'),
  d: rgb('scan-soft'),
  D: rgb('scan'),
  g: mix(rgb('scan-soft'), rgb('scan'), 0.3),
  h: rgb('pad-hi-2'),
  l: rgb('pad-hi-3'),
  m: rgb('pad-hi'),
  M: rgb('pad'),
  n: rgb('pad-lo'),
};

/** The ordered dither the world is drawn with. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

class Art {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.px = new Uint8Array(w * h * 3);
  }
  set(x, y, c) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.px.set(c, (y * this.w + x) * 3);
  }
  /** A vertical run through `tones`, dithered between steps so it never bands. */
  sky(y0, y1, tones) {
    for (let y = y0; y < y1; y++) {
      const t = ((y - y0) / Math.max(1, y1 - y0)) * (tones.length - 1);
      const i = Math.min(tones.length - 2, Math.floor(t));
      for (let x = 0; x < this.w; x++) {
        const channel = (k) => (tones[i][k] ?? 0) + ((tones[i + 1][k] ?? 0) - (tones[i][k] ?? 0)) * (t - i);
        const d = BAYER[((y & 3) << 2) | (x & 3)] ?? 0;
        this.set(x, y, [0, 1, 2].map((k) => Math.floor(channel(k) + d)));
      }
    }
  }
  /** Seeded stars: faint ones, and a few bright ones with a cross. */
  stars(count, rows) {
    let seed = 2654435761;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const x = Math.floor(rand() * this.w);
      const y = Math.floor(rand() * rows);
      const tone = rand();
      this.set(x, y, rgb(tone < 0.6 ? 'ink-faint' : tone < 0.9 ? 'ink-dim' : 'ink-bright'));
      if (tone > 0.97) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) this.set(x + dx, y + dy, rgb('ink-dim'));
    }
  }
  /** The floor from `y0` down, soil over the night. */
  floor(y0) {
    const near = mix(rgb('void-3'), rgb('dirt'), 0.45);
    this.sky(y0, this.h, [mix(rgb('void-3'), rgb('dirt'), 0.27), near]);
    for (let x = 0; x < this.w; x++) this.set(x, y0, mix(rgb('void-3'), rgb('dirt-hi'), 0.4));
  }
  bitmap(b, x0, y0, color) {
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (b.data[y * b.w + x]) this.set(x0 + x, y0 + y, color);
  }
  /** The saucer as it stands on the ground, its running lights and belly lamps lit. */
  saucer(x0, y0) {
    SAUCER.forEach((row, y) => {
      [...row].forEach((key, x) => {
        const c = SHIP[key];
        if (c) this.set(x0 + x, y0 + y, c);
      });
    });
    for (const x of RIM_LIGHTS) for (const k of [0, 1]) this.set(x0 + x + k, y0 + RIM_Y, rgb('phos'));
    for (const x of BELLY_LAMPS) for (const k of [0, 1]) this.set(x0 + x + k, y0 + BELLY_Y, rgb('phos'));
  }
}

/** A PNG of `art`, each of its pixels drawn `scale` pixels square, cut to `height` if given. */
function png(art, scale, height = art.h * scale) {
  const w = art.w * scale;
  const h = height;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const line = y * (w * 3 + 1) + 1;
    for (let x = 0; x < w; x++) {
      const from = (Math.floor(y / scale) * art.w + Math.floor(x / scale)) * 3;
      raw[line + x * 3] = art.px[from] ?? 0;
      raw[line + x * 3 + 1] = art.px[from + 1] ?? 0;
      raw[line + x * 3 + 2] = art.px[from + 2] ?? 0;
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** The link preview, at 8x: 150 by 79 world pixels, the last row a little short of 630. */
function preview() {
  const art = new Art(150, 79);
  const ground = 66;
  art.sky(0, ground, ['void-0', 'void-1', 'void-2', 'void-3', 'horizon'].map(rgb));
  art.stars(150, ground - 26);
  art.floor(ground);
  const logo = logotype(3);
  const logoX = Math.floor((art.w - logo.w) / 2);
  art.bitmap(logo.outline, logoX, 12, rgb('pad-edge'));
  art.bitmap(logo.face, logoX, 12, rgb('phos'));
  art.bitmap(logo.lit, logoX, 12, rgb('phos-hi'));
  art.saucer(Math.floor((art.w - SAUCER_W) / 2), ground - SAUCER_H + 1);
  return png(art, 8, 630);
}

/** The touch icon, at 3x: the 56-pixel hull fills 168 of its 180 pixels. */
function touchIcon() {
  const art = new Art(60, 60);
  const ground = 42;
  art.sky(0, ground, ['void-0', 'void-1', 'void-2', 'void-3', 'horizon'].map(rgb));
  art.stars(36, ground - 22);
  art.floor(ground);
  art.saucer(2, ground - SAUCER_H + 1);
  return png(art, 3);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'og-image.png'), preview());
writeFileSync(join(out, 'apple-touch-icon.png'), touchIcon());
