/**
 * The cast, as pixel sprites. Each sprite is rows of palette keys; '.' is
 * empty. Built by small drawing operations so every frame of a sprite has
 * the same size and the differences between frames read as poses.
 *
 * Palette keys:
 *   k outline      s skin        S skin shade   e eye       w eye glint
 *   b suit         B suit shade  p held pad     q pad glass
 *   d dome glass   D dome shine  g dome foot    h hull top  l hull highlight
 *   m hull         M hull shade  n underside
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
  /** Moves rows y0-y1 down by `dy`, over whatever is there; what they leave behind is empty. */
  moveRows(y0: number, y1: number, dy: number): this {
    const block = this.rows.slice(y0, y1 + 1).map((r) => r.slice());
    for (let y = y0; y <= y1; y++) this.rows[y] = Array<string>(this.w).fill('.');
    block.forEach((row, i) => row.forEach((c, x) => c !== '.' && this.put(x, y0 + i + dy, c)));
    return this;
  }
  /** Moves the same rows sideways by `dx`. */
  moveCols(y0: number, y1: number, dx: number): this {
    for (let y = y0; y <= y1; y++) {
      const row = this.rows[y]?.slice() ?? [];
      this.rows[y] = Array<string>(this.w).fill('.');
      row.forEach((c, x) => c !== '.' && this.put(x + dx, y, c));
    }
    return this;
  }
  done(): Sprite {
    return this.rows.map((r) => r.join(''));
  }
}

/* ------------------------------------------------------------------ alien */

export const ALIEN_W = 18;
export const ALIEN_H = 27;
/** Where its hands hold the pad, from the sprite's top-left. The datapad grows from here. */
export const ALIEN_HANDS = { x: 9, y: 20 } as const;
/** The top of its head, from the sprite's top-left: the rows above are room for raised hands. */
export const ALIEN_HEAD_Y = 4;
/** How far it sinks through the hatch to be gone from view. */
export const ALIEN_SINK = 16;

/** Each row of the head: y, first and last column. */
const HEAD_ROWS = [[5, 4, 13], [6, 3, 14], [7, 2, 15], [8, 2, 15], [9, 2, 15], [10, 2, 15], [11, 3, 14], [12, 4, 13]] as const;

type Face = (g: Grid) => void;

/** Big dark eyes, each with a glint, `dx` columns off centre and `dy` rows down. */
const openEyes = (dx = 0, dy = 0): Face => (g) => {
  const y = 8 + dy;
  g.span(5 + dx, 7 + dx, y, 'e').span(10 + dx, 12 + dx, y, 'e');
  g.span(4 + dx, 7 + dx, y + 1, 'e').span(10 + dx, 13 + dx, y + 1, 'e');
  g.span(5 + dx, 7 + dx, y + 2, 'e').span(10 + dx, 12 + dx, y + 2, 'e');
  g.put(5 + dx, y, 'w').put(10 + dx, y, 'w');
};
/** Shut, in a flat line. */
const shutEyes: Face = (g) => {
  g.span(4, 7, 9, 'k').span(10, 13, 9, 'k');
};
/** Shut with glee: two arcs. */
const gladEyes: Face = (g) => {
  g.span(5, 6, 8, 'k').span(11, 12, 8, 'k').put(4, 9, 'k').put(7, 9, 'k').put(10, 9, 'k').put(13, 9, 'k');
};
/** Wide open: the whole eye is dark, with a glint up top. */
const wideEyes: Face = (g) => {
  g.span(5, 7, 7, 'e').span(10, 12, 7, 'e');
  openEyes()(g);
  g.put(5, 7, 'w').put(10, 7, 'w').put(5, 8, 'e').put(10, 8, 'e');
};
/** Lids half down. */
const lowEyes: Face = (g) => {
  openEyes()(g);
  g.span(4, 7, 8, 'k').span(10, 13, 8, 'k').put(5, 9, 'e').put(10, 9, 'e');
};

/** Standing pose, lit from the upper left, with blank rows above the head so jumps have room. */
function alienBase(face: Face = openEyes()): Grid {
  const g = new Grid(ALIEN_W, ALIEN_H);
  g.span(6, 11, 4, 'k');
  for (const [y, x0, x1] of HEAD_ROWS) g.band(x0, x1, y, 's').span(x1 - 2, x1 - 1, y, 'S');
  g.band(6, 11, 13, 'S').band(7, 10, 14, 'S'); // chin and neck
  face(g);
  g.band(6, 11, 15, 'b'); // shoulders
  for (let y = 16; y <= 21; y++) g.band(4, 13, y, 'b').span(11, 12, y, 'B'); // suit
  g.span(5, 12, 21, 'B');
  for (let y = 22; y <= 24; y++) g.band(5, 8, y, 'b').band(9, 12, y, 'b').put(7, y, 'B').put(11, y, 'B'); // legs
  g.band(4, 8, 25, 'B').band(9, 13, 25, 'B').span(4, 8, 26, 'k').span(9, 13, 26, 'k'); // boots
  armsDown(g);
  return g;
}

/** Arms at its sides, two-pixel hands hanging at the hips. */
function armsDown(g: Grid, leftDrop = 0, rightDrop = 0): void {
  for (let y = 16; y <= 20; y++) g.put(1, y + leftDrop, 'k').span(2, 3, y + leftDrop, 'b').span(14, 15, y + rightDrop, 'B').put(16, y + rightDrop, 'k');
  g.span(1, 3, 16 + leftDrop - 1, '.').span(14, 16, 16 + rightDrop - 1, '.');
  g.put(1, 21 + leftDrop, 'k').span(2, 3, 21 + leftDrop, 's').put(1, 22 + leftDrop, 'k').span(2, 3, 22 + leftDrop, 's');
  g.span(14, 15, 21 + rightDrop, 'S').put(16, 21 + rightDrop, 'k').span(14, 15, 22 + rightDrop, 'S').put(16, 22 + rightDrop, 'k');
  g.span(2, 3, 23 + leftDrop, 'k').span(14, 15, 23 + rightDrop, 'k');
}

function clearArm(g: Grid, side: 'left' | 'right'): Grid {
  for (let y = 14; y <= 24; y++) {
    if (side === 'left') g.span(0, 3, y, '.');
    else g.span(14, 17, y, '.');
  }
  return g;
}
const clearArms = (g: Grid) => clearArm(clearArm(g, 'left'), 'right');

/** An arm straight up beside the head, its hand `top` rows from the sprite's top. */
function armUp(g: Grid, side: 'left' | 'right', top = 3): Grid {
  const [edge, fill, skin] = side === 'left' ? [0, 1, 's'] : [17, 16, 'S'];
  const tone = side === 'left' ? 'b' : 'B';
  g.put(edge, top, skin).put(fill, top, skin).put(edge, top + 1, skin).put(fill, top + 1, skin);
  for (let y = top + 2; y <= 16; y++) g.put(edge, y, 'k').put(fill, y, tone);
  return side === 'left' ? g.span(1, 3, 16, 'b') : g.span(14, 16, 16, 'B');
}

/** The head (and whatever overlaps it) sinks `dy` rows into the shoulders. */
const dropHead = (g: Grid, dy: number) => g.moveRows(0, 14, dy);

/** Boots mid-stride: `front` reaches out and plants, the other trails a row off the ground. */
function stride(g: Grid, front: 'left' | 'right'): Grid {
  for (let y = 22; y <= 26; y++) g.span(2, 15, y, '.');
  const leg = (x0: number, dy: number) => {
    for (let y = 22; y <= 24 + dy; y++) g.band(x0, x0 + 3, y, 'b').put(x0 + 2, y, 'B');
    g.band(x0 - 1, x0 + 3, 25 + dy, 'B').span(x0 - 1, x0 + 3, 26 + dy, 'k');
  };
  if (front === 'left') {
    leg(10, -1);
    leg(4, 0);
  } else {
    leg(5, -1);
    leg(11, 0);
  }
  return g;
}

/** Legs together under the body, the whole figure a pixel higher on the passing step. */
function passing(g: Grid, leading: 'left' | 'right'): Grid {
  for (let y = 22; y <= 26; y++) g.span(2, 15, y, '.');
  for (let y = 22; y <= 24; y++) g.band(6, 11, y, 'b').put(9, y, 'k').put(10, y, 'B');
  g.band(5, 12, 25, 'B').span(5, 12, 26, 'k');
  if (leading === 'left') g.span(5, 8, 25, 'B').put(5, 25, 'k');
  return g;
}

export const ALIEN = {
  /** Breathing out. */
  idleA: alienBase().done(),
  /** Breathing in: the shoulders fill out. */
  idleB: alienBase().band(5, 12, 15, 'b').done(),
  /** A blink: one breath in a while, seeded. */
  blink: alienBase(shutEyes).done(),
  /** A four-frame stride. The left boot leads, and the arms swing against it. */
  walkA: (() => {
    const g = stride(clearArms(alienBase()), 'left');
    armsDown(g, 0, -1);
    return g.done();
  })(),
  /** Passing: the body rides a pixel higher here. */
  walkB: (() => {
    const g = passing(clearArms(alienBase()), 'right');
    armsDown(g);
    return g.done();
  })(),
  /** The right boot leads. */
  walkC: (() => {
    const g = stride(clearArms(alienBase()), 'right');
    armsDown(g, -1, 0);
    return g.done();
  })(),
  /** Passing the other way. */
  walkD: (() => {
    const g = passing(clearArms(alienBase()), 'left');
    armsDown(g);
    return g.done();
  })(),
  /** The pad folded small in both hands, held at its chest, eyes down at it. The suit stays a suit. */
  hold: (() => {
    const g = clearArms(alienBase(openEyes(0, 1)));
    for (let y = 16; y <= 19; y++) g.put(1, y, 'k').span(2, 3, y, 'b').span(14, 15, y, 'B').put(16, y, 'k');
    g.span(1, 3, 15, '.').span(14, 16, 15, '.');
    g.put(2, 20, 'k').put(3, 20, 'b').put(14, 20, 'B').put(15, 20, 'k');
    g.span(3, 4, 21, 'k').span(13, 14, 21, 'k');
    g.span(5, 12, 18, 'k');
    for (const y of [19, 20]) g.put(4, y, 's').put(5, y, 'k').span(6, 11, y, 'q').put(12, y, 'k').put(13, y, 'S');
    g.span(5, 12, 21, 'k');
    return g.done();
  })(),
  /** A look down at the pad in your hands: it has none of its own now. */
  lookDown: alienBase(openEyes(0, 1)).done(),
  /** A nod: the head dips two pixels, eyes shut. */
  nod: dropHead(alienBase(shutEyes), 2).done(),
  /** Recoil: it leans two pixels away, eyes wide, arms flung out. */
  recoil: (() => {
    const g = clearArms(alienBase(wideEyes));
    g.moveCols(4, 21, -2);
    g.span(0, 1, 18, 'b').span(0, 0, 17, 's').span(0, 0, 16, 's');
    g.span(12, 15, 18, 'B').put(16, 18, 'B').put(17, 17, 'S').put(17, 16, 'S').put(17, 18, 'B');
    return g.done();
  })(),
  /** Shrug: palms up beside its head. */
  shrug: (() => {
    const g = clearArms(alienBase(openEyes(0, 0)));
    g.span(1, 3, 16, 'b').span(14, 16, 16, 'B');
    g.span(0, 1, 15, 'b').span(16, 17, 15, 'B').span(0, 1, 14, 's').span(16, 17, 14, 'S');
    return g.done();
  })(),
  /** Celebration, arms up. */
  cheerA: armUp(armUp(clearArms(alienBase(gladEyes)), 'left'), 'right').done(),
  /** Celebration, mid-hop. */
  cheerB: armUp(armUp(clearArms(alienBase(gladEyes)), 'left'), 'right').shiftRows(-2).done(),
  /** One arm thrown up, eyes shut with glee. Mirrored, it is the other arm: a dance. */
  waveA: armUp(clearArm(alienBase(gladEyes), 'left'), 'left').done(),
  /** The raised hand dips two pixels, mid-wave. */
  waveB: armUp(clearArm(alienBase(gladEyes), 'left'), 'left', 5).done(),
  /** Eyes slid left: half of a head shake. */
  lookL: alienBase(openEyes(-1)).done(),
  /** Eyes slid right: the other half. */
  lookR: alienBase(openEyes(1)).done(),
  /** Crestfallen: the head drops two pixels, lids half down, hands hanging low. */
  slump: (() => {
    const g = clearArms(dropHead(alienBase(lowEyes), 2));
    armsDown(g, 1, 1);
    return g.done();
  })(),
} as const satisfies Record<string, Sprite>;

export type AlienFrame = keyof typeof ALIEN;

/* ----------------------------------------------------------------- saucer */

export const SAUCER_W = 56;
export const SAUCER_H = 19;
/** Running lights along the rim, two pixels wide: x positions on RIM_Y. */
export const RIM_LIGHTS = [3, 9, 15, 21, 27, 33, 39, 45, 51] as const;
export const RIM_Y = 9;
/** The three underside lamps, two pixels wide, twins of the strike lamps on the pad. */
export const BELLY_LAMPS = [15, 27, 39] as const;
export const BELLY_Y = 14;
/** Hatch: centred on HATCH_X, rows HATCH_Y0-HATCH_Y1, up to HATCH_W wide. */
export const HATCH_X = 28;
export const HATCH_Y0 = 7;
export const HATCH_Y1 = 14;
export const HATCH_W = 8;
/** Where the beam leaves the hull. */
export const EMITTER = { x: 28, y: 15 } as const;
/** The two skids: first and last column, on the bottom row. */
export const SKIDS = [[9, 19], [36, 46]] as const;

export const SAUCER: Sprite = (() => {
  const g = new Grid(SAUCER_W, SAUCER_H);
  // The dome: two shine pixels up on the lit side, a second low on the far one, a reflection along its foot.
  g.span(20, 35, 0, 'k');
  g.band(18, 37, 1, 'd').span(21, 22, 1, 'D');
  g.band(16, 39, 2, 'd').put(19, 2, 'D');
  g.band(15, 40, 3, 'd').put(36, 3, 'D');
  g.band(14, 41, 4, 'g');
  // The hull, lit along its upper left.
  g.span(9, 46, 5, 'k');
  g.band(6, 49, 6, 'h').span(9, 22, 6, 'l');
  g.band(4, 51, 7, 'h').span(6, 12, 7, 'l');
  g.band(2, 53, 8, 'h').span(3, 6, 8, 'l');
  g.band(1, 54, RIM_Y, 'm');
  g.band(0, 55, 10, 'm');
  g.band(0, 55, 11, 'M');
  g.band(1, 54, 12, 'M');
  g.band(3, 52, 13, 'n');
  g.band(6, 49, 14, 'n');
  // A housing under each running light.
  for (const x of RIM_LIGHTS) g.span(x - 1, x + 2, RIM_Y + 1, 'n');
  g.span(9, 46, 15, 'k');
  // Struts and skids.
  g.span(14, 15, 16, 'k').span(40, 41, 16, 'k').span(13, 14, 17, 'k').span(41, 42, 17, 'k');
  for (const [x0, x1] of SKIDS) g.span(x0, x1, 18, 'k');
  return g.done();
})();

/** The hull a pixel shorter at touchdown: the dome's middle row is pressed out. */
export const SAUCER_SQUASH: Sprite = ['.'.repeat(SAUCER_W), ...SAUCER.filter((_, y) => y !== 2)];

/** The frame before contact: a row taller, as if reaching for the ground. Drawn a row higher. */
export const SAUCER_STRETCH: Sprite = [...SAUCER.slice(0, 3), SAUCER[2] as string, ...SAUCER.slice(3)];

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
