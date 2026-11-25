/**
 * The cast, as pixel sprites. Each sprite is rows of palette keys; '.' is
 * empty. Built by small drawing operations (`Grid`) so every frame of a
 * sprite has the same size and the differences between frames read as poses.
 * The ship lives in `cast/ship.ts` and is re-exported here.
 *
 * Palette keys:
 *   k outline      s skin        S skin shade   e eye       w eye glint
 *   b suit         B suit shade  p held pad     q pad glass
 *   l hull, lit    h hull        m hull, shaded M hull, deep
 *   n underside    d dome glass  D dome shine   g dome, deep
 *   r ramp light
 */
import { Grid, type Sprite } from './grid';

export { Grid, type Sprite } from './grid';
export {
  BELLY_LAMPS,
  BELLY_Y,
  DISH,
  DISH_FRAMES,
  EMITTER,
  HATCH_W,
  HATCH_X,
  HATCH_Y0,
  HATCH_Y1,
  LAMP_W,
  LEGS,
  MINI_ENGINE,
  MINI_H,
  MINI_RIM,
  MINI_RIM_Y,
  MINI_W,
  RAMP,
  RIM_LIGHTS,
  RIM_Y,
  SAUCER,
  SAUCER_H,
  SAUCER_MINI,
  SAUCER_SQUASH,
  SAUCER_STRETCH,
  SAUCER_W,
  STRETCH_RISE,
} from './cast/ship';

/* ------------------------------------------------------------------ alien */

export const ALIEN_W = 18;
export const ALIEN_H = 27;
/** Where its hands hold the pad, from the sprite's top-left. The datapad grows from here. */
export const ALIEN_HANDS = { x: 9, y: 20 } as const;
/** The top of its head, from the sprite's top-left: the rows above are room for raised hands. */
export const ALIEN_HEAD_Y = 4;
/** How far it sinks through the hatch to be gone from view: its whole height from the top of its head. */
export const ALIEN_SINK = ALIEN_H - ALIEN_HEAD_Y;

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

/** A knee raised: that leg's boot comes `n` rows off the ground and its shin shortens under the suit. */
function liftLeg(g: Grid, side: 'left' | 'right', n: number): Grid {
  const [x0, x1] = side === 'left' ? [4, 8] : [9, 13];
  for (let y = 22; y <= 26; y++) for (let x = x0; x <= x1; x++) g.put(x, y, y + n <= 26 ? (g.rows[y + n]?.[x] ?? '.') : '.');
  return g;
}

/** Its left hand on its hip, the elbow out to the side. */
function handOnHip(g: Grid): Grid {
  clearArm(g, 'left');
  g.put(1, 16, 'k').span(2, 3, 16, 'b');
  g.put(0, 17, 'k').span(1, 2, 17, 'b').put(3, 17, 'k');
  g.put(0, 18, 'k').put(1, 18, 'b').put(2, 18, 'k');
  g.put(0, 19, 'k').put(1, 19, 'b').put(2, 19, 'b').put(3, 19, 'k');
  g.put(1, 20, 'k').put(2, 20, 'b').put(3, 20, 's');
  g.put(2, 21, 'k').put(3, 21, 's');
  return g.put(3, 22, 'k');
}

/**
 * Its right hand up at its chin: the forearm rises past the shoulder from an
 * elbow held out at its side. Columns 11-17 from row 12 down, '.' untouched.
 */
const CHIN_HAND = [
  '...k...',
  'kSSk...',
  'SSSk...',
  'kBBk...',
  'kBBkBBk',
  'kBBkBBk',
  'kBBBBBk',
  'Bkkkkk.',
] as const;

function handToChin(g: Grid): Grid {
  clearArm(g, 'right');
  CHIN_HAND.forEach((row, i) => [...row].forEach((c, dx) => c !== '.' && g.put(11 + dx, 12 + i, c)));
  return g;
}

/** Its left hand over its left eye, the arm folded up from the shoulder. Drawn after the head has dropped `drop` rows. */
function palmOverEye(g: Grid, drop: number): Grid {
  clearArm(g, 'left');
  const top = 8 + drop;
  // The palm, in the shade it casts on its face, outlined where it leaves the face.
  for (let y = top; y <= top + 3; y++) g.span(3, 7, y, 'S');
  g.span(3, 7, top - 1, 'k').put(2, top, 'k').put(2, top + 1, 'k').put(8, top + 1, 'k').put(8, top + 2, 'k').span(4, 7, top + 4, 'k');
  // The wrist and forearm down to the elbow, then the upper arm back to the shoulder.
  for (let y = top + 2; y <= 16; y++) g.put(1, y, 'k').span(2, 3, y, 'b').put(4, y, y >= 16 ? 'k' : (g.rows[y]?.[4] ?? '.'));
  return g.span(1, 3, 17, 'k');
}

export const ALIEN = {
  /** Breathing out. */
  idleA: alienBase().done(),
  /** Breathing in: the shoulders fill out and the hands rise with them. */
  idleB: (() => {
    const g = clearArms(alienBase());
    armsDown(g, -1, -1);
    return g.band(5, 12, 15, 'b').done();
  })(),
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
  /** Celebration, one arm thrown up, the other fist pumped by its cheek, a boot kicked up. */
  cheerC: liftLeg(armUp(armUp(clearArms(alienBase(gladEyes)), 'left'), 'right', 10), 'right', 1).done(),
  /** It makes a note of it: a hand up at its chin, eyes up and to the side. */
  note: handToChin(alienBase(openEyes(-1, -1))).done(),
  /** The third strike: the head drops, lids half down, its left hand over its eye. */
  facepalm: palmOverEye(dropHead(alienBase(lowEyes), 2), 2).done(),
  /** Watching the clock: a hand on its hip, eyes down at the pad, the right boot up... */
  tapA: liftLeg(handOnHip(alienBase(openEyes(1, 1))), 'right', 1).done(),
  /** ...and down. */
  tapB: handOnHip(alienBase(openEyes(1, 1))).done(),
  /** Up a ramp: the left knee high, the right hand swinging forward, eyes on its feet. */
  climbA: (() => {
    const g = clearArms(alienBase(openEyes(0, 1)));
    armsDown(g, 0, -2);
    return liftLeg(g, 'left', 2).done();
  })(),
  /** ...then the right knee, the left hand. */
  climbB: (() => {
    const g = clearArms(alienBase(openEyes(0, 1)));
    armsDown(g, -2, 0);
    return liftLeg(g, 'right', 2).done();
  })(),
} as const satisfies Record<string, Sprite>;

export type AlienFrame = keyof typeof ALIEN;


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
