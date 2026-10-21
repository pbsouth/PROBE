/**
 * The cast, as pixel sprites. Each sprite is rows of palette keys; '.' is
 * empty. Built by small drawing operations so every frame of a sprite has
 * the same size and the differences between frames read as poses.
 *
 * Palette keys:
 *   k outline      s skin        S skin shade   e eye       w eye glint
 *   a antenna tip  b suit        B suit shade   p held pad  q pad glass
 *   d dome glass   D dome shine  h hull top     m hull      M hull shade
 *   n underside
 */

export type Sprite = readonly string[];

class Grid {
  readonly rows: string[][];
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.rows = Array.from({ length: h }, () => Array<string>(w).fill('.'));
  }
  put(x: number, y: number, c: string): this {
    const row = this.rows[y];
    if (row && x >= 0 && x < this.w) row[x] = c;
    return this;
  }
  span(x0: number, x1: number, y: number, c: string): this {
    for (let x = x0; x <= x1; x++) this.put(x, y, c);
    return this;
  }
  /** A row with an outline pixel at each end and a fill between. */
  band(x0: number, x1: number, y: number, fill: string, edge = 'k'): this {
    return this.span(x0 + 1, x1 - 1, y, fill).put(x0, y, edge).put(x1, y, edge);
  }
  shiftRows(dy: number): this {
    const blank = () => Array<string>(this.w).fill('.');
    const moved = this.rows.map((_, y) => this.rows[y - dy]?.slice() ?? blank());
    moved.forEach((r, y) => (this.rows[y] = r));
    return this;
  }
  done(): Sprite {
    return this.rows.map((r) => r.join(''));
  }
}

/* ------------------------------------------------------------------ alien */

export const ALIEN_W = 11;
export const ALIEN_H = 16;
/** Where its hands hold the pad, from the sprite's top-left. The datapad grows from here. */
export const ALIEN_HANDS = { x: 5, y: 12 } as const;

/** Standing pose, one blank row on top so jumps have room. */
function alienBase(): Grid {
  const g = new Grid(ALIEN_W, ALIEN_H);
  g.put(5, 1, 'a').put(5, 2, 'k'); // antenna
  g.span(3, 7, 3, 'k'); // head
  g.band(2, 8, 4, 's');
  g.band(1, 9, 5, 's');
  g.band(1, 9, 6, 's').put(3, 6, 'w').put(4, 6, 'e').put(6, 6, 'w').put(7, 6, 'e');
  g.band(1, 9, 7, 's').put(3, 7, 'e').put(4, 7, 'e').put(6, 7, 'e').put(7, 7, 'e');
  g.band(2, 8, 8, 's');
  g.band(3, 7, 9, 'S'); // neck
  g.band(2, 8, 10, 'b'); // suit
  g.band(1, 9, 11, 'b');
  g.band(1, 9, 12, 'b').put(0, 12, 's').put(10, 12, 's'); // hands at its sides
  g.band(1, 9, 13, 'b').put(4, 13, 'B').put(6, 13, 'B');
  g.put(2, 14, 'k').put(3, 14, 'b').put(4, 14, 'k').put(6, 14, 'k').put(7, 14, 'b').put(8, 14, 'k');
  g.span(2, 3, 15, 'k').span(7, 8, 15, 'k');
  return g;
}

const closedEyes = (g: Grid, y: number) => g.span(3, 4, y, 'k').span(6, 7, y, 'k').span(3, 4, y + 1, 's').span(6, 7, y + 1, 's');
const handsDown = (g: Grid) => g.put(0, 12, '.').put(10, 12, '.');

export const ALIEN = {
  /** Breathing out. */
  idleA: alienBase().done(),
  /** Breathing in: the chest fills a pixel wider. */
  idleB: alienBase().band(1, 9, 10, 'b').done(),
  /** A deliberate little stride: the far foot stays planted as the near one steps. */
  walkA: (() => {
    const g = alienBase();
    g.span(1, 9, 14, '.').span(1, 9, 15, '.');
    g.put(2, 14, 'k').put(3, 14, 'b').put(4, 14, 'k').put(6, 14, 'k').put(7, 14, 'b').put(8, 14, 'k');
    g.span(1, 3, 15, 'k').span(7, 9, 15, 'k');
    g.put(0, 11, 's').put(0, 12, '.').put(10, 12, '.').put(10, 13, 's');
    return g.done();
  })(),
  /** The other foot passes beneath the body; the antenna leads the movement. */
  walkB: (() => {
    const g = alienBase();
    g.span(1, 9, 14, '.').span(1, 9, 15, '.');
    g.span(3, 5, 14, 'k').put(4, 14, 'b').span(6, 8, 14, 'k').put(7, 14, 'b');
    g.span(3, 5, 15, 'k').span(6, 7, 15, 'k');
    g.put(0, 12, '.').put(0, 13, 's').put(10, 11, 's').put(10, 12, '.');
    g.put(5, 1, '.').put(6, 1, 'a');
    return g.done();
  })(),
  /** Holding a datapad up in front of it. */
  hold: (() => {
    const g = alienBase();
    g.span(0, 10, 11, 'k');
    for (const y of [12, 13]) g.put(0, y, 'k').put(1, y, 's').put(2, y, 'p').span(3, 7, y, 'q').put(8, y, 'p').put(9, y, 's').put(10, y, 'k');
    g.span(1, 9, 14, 'k');
    // eyes down at the pad
    g.span(3, 7, 6, 's').put(3, 7, 'w').put(6, 7, 'w');
    return g.done();
  })(),
  /** A nod: head dips a pixel, eyes close. */
  nod: (() => {
    const g = alienBase();
    const head = new Grid(ALIEN_W, ALIEN_H);
    for (let y = 0; y <= 9; y++) for (let x = 0; x < ALIEN_W; x++) head.put(x, y + 1, g.rows[y]?.[x] ?? '.');
    for (let y = 0; y <= 10; y++) g.rows[y] = head.rows[y]?.slice() ?? [];
    closedEyes(g, 7);
    return g.done();
  })(),
  /** Recoil: eyes wide, arms flung out, antenna knocked sideways. */
  recoil: (() => {
    const g = alienBase();
    g.put(5, 1, '.').put(4, 1, 'a');
    g.put(3, 5, 'w').put(4, 5, 'w').put(6, 5, 'w').put(7, 5, 'w');
    g.span(3, 4, 6, 'e').span(6, 7, 6, 'e');
    handsDown(g);
    g.put(0, 11, 's').put(10, 11, 's');
    return g.done();
  })(),
  /** Shrug: palms up beside its head. */
  shrug: (() => {
    const g = alienBase();
    handsDown(g);
    g.put(0, 8, 's').put(10, 8, 's').put(0, 9, 'k').put(10, 9, 'k').put(1, 10, 'k').put(9, 10, 'k');
    return g.done();
  })(),
  /** Celebration, arms up. */
  cheerA: (() => {
    const g = alienBase();
    handsDown(g);
    closedEyes(g, 6);
    for (let y = 4; y <= 10; y++) g.put(0, y, 'k').put(10, y, 'k');
    g.put(0, 3, 's').put(10, 3, 's');
    return g.done();
  })(),
  /** Celebration, mid-hop. */
  cheerB: (() => {
    const g = alienBase();
    handsDown(g);
    closedEyes(g, 6);
    for (let y = 4; y <= 10; y++) g.put(0, y, 'k').put(10, y, 'k');
    g.put(0, 3, 's').put(10, 3, 's');
    return g.shiftRows(-1).done();
  })(),
} as const satisfies Record<string, Sprite>;

export type AlienFrame = keyof typeof ALIEN;

/* ----------------------------------------------------------------- saucer */

export const SAUCER_W = 33;
export const SAUCER_H = 11;
/** Running lights along the rim: x positions on RIM_Y. */
export const RIM_LIGHTS = [4, 8, 12, 16, 20, 24, 28] as const;
export const RIM_Y = 6;
/** The three underside lamps, twins of the strike lamps on the pad. */
export const BELLY_LAMPS = [10, 16, 22] as const;
export const BELLY_Y = 9;
/** Hatch: centred on HATCH_X, rows HATCH_Y0-HATCH_Y1, up to HATCH_W wide. */
export const HATCH_X = 16;
export const HATCH_Y0 = 5;
export const HATCH_Y1 = 8;
export const HATCH_W = 5;
/** Where the beam leaves the hull. */
export const EMITTER = { x: 16, y: 10 } as const;

export const SAUCER: Sprite = (() => {
  const g = new Grid(SAUCER_W, SAUCER_H);
  g.span(13, 19, 0, 'k');
  g.band(11, 21, 1, 'd').span(13, 14, 1, 'D');
  g.band(10, 22, 2, 'd').put(12, 2, 'D');
  g.band(9, 23, 3, 'd');
  g.span(4, 28, 4, 'k');
  g.band(2, 30, 5, 'h');
  g.band(1, 31, 6, 'h');
  g.band(0, 32, 7, 'm');
  g.band(1, 31, 8, 'M');
  g.band(3, 29, 9, 'n');
  g.span(7, 25, 10, 'k');
  return g.done();
})();

/** The hull a pixel shorter at touchdown: the dome's middle row is pressed out. */
export const SAUCER_SQUASH: Sprite = ['.'.repeat(SAUCER_W), ...SAUCER.filter((_, y) => y !== 2)];

/* ----------------------------------------------------------- passing ship */

/**
 * Another saucer of the fleet, far off: the same dome, hull and running
 * lights as SAUCER, drawn small by hand so it stays readable at a distance.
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
  g.band(7, 13, 1, 'd').span(8, 9, 1, 'D');
  g.band(6, 14, 2, 'd').put(7, 2, 'D');
  g.span(3, 17, 3, 'k');
  g.band(2, 18, 4, 'h');
  g.band(1, 19, 5, 'h');
  g.band(0, 20, 6, 'm');
  g.band(1, 19, 7, 'M');
  g.span(5, 15, 8, 'k');
  return g.done();
})();

/* ------------------------------------------------------------------ props */

/** A lattice radio mast, seeded onto some horizons. Its top pixel blinks. */
export const MAST: Sprite = (() => {
  const g = new Grid(5, 18);
  for (let y = 1; y < 18; y++) {
    const half = Math.floor(y / 7);
    g.put(2 - half, y, 'k').put(2 + half, y, 'k');
    if (y % 3 === 0) g.span(2 - half, 2 + half, y, 'k');
  }
  g.put(2, 0, 'k');
  return g.done();
})();
