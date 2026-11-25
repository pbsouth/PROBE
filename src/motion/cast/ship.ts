/**
 * The ship: a saucer with a glass dome, a roof dish, seven rim lamps, three
 * belly lamps, three legs on foot pads and a fold-down ramp. It is the
 * round's scoreboard: the rim lamps are the seven prompts and the belly lamps
 * the three strikes, and the scene lights both over the sprite in their own
 * colours. The dish and the ramp are not in the hull sprite either: the scene
 * draws the dish's current frame at `DISH`, and opens the hatch and lets the
 * ramp down under it.
 *
 * Lit from the upper left, like the rest of the cast. Palette keys (shared
 * with the rest of the cast, see `sprites.ts`):
 *   k outline      l hull, lit    h hull        m hull, shaded
 *   M hull, deep   n underside    d dome glass  D dome shine
 *   g dome, deep   r the warm light inside the ramp
 */
import { Grid, type Sprite } from '../grid';

export const SAUCER_W = 72;
export const SAUCER_H = 26;

/** Every lamp on the hull is this many pixels wide from its x, at full size. */
export const LAMP_W = 2;

/** The rim lamps, one per prompt, on RIM_Y: evenly spaced and mirrored about the hull's middle. */
export const RIM_LIGHTS = [5, 15, 25, 35, 45, 55, 65] as const;
/** The rim: the hull's widest row. */
export const RIM_Y = 14;
/** The three belly lamps, twins of the strike lamps on the pad, on BELLY_Y. */
export const BELLY_LAMPS = [23, 35, 47] as const;
export const BELLY_Y = 20;

/**
 * The ramp's opening, in the belly under the middle belly lamp: columns
 * HATCH_X to HATCH_X + HATCH_W - 1, rows HATCH_Y0 to HATCH_Y1. The ramp
 * folds down from HATCH_Y1 to the ground.
 */
export const HATCH_X = 31;
export const HATCH_W = 10;
export const HATCH_Y0 = 21;
export const HATCH_Y1 = 21;

/** Where the beam leaves the hull. */
export const EMITTER = { x: 36, y: 21 } as const;

/** The three foot pads, first and last column, on the bottom row: left, the rear leg in the middle, right. */
export const LEGS = [[12, 20], [31, 40], [51, 59]] as const;

/** The roof dish's top-left: on the dome's right shoulder, on a mast the hull carries. */
export const DISH = { x: 50, y: 0 } as const;

/** Each row of the hull from the dome's foot down: y, first column, and its fill (the last column mirrors the first). */
const HULL_ROWS = [
  [10, 10, 'h'],
  [11, 6, 'h'],
  [12, 3, 'h'],
  [13, 1, 'h'],
  [RIM_Y, 0, 'm'],
  [15, 1, 'M'],
  [16, 3, 'M'],
  [17, 6, 'M'],
  [18, 10, 'n'],
  [19, 14, 'n'],
  [BELLY_Y, 18, 'n'],
  [21, 21, 'n'],
] as const;

export const SAUCER: Sprite = (() => {
  const g = new Grid(SAUCER_W, SAUCER_H);
  const mirror = (x: number) => SAUCER_W - 1 - x;

  // The dome: shine high on the lit side and a glint low on the far one, the glass deepening toward its foot and its far edge.
  g.span(30, 41, 0, 'k');
  g.band(27, 44, 1, 'd').span(30, 32, 1, 'D');
  g.band(25, 46, 2, 'd').span(28, 29, 2, 'D').span(44, 45, 2, 'g');
  g.band(24, 47, 3, 'd').put(26, 3, 'D').span(44, 46, 3, 'g');
  g.band(23, 48, 4, 'd').span(43, 47, 4, 'g').put(42, 4, 'D');
  g.band(23, 48, 5, 'd').span(41, 47, 5, 'g');
  g.band(22, 49, 6, 'g').span(24, 33, 6, 'd');
  g.band(22, 49, 7, 'g');
  // The collar the dome sits in, catching the light, and the dish's mast beside it.
  g.band(19, 52, 8, 'h').span(20, 34, 8, 'l').span(46, 51, 8, 'm');
  for (let y = 5; y <= 8; y++) g.put(53, y, 'k');

  // The hull: an outline over its top, lit along the upper left and shaded to the right, deepening below the rim.
  g.span(15, mirror(15), 9, 'k');
  for (const [y, x0, fill] of HULL_ROWS) g.band(x0, mirror(x0), y, fill);
  g.span(13, 30, 10, 'l');
  g.span(8, 20, 11, 'l').span(52, 64, 11, 'm');
  g.span(4, 10, 12, 'l').span(56, 67, 12, 'm');
  g.span(2, 4, 13, 'l').span(60, 69, 13, 'm');
  // The rim's lower lip, lit on the left, and a dark seat under each rim lamp.
  g.span(2, 12, 15, 'm').span(4, 14, 16, 'm').span(7, 11, 17, 'm');
  g.span(50, 60, 10, 'm');
  for (const x of RIM_LIGHTS) g.span(x - 1, x + LAMP_W, RIM_Y + 1, 'n');
  g.span(24, mirror(24), 22, 'k');

  // The legs: a strut out and down from the belly to each foot pad, the rear one straight down in the middle.
  const strut = (x: number, y: number) => g.put(x, y, 'k').span(x + 1, x + 2, y, 'M').put(x + 3, y, 'k');
  for (const [x, y] of [[19, 23], [16, 24]] as const) strut(x, y).put(mirror(x + 3), y, 'k').span(mirror(x + 2), mirror(x + 1), y, 'M').put(mirror(x), y, 'k');
  strut(34, 23);
  strut(34, 24);
  for (const [x0, x1] of LEGS) g.put(x0, 25, 'k').span(x0 + 1, x1 - 1, 25, 'M').put(x1, 25, 'k');
  return g.done();
})();

/** The hull a pixel shorter at touchdown: the dome's middle row is pressed out. */
export const SAUCER_SQUASH: Sprite = ['.'.repeat(SAUCER_W), ...SAUCER.filter((_, y) => y !== 2)];

/** How many rows higher the stretch carries the hull, and everything the scene draws on it, than the rest pose. */
export const STRETCH_RISE = 1;

/**
 * The frame before contact, reaching for the ground: the same size as the
 * rest pose, its legs a row longer under a hull a row higher (one dome row
 * gives way). The scene draws it one to one, and lifts the lamps and the
 * hatch by STRETCH_RISE with the hull.
 */
export const SAUCER_STRETCH: Sprite = [
  ...SAUCER.slice(0, 3),
  ...SAUCER.slice(3 + STRETCH_RISE, 23),
  ...Array<string>(STRETCH_RISE).fill(SAUCER[23] as string),
  ...SAUCER.slice(23),
];

/**
 * The ramp let down from the hatch, a row at a time from HATCH_Y1 + 1 to the
 * ground: lit warm near the hatch, the hull's own grey further out, widening
 * toward the viewer. Full width, so it lands on the hull's own columns.
 */
export const RAMP: Sprite = (() => {
  const g = new Grid(SAUCER_W, SAUCER_H - 1 - HATCH_Y1);
  const fills = ['r', 'r', 'h', 'm'] as const;
  fills.forEach((fill, y) => g.band(HATCH_X - 1 - y, HATCH_X + HATCH_W + y, y, fill));
  // The near edge, lit.
  g.span(HATCH_X - 1, HATCH_X + 2, 2, 'l');
  return g.done();
})();

/**
 * The roof dish, turning: face on, turned away, edge on, and its back. Each
 * frame ends in the top of its mast, which the hull carries on down.
 */
export const DISH_FRAMES: readonly Sprite[] = [
  ['.kkkkk.', 'klllhhk', 'kmhhhmk', '.kkmkk.', '...k...'],
  ['..kkkk.', '.klhhk.', '.kmhmk.', '..kmk..', '...k...'],
  ['...kk..', '...lk..', '...hk..', '..kmk..', '...k...'],
  ['.kkkk..', '.kmMMk.', '.kMMMk.', '..kMk..', '...k...'],
];

/* ----------------------------------------------------------- passing ship */

/**
 * Another ship of the fleet, far off: the same dome, hull tones and rim
 * lamps as SAUCER, drawn small by hand so it stays readable at a distance.
 */
export const MINI_W = 21;
export const MINI_H = 9;
/** Running lights along its rim: x positions on MINI_RIM_Y. */
export const MINI_RIM = [3, 6, 9, 11, 14, 17] as const;
export const MINI_RIM_Y = 5;
/** Where its engine glows, from the sprite's top-left: just under the hull. */
export const MINI_ENGINE = { x: 10, y: 9 } as const;

export const SAUCER_MINI: Sprite = (() => {
  const g = new Grid(MINI_W, MINI_H);
  g.span(8, 12, 0, 'k');
  g.band(7, 13, 1, 'd').put(8, 1, 'D').put(12, 1, 'g');
  g.band(6, 14, 2, 'g').span(7, 9, 2, 'd');
  g.span(3, 17, 3, 'k');
  g.band(1, 19, 4, 'h').span(2, 7, 4, 'l').span(15, 18, 4, 'm');
  g.band(0, 20, MINI_RIM_Y, 'm');
  g.band(1, 19, 6, 'M');
  g.band(4, 16, 7, 'n');
  g.span(6, 14, 8, 'k');
  return g.done();
})();
