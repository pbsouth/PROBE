/**
 * The cast, as pixel sprites. Each sprite is rows of palette keys; '.' is
 * empty. Built by small drawing operations so every frame of a sprite has
 * the same size and the differences between frames read as poses.
 *
 * Palette keys:
 *   k outline      s skin        S skin shade   e eye       w eye glint
 *   b suit         B suit shade  p held pad     q pad glass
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

/** Standing pose, with blank rows above the head so jumps have room. */
function alienBase(): Grid {
  const g = new Grid(ALIEN_W, ALIEN_H);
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
  /** The other foot passes beneath the body. */
  walkB: (() => {
    const g = alienBase();
    g.span(1, 9, 14, '.').span(1, 9, 15, '.');
    g.span(3, 5, 14, 'k').put(4, 14, 'b').span(6, 8, 14, 'k').put(7, 14, 'b');
    g.span(3, 5, 15, 'k').span(6, 7, 15, 'k');
    g.put(0, 12, '.').put(0, 13, 's').put(10, 11, 's').put(10, 12, '.');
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
  /** Recoil: eyes wide, arms flung out. */
  recoil: (() => {
    const g = alienBase();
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
  /** One arm thrown up, eyes shut with glee. Mirrored, it is the other arm: a dance. */
  waveA: (() => {
    const g = alienBase();
    g.put(0, 12, '.');
    closedEyes(g, 6);
    for (let y = 4; y <= 10; y++) g.put(0, y, 'k');
    g.put(0, 3, 's');
    return g.done();
  })(),
  /** The raised hand dips a pixel, mid-wave. */
  waveB: (() => {
    const g = alienBase();
    g.put(0, 12, '.');
    closedEyes(g, 6);
    for (let y = 5; y <= 10; y++) g.put(0, y, 'k');
    g.put(0, 4, 's');
    return g.done();
  })(),
  /** Eyes slid left: half of a head shake. */
  lookL: (() => {
    const g = alienBase();
    for (const y of [6, 7]) g.span(2, 8, y, 's');
    g.put(2, 6, 'w').put(3, 6, 'e').put(5, 6, 'w').put(6, 6, 'e');
    g.span(2, 3, 7, 'e').span(5, 6, 7, 'e');
    return g.done();
  })(),
  /** Eyes slid right: the other half. */
  lookR: (() => {
    const g = alienBase();
    for (const y of [6, 7]) g.span(2, 8, y, 's');
    g.put(4, 6, 'w').put(5, 6, 'e').put(7, 6, 'w').put(8, 6, 'e');
    g.span(4, 5, 7, 'e').span(7, 8, 7, 'e');
    return g.done();
  })(),
  /** Crestfallen: the head drops a pixel, lids half down, hands hanging low. */
  slump: (() => {
    const g = alienBase();
    const head = new Grid(ALIEN_W, ALIEN_H);
    for (let y = 0; y <= 9; y++) for (let x = 0; x < ALIEN_W; x++) head.put(x, y + 1, g.rows[y]?.[x] ?? '.');
    for (let y = 0; y <= 10; y++) g.rows[y] = head.rows[y]?.slice() ?? [];
    g.span(3, 4, 7, 'k').span(6, 7, 7, 'k').span(3, 4, 8, 'e').span(6, 7, 8, 'e');
    handsDown(g);
    g.put(0, 13, 's').put(10, 13, 's');
    return g.done();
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

/*
 * The desert, at the ship's scale: if the saucer is about 18 m across (33 px),
 * a grown saguaro stands 6 to 8 m (11 to 15 px), and ones further off look
 * smaller still. Lit from the upper left, like the rest of the world.
 *
 * Desert palette keys:
 *   C cactus, lit side   c cactus   K cactus, shade side   f flower
 *   h stone, lit top     r stone    s shadow cast on the ground
 *   B brush, lit         b brush
 */

/**
 * A saguaro `h` px tall. Each arm is given by its elbow's height above the
 * ground, or null for none. Tall ones get a 3 px trunk and 2 px arms.
 */
export function saguaro(h: number, left: number | null, right: number | null): Sprite {
  const big = h >= 11;
  const trunk = big ? 3 : 2;
  const arm = big ? 2 : 1;
  const reach = arm + 1;
  const g = new Grid(trunk + reach * 2, h);
  const t0 = reach;
  for (let y = 1; y < h; y++) {
    g.put(t0, y, 'C').span(t0 + 1, t0 + trunk - 2, y, 'c').put(t0 + trunk - 1, y, 'K');
  }
  g.span(t0 + (big ? 1 : 0), t0 + trunk - 2, 0, big ? 'c' : 'C');
  const raise = (elbow: number | null, side: 'left' | 'right') => {
    if (elbow === null) return;
    const ye = h - 1 - elbow;
    const top = Math.max(1, ye - Math.max(2, Math.round(ye * 0.55)));
    const x0 = side === 'left' ? 0 : t0 + trunk + 1;
    const [gapX, outer, inner] = side === 'left' ? [t0 - 1, 'C', 'c'] : [t0 + trunk, 'K', 'c'];
    for (let dy = 0; dy < arm; dy++) g.span(Math.min(x0, gapX), Math.max(x0 + arm - 1, gapX), ye + dy, dy === arm - 1 && big ? 'K' : 'c');
    for (let y = top + (big ? 1 : 0); y < ye + (big ? 1 : 0); y++) {
      if (arm === 1) g.put(x0, y, side === 'left' ? 'C' : 'c');
      else g.put(side === 'left' ? x0 : x0 + 1, y, outer).put(side === 'left' ? x0 + 1 : x0, y, inner);
    }
    if (big) g.put(side === 'left' ? x0 + 1 : x0, top, 'c');
  };
  raise(left, 'left');
  raise(right, 'right');
  return g.done();
}

/** Squat barrel cacti for the near ground, small to large, each with a flower on its crown. */
export const BARRELS: readonly Sprite[] = [
  ['.f.', 'CcK', 'CcK'],
  ['..f..', '.CcK.', 'CccK.', 'CccK.'],
];

/** Stones half sunk in the sand, small to large, throwing a short shadow to the right. */
export const STONES: readonly Sprite[] = [
  ['hrs'],
  ['.hr.', 'hrrs'],
  ['.hhr..', 'hrrrr.', 'rrrrrs'],
];

/** Large stones in the foreground, in silhouette: `h` catches the sky along the top. */
export const NEAR_STONES: readonly Sprite[] = [
  ['...hhhh...', '..hrrrrrr.', '.hrrrrrrrr', 'hrrrrrrrrr', 'rrrrrrrrrr'],
  ['..hhh...', '.hrrrrr.', 'hrrrrrrr', 'rrrrrrrr'],
  ['.hh..', 'hrrr.', 'rrrrr'],
];

/** Dry brush, small to large: loose and airy, so it never reads as a solid lump. */
export const BRUSH: readonly Sprite[] = [
  ['.B.b', 'bBbb'],
  ['.b.Bb.', 'bBbbbb', '.bbbb.'],
];
