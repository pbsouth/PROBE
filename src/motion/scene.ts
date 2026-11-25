/**
 * The world behind the datapad, drawn on two canvases at an integer device
 * scale: one world pixel is round(--px x devicePixelRatio) device pixels, so
 * the scene shares the DOM's grid.
 *
 *   back   sky, stars, planets, horizon, saucer, alien     (behind the DOM)
 *   front  the scan beam and sparks, which cross the pad   (over the DOM)
 *
 * Both render into a pixel buffer at world resolution and are scaled up with
 * smoothing off. One requestAnimationFrame loop drives everything; it draws
 * only when an animation is live or an ambient loop reaches its next tick,
 * and it stops while the tab is hidden. The starfield, planets and horizon are
 * seeded per day, so everyone sees the same landing site.
 *
 * A round runs from sunset through blue hour into night (`site/light.ts`):
 * the desert is baked once for each light, and for the step half way between
 * two, and the night is the old night, unchanged.
 */
import type { ProgressLamp } from '../app/selectors';
import { mulberry32 } from '../game/random';
import { blendLight, readLights, type Light, type LightPhase } from './site/light';
import {
  ALIEN,
  ALIEN_H,
  ALIEN_HANDS,
  ALIEN_HEAD_Y,
  ALIEN_SINK,
  ALIEN_W,
  BARRELS,
  BELLY_LAMPS,
  BELLY_Y,
  BRUSH,
  DISH,
  DISH_FRAMES,
  EMITTER,
  HATCH_W,
  HATCH_X,
  HATCH_Y0,
  HATCH_Y1,
  LAMP_W,
  LEGS,
  MAST,
  MINI_ENGINE,
  MINI_H,
  MINI_RIM,
  MINI_RIM_Y,
  MINI_W,
  NEAR_STONES,
  RAMP,
  RIM_LIGHTS,
  RIM_Y,
  SAUCER,
  SAUCER_H,
  SAUCER_SQUASH,
  SAUCER_STRETCH,
  SAUCER_MINI,
  SAUCER_W,
  STONES,
  STRETCH_RISE,
  saguaro,
  type AlienFrame,
  type Sprite,
} from './sprites';
import { ABANDON, AMBIENT, ARRIVAL, COMPLETION, COMPLETION_SALUTE, DURATION, FRAME, PHASE_SHIFT, SALUTE } from './tokens';

/* ------------------------------------------------------------- utilities */

type RGBA = number;

/** Packs a CSS colour (hex or rgb()) into ImageData's little-endian ABGR word. */
function pack(css: string, alpha = 1): RGBA {
  let r = 0;
  let g = 0;
  let b = 0;
  let a = alpha;
  const hex = css.match(/^#([0-9a-f]{6})$/i);
  if (hex?.[1]) {
    const n = parseInt(hex[1], 16);
    r = n >> 16;
    g = (n >> 8) & 255;
    b = n & 255;
  } else {
    const parts = css.match(/[\d.]+/g)?.map(Number) ?? [];
    [r = 0, g = 0, b = 0] = parts;
    if (parts.length > 3) a *= parts[3] ?? 1;
  }
  return ((Math.round(a * 255) << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

/** Mixes two packed colours: t = 0 is a, t = 1 is b. Opaque result. */
function mix(a: RGBA, b: RGBA, t: number): RGBA {
  const ch = (c: RGBA, shift: number) => (c >>> shift) & 255;
  const m = (shift: number) => Math.round(ch(a, shift) + (ch(b, shift) - ch(a, shift)) * t);
  return ((255 << 24) | (m(16) << 16) | (m(8) << 8) | m(0)) >>> 0;
}

/** 4x4 ordered dither thresholds, 0-1. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const bayer = (x: number, y: number) => BAYER[((y & 3) << 2) | (x & 3)] as number;

/** A packed colour's red, green and blue. */
const rgb = (c: RGBA) => [c & 255, (c >>> 8) & 255, (c >>> 16) & 255] as const;

/** Packs fractional channels, ordered-dithering each between its two nearest whole steps. */
function dithered(r: number, g: number, b: number, x: number, y: number): RGBA {
  const d = bayer(x, y);
  return ((255 << 24) | (Math.floor(b + d) << 16) | (Math.floor(g + d) << 8) | Math.floor(r + d)) >>> 0;
}

/** The horizon sits this far down the screen when the landing site is above the pad. */
const GROUND_SHARE = 0.36;

/**
 * The desert floor: how deep its detailed strip is (all the ground a wide
 * screen has), and how far below it the soil takes to ease into the dark on a
 * tall one. How much soil shows over the shadow is the light's (`Light.soil`).
 */
const FIELD = { rows: 12, fadeShort: 48 } as const;

/** How far to the side the saucer starts its swoop down, in world pixels. */
const SWOOP = 40;

/**
 * The departing ship's sprite, by its width: the hull above `mini`, the small
 * hull above `dot`, then a point. Tuned on a 19-row hull and scaled with it.
 */
const DISTANCE = { mini: Math.round((40 * SAUCER_H) / 19), dot: 8 } as const;

/** The stride, a frame at a time. */
const WALK: readonly AlienFrame[] = ['walkA', 'walkB', 'walkC', 'walkD'];

/** The left room that makes a landing site side-on. Frozen: a larger cast runs off the edge instead of hiding behind the pad. */
const SIDE_ROOM = 66;

/** The ending camera looks at this height above the ground: about the middle of the cast. Tuned on a 19-row hull and scaled with it. */
const CAMERA_LIFT = Math.round((30 * SAUCER_H) / 19);

/** The column the alien centres on to go up or down the ramp, from the ship's left edge. */
const HATCH_MID = HATCH_X + HATCH_W / 2;

/** The ship's outer feet, first and last column from its left edge: where it raises dust and leaves its ring. */
const FEET = { x0: LEGS[0][0], x1: LEGS[2][1] } as const;

/** The first row of the ship's legs, under the belly's outline: struts, then foot pads on the bottom row. */
const LEG_TOP = 23;
/** How many rows its legs reach below the belly, fully down. */
const LEG_ROWS = SAUCER_H - LEG_TOP;

/**
 * The hull with its legs `out` rows down (0 to LEG_ROWS): they grow from the
 * belly a row at a time, struts first and the foot pads last, and fold back
 * up the same way.
 */
const HULL_LEGS: readonly Sprite[] = Array.from({ length: LEG_ROWS + 1 }, (_, out) =>
  SAUCER.map((row, y) => (y < LEG_TOP + out ? row : '.'.repeat(SAUCER_W))),
);

/** Folding down over the last six frames before touchdown: the rows out on each of the first five (the sixth is the stretch). */
const LEGS_DOWN = [1, 1, 2, 2, 3] as const;

/** How many rows the ramp climbs from the ground to the hatch: one for each of its rows. */
const RAMP_RISE = RAMP.length;

/** Going up or down the ramp: two steps of two frames each, `climbA` and `climbB`, each standing this many rows up it. */
const CLIMB = { dur: FRAME * 4, low: 1, high: 3 } as const;

/** How many rim lamps the ship carries: one for each prompt of the round. */
const ROUND_LAMPS = RIM_LIGHTS.length;

/** A rim lamp keeping the score: the token for each prompt's state. A live lamp blinks between phosphor and off. */
const PROGRESS_TONE: Readonly<Record<Exclude<ProgressLamp, 'live'>, string>> = { off: 'lamp-off', zero: 'warn-soft', low: 'ok', mid: 'ok', max: 'rare' };

/**
 * Sprite keys that make their own light, so the evening never tints them: the
 * eyes and their glint, the dome's glass, the held pad's glass, the warn red
 * and the warm light in the ship's ramp.
 */
const CAST_EMISSIVE: readonly string[] = ['e', 'w', 'd', 'D', 'g', 'q', '#', 'r'];

/** How long each swapped frame of a reaction holds, in ms. */
const REACTION_BEAT = 150;

/** The floor a wide screen raises under the cast: this share of its height, within these rows. */
const FLOOR = { share: 0.14, min: 12, max: 64 } as const;

/** The faint glow off the top left: its centre row, and the rows it stays out of at the very top. Its peak is the light's. */
const GLOW = { y: 40, clearTop: 24 } as const;

/**
 * How much of the desert's daytime colour survives the moonlight. Each mix
 * the desert is baked with is tuned at this, and scaled by the light's own
 * `lit` (which at night is this), so the night is the old night exactly.
 */
const MOONLIT = 0.5;

/** The ending camera's furthest push: the largest whole device-pixel size under this zoom. */
const CAMERA_ZOOM = 1.7;

/** World pixels kept clear between a horizon cactus and the cast or the mast. */
const CACTUS_CLEARANCE = 4;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const easeIn = (t: number) => t * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** A rectangle in CSS px, as the DOM reports it. */
/** World pixels kept between the header and the planet's top, more than the column's gap above the pad. */
const PLANET_CLEARANCE = 8;

export interface CssRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface WRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Star {
  x: number;
  y: number;
  depth: 0 | 1 | 2;
  twinkles: boolean;
  phase: number;
  /** 0-1: when this star appears as the night fades up. */
  order: number;
  /** A few of the brightest carry a colour. */
  tint: 'star-warm' | 'star-cool' | null;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  t0: number;
  life: number;
  color: RGBA;
  gravity: number;
  front: boolean;
  /** Holds solid to the end instead of thinning out (a flare still climbing, a burst's flash). */
  steady?: boolean;
}

interface Tween {
  t0: number;
  dur: number;
  step: (p: number) => void;
}

/**
 * What the rim lamps show. 'progress', the resting mode, is the round's
 * scoreboard (see `setProgress`); the others play over all seven lamps for a
 * moment and hand back to it.
 */
type RimMode = 'progress' | 'off' | 'flicker' | 'chase' | 'fast' | 'dim' | 'party';

/** The salute's running lights: each light steps through these in turn. */
const PARTY = ['ok', 'phos', 'scan', 'ink-bright'] as const;
type BeamKind = 'sweep' | 'flag' | 'wide';

interface Beam {
  kind: BeamKind;
  target: WRect;
  t0: number;
  dur: number;
  color: RGBA;
  /** For a flag: which way the arrow in the rank cell points. */
  arrow: 'up' | 'down' | null;
  cell: WRect | null;
}

type Palette = Record<string, RGBA>;

/**
 * Everything the light decides, for one held step of the evening: the baked
 * sky and desert, the cast's and the ship's colours, how many stars are out
 * and how strongly the planets show, and the ground's own tints.
 */
interface Look {
  readonly sky: Uint32Array;
  readonly sprite: Palette;
  readonly ship: Palette;
  readonly stars: number;
  readonly planets: number;
  /** The belly lamps' light on the ground, solid and at its edge. */
  readonly landing: RGBA;
  readonly landingEdge: RGBA;
  /** The darkest ground: contact shadows and the scorch. */
  readonly deep: RGBA;
  readonly hill: RGBA;
  /** The grains the wind blows along the ripples. */
  readonly grain: RGBA;
  /** A lamp that is off, on the rim or the belly. */
  readonly lampOff: RGBA;
}

/** A sprite planted in the desert: its left edge, and the row its base stands on. */
interface Planted {
  sprite: Sprite;
  x: number;
  base: number;
}

type Pixel = [number, number, RGBA];

interface Planet {
  x: number;
  y: number;
  r: number;
  /** Halo and the far half of the ring, drawn first. */
  back: Pixel[];
  body: Pixel[];
  /** The near half of the ring, drawn over the body. */
  front: Pixel[];
}

interface CompanionPlanet {
  x: number;
  y: number;
  r: number;
  phase: number;
  halo: Pixel[];
  /** Surface rotation is baked at layout time; ambient ticks only copy pixels. */
  frames: Pixel[][];
  /** How far it can drift with the slowest stars before it would reach an edge or the giant's ring. */
  travel: number;
}

interface Meteor {
  t0: number;
  dur: number;
  /** Where the head starts, in world pixels. */
  x: number;
  y: number;
  /** 1 streaks left to right, -1 right to left. */
  dir: 1 | -1;
  /** Pixels across for each pixel down: a shallow 2 or a flatter 3. */
  run: number;
  /** How far across the head travels. */
  reach: number;
  /** The tail at its longest. */
  len: number;
}

interface Flyby {
  t0: number;
  dur: number;
  /** 1 crosses left to right, -1 right to left. */
  dir: 1 | -1;
  y: number;
  /** Rise or fall across the crossing, in world pixels. */
  climb: number;
}

const ARROW_UP: Sprite = ['..#..', '.###.', '#####', '..#..', '..#..'];
const ARROW_DOWN: Sprite = [...ARROW_UP].reverse();

/** A small, hand-drawn comic caption on the same grid as the cast. */
const THANKS: Sprite = [
  ['#####', '#...#', '.###.', '#...#', '#...#', '.####', '#'],
  ['..#..', '#...#', '#...#', '##..#', '#..#.', '#....', '#'],
  ['..#..', '#...#', '#...#', '#.#.#', '#.#..', '#....', '#'],
  ['..#..', '#####', '#####', '#..##', '##...', '.###.', '#'],
  ['..#..', '#...#', '#...#', '#...#', '#.#..', '....#', '#'],
  ['..#..', '#...#', '#...#', '#...#', '#..#.', '....#', '.'],
  ['..#..', '#...#', '#...#', '#...#', '#...#', '####.', '#'],
].map((row) => row.join('.'));

/* ------------------------------------------------------------------ scene */

export type Reaction =
  | 'nod'
  | 'recoil'
  | 'shrug'
  | 'tilt'
  | 'glance'
  | 'celebrate'
  | 'dance'
  | 'wave'
  | 'headshake'
  | 'slump'
  | 'facepalm'
  | 'note';

/** Canvas is decorative; callers can keep the game playable when 2D rendering is unavailable. */
export class CanvasUnavailableError extends Error {
  constructor() {
    super('Canvas 2D rendering is unavailable');
    this.name = 'CanvasUnavailableError';
  }
}

export class Scene {
  private readonly bctx: CanvasRenderingContext2D;
  private readonly fctx: CanvasRenderingContext2D;
  private readonly bbuf = document.createElement('canvas');
  private readonly fbuf = document.createElement('canvas');
  private readonly bbctx: CanvasRenderingContext2D;
  private readonly fbctx: CanvasRenderingContext2D;
  private back!: ImageData;
  private front!: ImageData;
  private b32 = new Uint32Array(0);
  private f32 = new Uint32Array(0);

  private W = 1;
  private H = 1;
  private scale = 1;
  private cssPer = 1;

  private colors: Palette = {};
  private sprite: Palette = {};
  private ship: Palette = {};
  /** The evening's three lights. */
  private lights!: Readonly<Record<LightPhase, Light>>;
  /** The light the desert is in, or is turning to. Night until a round says otherwise. */
  private light: LightPhase = 'night';
  /** A turn of the light under way: the light it leaves, and when its halfway and final steps show. */
  private shift: { from: LightPhase; half: number; done: number } | null = null;
  /** Each held step's look, keyed by its light (or `from>to` for a halfway step); dropped when the world is rebuilt. */
  private looks = new Map<string, Look>();
  /** What is on screen now. */
  private look!: Look;

  private stars: Star[] = [];
  private planet: Planet = { x: 0, y: 0, r: 0, back: [], body: [], front: [] };
  private companion: CompanionPlanet = { x: 0, y: 0, r: 0, phase: 0, halo: [], frames: [], travel: 0 };
  private hills: number[] = [];
  /** The far range behind the hills: worn peaks, and a mesa or two. */
  private ridge: number[] = [];
  private mesas: Array<{ x0: number; x1: number; top: number }> = [];
  /** Height above the horizon of whatever hides the sky in each column: the range, the hills, the cacti. */
  private skyline: number[] = [];
  /** Saguaros standing on the horizon today. */
  private cacti: Planted[] = [];
  private groundY = 0;
  private prop: 'none' | 'fence' | 'mast' = 'none';
  private propX = 0;

  private pad: WRect = { x: 0, y: 0, w: 0, h: 0 };
  private topLimit = 0;
  private layout: 'top' | 'side' = 'top';
  private actorsFit = true;

  /* actor state */
  private starFade = 1;
  private planetRise = 0;
  private starBoost = 0;
  /** `hatch` is how far its light is open (0-1), `ramp` how many rows of the ramp are down, `legs` how many rows of the legs. */
  private saucer = { x: 0, y: 0, restY: 0, visible: true, squash: false, stretch: false, hatch: 1, ramp: RAMP_RISE, legs: LEG_ROWS, hover: 0, wobble: 0 };
  /** `lift` is a hop off the ground; `ramp` how many rows up the ramp it stands. */
  private alien = { x: 0, y: 0, homeX: 0, visible: true, frame: 'idleA' as AlienFrame | 'auto', flip: false, walking: false, lift: 0, ramp: 0 };
  /**
   * A pose held until `until`. With `alternate` it swaps poses on a beat, and
   * `mirror` flips the alternate; with `cycle` it steps through those poses on
   * a beat instead; with `then` it changes to a second pose at that time.
   */
  private reaction: {
    frame: AlienFrame;
    flip: boolean;
    until: number;
    alternate?: AlienFrame;
    mirror?: boolean;
    cycle?: readonly AlienFrame[];
    then?: { frame: AlienFrame; at: number };
  } | null = null;
  /** The alien taps its foot, watching the clock's last seconds. */
  private tapping = false;
  private rim: RimMode = 'progress';
  /** The round's prompts as the rim shows them: as `selectProgressLamps`. */
  private progress: ProgressLamp[] = Array<ProgressLamp>(ROUND_LAMPS).fill('off');
  private belly = [true, true, true];
  private bellyFlicker: Array<number | null> = [null, null, null];
  private beam: Beam | null = null;
  private particles: Particle[] = [];
  private tweens: Tween[] = [];
  private meteor: Meteor | null = null;
  private nextMeteor = 0;
  private flyby: Flyby | null = null;
  private nextFlyby = 0;

  /* The final departure shares the world's pixel grid and sleeping animation loop. */
  private completion = false;
  private farewell = 0;
  private boarding = 0;
  private engine = 0;
  private flight = 0;
  private endingCamera = 0;
  /** While true, everything drawn lies out in the sky, behind the range and the cacti. */
  private behindSkyline = false;
  /** 0-1: once the ship has gone, the camera tips back down to the empty site. */
  private cameraRest = 0;
  /** A world-pixel kick to the camera, the frames the ship leaves the ground. */
  private shakeY = 0;
  /** The hatch light's last blink, as the surveyor goes in. */
  private hatchDark = false;
  /** Every star a tone down: time is running out, or has. */
  private starsDim = false;
  /** The belly lamps pulse bright for a beat when a key goes down. */
  private bellyPulse = false;

  private reduced = false;
  private raf = 0;
  private timer = 0;
  private destroyed = false;
  private dirty = true;
  private lastKey = '';
  private lastDrawAt = -Infinity;
  private pendingPaint = false;
  private frontVisible = false;
  private now = 0;
  private rand: () => number;
  /** Its own stream, so the wind never shifts when the fleet or the shooting stars appear. */
  private sandRand: () => number = () => 0;
  private nextSand = 0;
  /** Seeded: this many blink steps between blinks. */
  private blinkEvery = 24;
  private readonly onVisibility = () => {
    this.dirty = true;
    this.syncLoop();
  };
  /** A browser may throw a canvas's pixels away (memory pressure, a hidden tab); paint again when it does. */
  private readonly onRestored = () => {
    this.dirty = true;
    this.wake();
  };

  constructor(
    private readonly backCanvas: HTMLCanvasElement,
    private readonly frontCanvas: HTMLCanvasElement,
    private readonly seed: number,
  ) {
    const bctx = backCanvas.getContext('2d');
    const fctx = frontCanvas.getContext('2d');
    const bbctx = this.bbuf.getContext('2d');
    const fbctx = this.fbuf.getContext('2d');
    if (!bctx || !fctx || !bbctx || !fbctx) throw new CanvasUnavailableError();
    this.bctx = bctx;
    this.fctx = fctx;
    this.bbctx = bbctx;
    this.fbctx = fbctx;
    this.rand = mulberry32(seed * 7919 + 17);
    this.readColors();
    this.resize();
    this.now = performance.now();
    this.nextMeteor = this.now + AMBIENT.meteorGap * (0.5 + this.rand());
    this.nextFlyby = this.now + AMBIENT.flybyFirst * (0.6 + this.rand() * 0.8);
    this.sandRand = mulberry32(seed * 104729 + 5);
    this.blinkEvery = 18 + Math.floor(this.sandRand() * 12);
    this.nextSand = this.now + AMBIENT.sandGap * this.sandRand();
    document.addEventListener('visibilitychange', this.onVisibility);
    backCanvas.addEventListener('contextrestored', this.onRestored);
    frontCanvas.addEventListener('contextrestored', this.onRestored);
    this.syncLoop();
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.timer);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.backCanvas.removeEventListener('contextrestored', this.onRestored);
    this.frontCanvas.removeEventListener('contextrestored', this.onRestored);
  }

  setReduced(reduced: boolean): void {
    this.reduced = reduced;
    if (reduced) this.finish();
    this.wake();
  }

  /* --------------------------------------------------------------- layout */

  private readColors(): void {
    const cs = getComputedStyle(document.documentElement);
    const c = (name: string) => cs.getPropertyValue(name).trim() || '#ff00ff';
    const names = [
      'void-0', 'void-1', 'void-2', 'void-3', 'pad-edge', 'pad-lo', 'pad', 'pad-hi', 'pad-hi-2', 'pad-hi-3', 'ink-faint', 'ink-dim',
      'ink', 'ink-bright', 'phos', 'phos-soft', 'scan', 'scan-soft', 'warn', 'ok', 'rare', 'planet-lit', 'planet-1',
      'planet-2', 'planet-3', 'planet-4', 'planet-storm', 'planet-dark', 'planet-glow', 'planet-ring', 'planet-ring-dim',
      'companion-ocean', 'companion-cloud', 'companion-lit', 'companion-dark', 'companion-glow',
      'star-warm', 'star-cool', 'alien-skin', 'alien-shade', 'hill', 'ridge', 'ridge-hi', 'horizon', 'haze', 'dirt', 'dirt-hi', 'cactus', 'cactus-hi',
      'bloom', 'scrub', 'warn-soft', 'hull-0', 'hull-1', 'hull-2', 'hull-3', 'hull-edge', 'dome', 'dome-shine', 'dome-deep',
      'ramp-light', 'lamp-off', 'hazard',
    ];
    this.colors = Object.fromEntries(names.map((n) => [n, pack(c(`--${n}`))]));
    const k = this.colors;
    const p = (n: string) => k[n] ?? 0;
    this.sprite = {
      k: p('pad-edge'),
      s: p('alien-skin'),
      S: p('alien-shade'),
      e: p('void-0'),
      w: p('ink-bright'),
      b: p('pad-hi'),
      B: p('pad'),
      p: p('pad-hi-2'),
      q: p('phos-soft'),
      '#': p('warn'),
    };
    // The ship, its far-off fleet and its roof dish, in their own steel.
    this.ship = {
      k: p('hull-edge'),
      l: p('hull-0'),
      h: p('hull-1'),
      m: p('hull-2'),
      M: p('hull-3'),
      n: p('pad-lo'),
      d: p('dome'),
      D: p('dome-shine'),
      g: p('dome-deep'),
      r: p('ramp-light'),
    };
    this.colors.beam = pack(c('--scan'), 0.22);
    this.colors.beamEdge = pack(c('--scan'), 0.5);
    this.colors.warnBeam = pack(c('--warn'), 0.2);
    this.colors.warnEdge = pack(c('--warn'), 0.5);
    this.colors.okSpark = pack(c('--ok'));
    this.colors.okBeam = pack(c('--ok'), 0.16);
    this.colors.okEdge = pack(c('--ok'), 0.4);
    this.lights = readLights((token) => pack(c(`--${token}`)));
    this.looks.clear();
    this.colors.engineGlow = mix(p('void-2'), p('scan'), 0.3);
    this.colors.engineCore = mix(p('scan'), p('ink-bright'), 0.6);
  }

  private col(name: string): RGBA {
    return this.colors[name] ?? 0;
  }

  /** Re-measures the viewport. Call on resize; the world is rebuilt from the day's seed. */
  resize(): void {
    const unit = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px')) || 2;
    const dpr = window.devicePixelRatio || 1;
    this.scale = Math.max(1, Math.round(unit * dpr));
    this.cssPer = this.scale / dpr;
    this.W = Math.max(1, Math.ceil(window.innerWidth / this.cssPer));
    this.H = Math.max(1, Math.ceil(window.innerHeight / this.cssPer));
    const width = this.W * this.scale;
    const height = this.H * this.scale;
    for (const [canvas, buf] of [
      [this.backCanvas, this.bbuf],
      [this.frontCanvas, this.fbuf],
    ] as const) {
      // Setting a canvas's size wipes it to transparent, which shows as a black flash.
      // Only touch it when the size really changed (the URL bar or keyboard often does not).
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      canvas.style.width = `${this.W * this.cssPer}px`;
      canvas.style.height = `${this.H * this.cssPer}px`;
      if (buf.width !== this.W || buf.height !== this.H) {
        buf.width = this.W;
        buf.height = this.H;
      }
    }
    if (!this.back || this.back.width !== this.W || this.back.height !== this.H) {
      this.back = new ImageData(this.W, this.H);
      this.front = new ImageData(this.W, this.H);
      this.b32 = new Uint32Array(this.back.data.buffer);
      this.f32 = new Uint32Array(this.front.data.buffer);
    }
    this.buildWorld();
    // Paint now, in the same task, so a resize never shows an empty frame.
    this.draw(performance.now());
  }

  /**
   * Tells the scene where the datapad's column and the header sit (CSS px).
   * Only the column's left edge and width shape the world; the pad growing or
   * shrinking between screens never moves the horizon.
   */
  setLayout(pad: CssRect, header: CssRect | null): void {
    const w = this.toWorld(pad);
    const top = header ? Math.ceil((header.y + header.height) / this.cssPer) : 0;
    const same = w.x === this.pad.x && w.w === this.pad.w && top === this.topLimit;
    const moved = w.y !== this.pad.y || w.h !== this.pad.h;
    this.pad = w;
    this.topLimit = top;
    if (same) {
      // Its light on the sand follows the pad's height.
      if (moved) this.wake();
      return;
    }
    this.buildWorld();
    this.wake();
  }

  private toWorld(r: CssRect): WRect {
    const x = Math.floor(r.x / this.cssPer);
    const y = Math.floor(r.y / this.cssPer);
    return { x, y, w: Math.ceil((r.x + r.width) / this.cssPer) - x, h: Math.ceil((r.y + r.height) / this.cssPer) - y };
  }

  /** CSS px point for a named spot in the world: the alien's hands, the top of its head, the ground at its feet, or the beam emitter. */
  anchor(name: 'hands' | 'head' | 'ground' | 'emitter'): { x: number; y: number } {
    const standY = this.saucer.restY + SAUCER_H - ALIEN_H;
    if (name === 'head') return { x: (this.alien.homeX + ALIEN_W / 2) * this.cssPer, y: (standY + ALIEN_HEAD_Y) * this.cssPer };
    if (name === 'ground') return { x: (this.alien.homeX + ALIEN_W / 2) * this.cssPer, y: (standY + ALIEN_H) * this.cssPer };
    if (name === 'hands') {
      return {
        x: (this.alien.homeX + ALIEN_HANDS.x) * this.cssPer,
        y: (this.saucer.restY + SAUCER_H - ALIEN_H + ALIEN_HANDS.y) * this.cssPer,
      };
    }
    return { x: (this.saucer.x + EMITTER.x) * this.cssPer, y: (this.saucer.restY + EMITTER.y) * this.cssPer };
  }

  /** Seeds the sky, planets and horizon for today, and places the cast around the pad. */
  private buildWorld(): void {
    const { W, H } = this;
    const rand = mulberry32(this.seed * 2654435761);

    // Where the ground is, and which side the landing site is on.
    const leftRoom = this.pad.x;
    this.layout = leftRoom >= SIDE_ROOM ? 'side' : 'top';
    const natural = Math.round(H * GROUND_SHARE);
    const shipRoom = this.topLimit + SAUCER_H + 12;
    this.groundY =
      this.layout === 'side'
        ? H - Math.max(FLOOR.min, Math.min(FLOOR.max, Math.round(H * FLOOR.share)))
        : Math.min(H - 16, Math.max(shipRoom, natural));
    // Above the pad, a sky too short to land the ship under the header has its ground pushed down behind the pad: a small visitor stands in.
    this.actorsFit = this.layout === 'side' || (this.groundY - this.topLimit >= ALIEN_H + 6 && natural >= shipRoom);

    // Stars in three depths, never below the horizon.
    // Most fall where they will; the rest gather into a tilted band and a few clusters.
    this.stars = [];
    const field = mulberry32(this.seed ^ 0x2b4f91c3);
    const skyRows = Math.max(1, this.groundY - 6);
    const tilt = (field() - 0.5) * 0.8;
    const bandY = (x: number) => skyRows * (0.38 + tilt * (x / W - 0.5));
    const bandWide = Math.max(12, skyRows * 0.16);
    const clusters = Array.from({ length: 3 }, () => ({ x: field() * W, y: field() * skyRows * 0.7, r: 18 + field() * 30 }));
    const density = (x: number, y: number) => {
      const near = Math.max(...clusters.map((c) => Math.exp(-((Math.hypot(x - c.x, y - c.y) / c.r) ** 2))));
      return 0.35 + 0.65 * Math.max(near, Math.exp(-(((y - bandY(x)) / bandWide) ** 2)));
    };
    const area = W * Math.max(1, this.groundY - 4);
    const counts = [Math.round(area / 220), Math.round(area / 620), Math.round(area / 1700)];
    counts.forEach((n, depth) => {
      for (let i = 0; i < n; i++) {
        const x = Math.floor(rand() * W);
        const y = Math.floor(rand() * skyRows);
        const twinkles = depth > 0 && rand() < 0.3;
        const phase = Math.floor(rand() * 6);
        const order = rand();
        const gathered = order > density(x, y) ? Math.round(bandY(x) + (y / skyRows - 0.5) * bandWide * 2) : y;
        this.stars.push({
          x,
          y: Math.max(0, Math.min(skyRows - 1, gathered)),
          depth: depth as 0 | 1 | 2,
          twinkles,
          phase,
          order,
          tint: depth === 2 && phase === 1 ? 'star-warm' : depth === 2 && phase === 4 ? 'star-cool' : null,
        });
      }
    });

    // The planet: a ringed giant, high in the sky on the side away from the landing site.
    const skyH = Math.max(20, this.groundY - this.topLimit);
    const room = this.layout === 'side' ? Math.min(this.pad.x, W - this.pad.x - this.pad.w) : W;
    const r = Math.max(8, Math.min(28, Math.round(Math.min(room / 4.4, skyH * 0.24))));
    const right = this.pad.x + this.pad.w;
    const px =
      this.layout === 'side' ? Math.round(right + (W - right) / 2 + (rand() - 0.5) * 6) : Math.round(W * 0.3 + (rand() - 0.5) * W * 0.1);
    // Clear of the gap between the header and the pad: when a tall card covers the
    // sky, the planet hides whole rather than leaving a sliver above the pad.
    const py = Math.round(this.topLimit + Math.ceil(r * 1.1) + PLANET_CLEARANCE + rand() * Math.max(0, skyH * 0.5 - r * 2));
    this.planet = { x: px, y: py, r, ...this.planetPixels(r, rand) };
    this.companion = this.buildCompanion();

    // Hills: two seeded waves; then a prop on some days.
    const f1 = 0.05 + rand() * 0.05;
    const f2 = 0.13 + rand() * 0.08;
    const p1 = rand() * 6.28;
    const p2 = rand() * 6.28;
    this.hills = Array.from({ length: W }, (_, x) =>
      Math.max(0, Math.round(3 + 2.5 * Math.sin(x * f1 + p1) + 1.5 * Math.sin(x * f2 + p2))),
    );
    const pick = rand();
    this.prop = pick < 0.35 ? 'none' : pick < 0.7 ? 'fence' : 'mast';
    this.ridge = this.raiseRidge();

    // The cast.
    const restY = this.groundY - SAUCER_H + 1;
    let saucerX: number;
    let alienX: number;
    if (this.layout === 'side') {
      alienX = this.pad.x - ALIEN_W - 8;
      // A narrow screen lets the ship run off the left edge rather than lose the alien.
      saucerX = Math.max(-Math.round(SAUCER_W * 0.45), alienX - SAUCER_W - 10);
      this.propX = this.prop === 'mast' ? Math.min(W - 8, this.pad.x + this.pad.w + 12) : 2;
    } else {
      saucerX = W - SAUCER_W - 14;
      alienX = Math.max(2, saucerX - ALIEN_W - 10);
      this.propX = this.prop === 'mast' ? 4 : 0;
    }
    this.cacti = this.plantCacti(saucerX, alienX);
    this.saucer.x = saucerX;
    this.saucer.restY = restY;
    if (!this.tweens.length) this.saucer.y = restY;
    this.alien.homeX = alienX;
    if (!this.alien.walking) this.alien.x = alienX;
    this.alien.y = this.groundY - ALIEN_H + 1;
    // The desert is baked for each light as it is first shown; this one now, so the skyline is known.
    this.looks.clear();
    this.look = this.lookAt(performance.now());
  }

  /* ---------------------------------------------------------------- light */

  /** The light the evening is in, or is turning to. */
  get phase(): LightPhase {
    return this.light;
  }

  /**
   * Turns the evening to `phase`. With `cut`, or under reduced motion, the next
   * frame is in the new light. Otherwise the old light holds, the halfway step
   * shows at `delay + PHASE_SHIFT.half` and the new light at `delay + PHASE_SHIFT.done`.
   * Nothing that settles the world touches the light: only this does.
   */
  setPhase(phase: LightPhase, opts: { cut?: boolean; delay?: number } = {}): void {
    const now = performance.now();
    // A turn already past its halfway step counts as arrived.
    const from = this.shift && now < this.shift.half ? this.shift.from : this.light;
    this.light = phase;
    this.shift = null;
    if (!opts.cut && !this.reduced && from !== phase) {
      const t0 = now + Math.max(0, opts.delay ?? 0);
      this.shift = { from, half: t0 + PHASE_SHIFT.half, done: t0 + PHASE_SHIFT.done };
      // Bake its steps now, so each one shows on its frame.
      this.lookOf(from, phase);
      this.lookOf(phase, phase);
    }
    // Night: the first shooting star and passing ship wait their seeded while after it shows,
    // as after a landing, so timers that ran out over the evening never fire at once.
    if (phase === 'night' && from !== 'night') {
      const dark = this.shift ? this.shift.half : now;
      this.nextMeteor = Math.max(this.nextMeteor, dark + AMBIENT.meteorGap * (0.5 + this.rand()));
      this.nextFlyby = Math.max(this.nextFlyby, dark + AMBIENT.flybyFirst * (0.6 + this.rand() * 0.8));
    }
    this.wake();
  }

  /** The light the sky is showing at `now`: the old one until a turn's halfway step. */
  private lightAt(now: number): LightPhase {
    return this.shift && now < this.shift.half ? this.shift.from : this.light;
  }

  /** The held step on screen at `now`. */
  private lookAt(now: number): Look {
    const s = this.shift;
    if (!s || now >= s.done) return this.lookOf(this.light, this.light);
    return now >= s.half ? this.lookOf(s.from, this.light) : this.lookOf(s.from, s.from);
  }

  /** One light's look, or the halfway step between two; baked once per world. */
  private lookOf(from: LightPhase, to: LightPhase): Look {
    const key = from === to ? from : `${from}>${to}`;
    const cached = this.looks.get(key);
    if (cached) return cached;
    const light = from === to ? this.lights[from] : blendLight(this.lights[from], this.lights[to], 0.5);
    const sky = new Uint32Array(this.W * this.H);
    this.paintSky(sky, light);
    const grain = this.bakeGround(sky, light);
    if (this.layout === 'side') this.bakeForeground(sky, light);
    // The cast stands in the light: every colour but the self-lit ones leans a little toward it.
    const lean = (palette: Palette): Palette =>
      light.tintBy ? Object.fromEntries(Object.entries(palette).map(([k, c]) => [k, CAST_EMISSIVE.includes(k) ? c : mix(c, light.tint, light.tintBy)])) : palette;
    // The field at the horizon: soil laid thinly over the shadow. The belly lamps tint it in broad, sparse pixels, not a blur.
    const field = mix(light.shadow, this.col('dirt'), light.soil[0]);
    const glow = this.col('phos-soft');
    const look: Look = {
      sky,
      sprite: lean(this.sprite),
      ship: lean(this.ship),
      stars: light.stars,
      planets: light.planets,
      landing: mix(field, glow, 0.2),
      landingEdge: mix(field, glow, 0.1),
      deep: light.deep,
      hill: light.hill,
      grain,
      lampOff: light.tintBy ? mix(this.col('lamp-off'), light.tint, light.tintBy) : this.col('lamp-off'),
    };
    this.looks.set(key, look);
    return look;
  }

  /**
   * The sky: one continuous gradient through the light's tones down to the
   * horizon, ordered-dithered below a whole channel step so no row of it reads
   * as a band. High on the left, out of frame, something faint explains the
   * light on everything after dark.
   */
  private paintSky(into: Uint32Array, light: Light): void {
    const { W, H } = this;
    const tones = light.sky.map((c) => rgb(c));
    const stops = [0, 0.45, 0.7, 0.88, 1].map((s) => s * Math.max(1, this.groundY));
    const glowTone = rgb(light.glowTone);
    const glowReach = (0.34 + mulberry32(this.seed ^ 0x51a7c0de)() * 0.1) * W;
    const last = stops.length - 1;
    for (let y = 0; y < H; y++) {
      let i = 0;
      while (i < last - 1 && y >= (stops[i + 1] ?? 0)) i++;
      const a = tones[i] ?? [0, 0, 0];
      const b = tones[i + 1] ?? a;
      const s0 = stops[i] ?? 0;
      const s1 = stops[i + 1] ?? s0 + 1;
      const t = clamp01((y - s0) / (s1 - s0));
      const r = a[0] + (b[0] - a[0]) * t;
      const g = a[1] + (b[1] - a[1]) * t;
      const bl = a[2] + (b[2] - a[2]) * t;
      for (let x = 0; x < W; x++) {
        const glow = light.glow * clamp01(y / GLOW.clearTop) * clamp01(1 - Math.hypot(x / glowReach, (y - GLOW.y) / (glowReach * 0.6))) ** 2;
        into[y * W + x] = dithered(
          r + ((glowTone[0] ?? r) - r) * glow,
          g + ((glowTone[1] ?? g) - g) * glow,
          bl + ((glowTone[2] ?? bl) - bl) * glow,
          x,
          y,
        );
      }
    }
  }

  /**
   * A ringed gas giant, lit from the upper left. Bands follow latitude and
   * wave a little; shading has limb darkening and an ordered-dither
   * terminator; a storm sits in one band; a thin halo rims the lit edge; the
   * ring passes behind the planet at the top and in front of it at the bottom.
   */
  private planetPixels(r: number, rand: () => number): Pick<Planet, 'back' | 'body' | 'front'> {
    const back: Pixel[] = [];
    const body: Pixel[] = [];
    const front: Pixel[] = [];
    const night = this.col('planet-dark');
    const lit = this.col('planet-lit');
    const bands = ['planet-1', 'planet-2', 'planet-1', 'planet-3', 'planet-2', 'planet-4', 'planet-3', 'planet-2'].map((n) => this.col(n));
    // The night side keeps a trace of each band, so the whole disc reads as one ball
    // rather than a lit circle with a dark blob behind it.
    const ramps = bands.map((b) => [mix(b, night, 0.82), mix(b, night, 0.55), b, mix(b, lit, 0.45)] as const);
    const storm = this.col('planet-storm');
    const stormRamp = [mix(storm, night, 0.82), mix(storm, night, 0.55), storm, mix(storm, lit, 0.5)] as const;
    const tilt = rand() * 0.5 - 0.25;
    const cos = Math.cos(tilt);
    const sin = Math.sin(tilt);
    const wave = rand() * 6.28;
    const stormX = rand() * 0.6 - 0.3;
    const stormY = 0.28 + rand() * 0.1;
    const L = [-0.62, -0.5, 0.6];
    const len = Math.hypot(L[0] as number, L[1] as number, L[2] as number);
    const [lx, ly, lz] = L.map((v) => v / len) as [number, number, number];

    for (let dy = -r - 2; dy <= r + 2; dy++) {
      for (let dx = -r - 2; dx <= r + 2; dx++) {
        const d = Math.hypot(dx, dy);
        const nx = dx / r;
        const ny = dy / r;
        if (d > r) {
          // Halo: a pixel-wide rim of atmosphere on the lit side.
          if (d <= r + 1.2 && nx * lx + ny * ly > 0.15) back.push([dx, dy, this.col('planet-glow')]);
          continue;
        }
        const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        const by = ny * cos - nx * sin;
        const bx = nx * cos + ny * sin;
        const band = Math.min(bands.length - 1, Math.max(0, Math.floor(((by + 0.05 * Math.sin(bx * 7 + wave) + 1) / 2) * bands.length)));
        const inStorm = ((bx - stormX) / 0.2) ** 2 + ((by - stormY) / 0.09) ** 2 < 1;
        const diffuse = nx * lx + ny * ly + nz * lz;
        const shade = clamp01(diffuse * (0.55 + 0.45 * nz) * 1.25 + 0.12);
        // Clean crescents of light, stepped without dither so the disc never turns to grain.
        const level = Math.max(0, Math.min(3, Math.round(shade * 3)));
        let color = (inStorm ? stormRamp : (ramps[band] as readonly RGBA[]))[level] as RGBA;
        if (d > r - 1.1 && diffuse > 0.45) color = lit;
        // The ring's shadow, a dark band bowing across the lower disc.
        if (Math.abs(by - 0.7 * Math.sqrt(Math.max(0, 1 - bx * bx))) < 0.08) color = mix(color, night, 0.6);
        body.push([dx, dy, color]);
      }
    }

    // The ring: two icy bands with a dark gap between, seen from just above.
    const ringLit = this.col('planet-ring');
    const ringDim = this.col('planet-ring-dim');
    const reach = Math.ceil(r * 2.05);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const u = dx * cos + dy * sin;
        const v = -dx * sin + dy * cos;
        const q = Math.hypot(u, v / 0.3) / r;
        let color: RGBA | null = null;
        if (q >= 1.3 && q < 1.62) color = ringLit;
        else if (q >= 1.72 && q < 2.0) color = ringDim;
        if (color === null) continue;
        // The far side of the planet shades the ring a step.
        if ((dx * lx + dy * ly) / r < -0.85) color = ringDim;
        // And where the ring runs behind the night limb, the planet's own shadow lies on it.
        if (v <= 0 && u > r * 0.2 && u < r * 1.5) color = mix(color, night, 0.55);
        const inDisc = dx * dx + dy * dy <= r * r;
        if (v > 0) front.push([dx, dy, color]);
        else if (!inDisc) back.push([dx, dy, color]);
      }
    }
    return { back, body, front };
  }

  /** A smaller, ringless world across the sky from the warm giant. */
  private buildCompanion(): CompanionPlanet {
    // Its own seed keeps the established landscape and giant exactly where they were.
    const rand = mulberry32(this.seed ^ 0x6c8e9cf5);
    const room = this.layout === 'side' ? this.pad.x : this.W * 0.34;
    const skyH = Math.max(0, this.groundY - this.topLimit - PLANET_CLEARANCE * 2);
    const r = Math.max(0, Math.min(14, Math.floor(this.planet.r * 0.55), Math.floor(room / 4), Math.floor(skyH / 4)));
    const margin = r + 2;
    const x = Math.round(Math.max(margin, Math.min(this.W - margin,
      this.layout === 'side' ? room * (0.44 + rand() * 0.12) : this.W * (0.72 + rand() * 0.04),
    )));
    const top = this.topLimit + PLANET_CLEARANCE + r + 2;
    const bottom = this.groundY - r - 10;
    const y = Math.round(Math.max(top, Math.min(bottom, this.planet.y - this.planet.r * 0.45)));
    const phase = Math.floor(rand() * AMBIENT.planetFrames);
    const halo: Pixel[] = [];
    const frames: Pixel[][] = [];
    if (r < 3 || top > bottom || room < margin * 2) return { x, y, r: 0, phase, halo, frames, travel: 0 };
    const stop = this.layout === 'side' ? margin : this.planet.x + Math.ceil(this.planet.r * 2.05) + r + 6;

    const ocean = this.col('companion-ocean');
    const cloud = this.col('companion-cloud');
    const lit = this.col('companion-lit');
    const dark = this.col('companion-dark');
    const ramp = (base: RGBA) => [mix(base, dark, 0.85), mix(base, dark, 0.5), base, mix(base, lit, 0.4)];
    const oceans = ramp(ocean);
    const clouds = ramp(cloud);
    const weather = rand() * Math.PI * 2;
    const surface: Array<{ dx: number; dy: number; longitude: number; latitude: number; level: number; rim: boolean }> = [];
    for (let dy = -r - 1; dy <= r + 1; dy++) {
      for (let dx = -r - 1; dx <= r + 1; dx++) {
        const d = Math.hypot(dx, dy);
        const nx = dx / r;
        const ny = dy / r;
        if (d > r) {
          if (d <= r + 1 && nx * -0.6 + ny * -0.45 > 0.2) halo.push([dx, dy, this.col('companion-glow')]);
          continue;
        }
        const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        const light = nx * -0.6 + ny * -0.45 + nz * 0.66;
        surface.push({
          dx, dy,
          longitude: Math.atan2(nx, nz),
          latitude: Math.asin(ny),
          level: Math.round(clamp01(light * (0.6 + 0.4 * nz) + 0.1) * 3),
          rim: d > r - 1 && light > 0.45,
        });
      }
    }
    for (let frame = 0; frame < AMBIENT.planetFrames; frame++) {
      const turn = (frame / AMBIENT.planetFrames) * Math.PI * 2;
      frames.push(surface.map(({ dx, dy, longitude, latitude, level, rim }): Pixel => {
        const lon = longitude + turn;
        // Wrapped longitude makes cloud formations roll naturally around the shaded globe.
        const band = latitude * 7 + Math.sin(lon * 2 + weather) * 0.8;
        const cloudy = Math.sin(band) + Math.cos(lon * 3 - latitude * 2 + weather) * 0.45 > 0.5;
        return [dx, dy, rim ? lit : (cloudy ? clouds : oceans)[level] as RGBA];
      }));
    }
    return { x, y, r, phase, halo, frames, travel: Math.max(0, x - stop) };
  }

  /* --------------------------------------------------------------- timing */

  private at(delay: number, dur: number, step: (p: number) => void): void {
    this.tweens.push({ t0: performance.now() + delay, dur: Math.max(1, dur), step });
    this.wake();
  }

  /** Snaps every running animation to its end and clears transient effects. */
  finish(): void {
    const pending = this.tweens;
    this.tweens = [];
    pending.sort((a, b) => a.t0 + a.dur - (b.t0 + b.dur)).forEach((t) => t.step(1));
    this.particles = [];
    this.beam = null;
    this.flyby = null;
    this.meteor = null;
    this.reaction = null;
    this.alien.walking = false;
    this.bellyFlicker = [null, null, null];
    this.shift = null;
    if (this.completion) this.applyCompletion();
    this.dirty = true;
    this.wake();
  }

  private wake(): void {
    this.dirty = true;
    this.syncLoop();
  }

  /**
   * Draws the current state now, in this task, rather than on the next frame.
   * Called once the opening state is set, so the first painted frame of a
   * page is never the unplaced default world.
   */
  paint(): void {
    if (this.destroyed) return;
    const now = performance.now();
    this.now = now;
    this.tick(now);
    this.lastKey = this.ambientKey(now);
    this.dirty = false;
    this.pendingPaint = false;
    this.draw(now);
  }

  private syncLoop(): void {
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.timer);
    this.raf = 0;
    this.timer = 0;
    if (this.destroyed || document.visibilityState === 'hidden') return;
    this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number) => {
    this.raf = 0;
    if (this.destroyed || document.visibilityState === 'hidden') return;
    this.now = now;
    const live = this.tick(now);
    const key = this.ambientKey(now);
    const changed = live || key !== this.lastKey;
    if (this.dirty || ((changed || this.pendingPaint) && now - this.lastDrawAt >= FRAME - 1)) {
      this.lastKey = key;
      this.dirty = false;
      this.pendingPaint = false;
      this.draw(now);
    } else if (changed) this.pendingPaint = true;
    if (live || key !== this.lastKey || this.pendingPaint) {
      this.raf = requestAnimationFrame(this.frame);
      return;
    }
    // Rest between actual pixel changes. Reduced motion has no ambient tick,
    // so a still scene uses neither a timer nor an animation-frame callback.
    const delay = this.nextTick(now);
    if (Number.isFinite(delay)) this.timer = window.setTimeout(() => {
      this.timer = 0;
      this.raf = requestAnimationFrame(this.frame);
    }, Math.max(1, Math.ceil(delay)));
  };

  private nextTick(now: number): number {
    const pending = this.tweens.map((t) => Math.max(1, t.t0 - now));
    if (this.reaction) pending.push(Math.max(1, this.reaction.until - now));
    if (this.shift) pending.push(Math.max(1, (now < this.shift.half ? this.shift.half : this.shift.done) - now));
    if (!this.reduced) {
      const periods: number[] = [AMBIENT.twinkle, AMBIENT.breath, ...AMBIENT.drift];
      if (this.alien.visible) periods.push(AMBIENT.blink, AMBIENT.glanceBeat);
      if (this.alien.visible && this.tapping) periods.push(AMBIENT.breath / 2);
      if (this.companion.r) periods.push(AMBIENT.planetStep);
      const rimStep = this.rimPeriod();
      if (rimStep) periods.push(rimStep);
      if (this.dishTurns()) periods.push(AMBIENT.dishStep);
      if (this.hazard(now)) periods.push(AMBIENT.hazardBlink);
      if (this.prop === 'mast') periods.push(AMBIENT.mastBlink);
      pending.push(...periods.map((period) => period - (now % period)));
      if (this.meteorsAllowed(now)) pending.push(Math.max(1, this.nextMeteor - now));
      if (this.sandAllowed()) pending.push(Math.max(1, this.nextSand - now));
      if (this.flybysAllowed(now)) pending.push(Math.max(1, this.nextFlyby - now));
    }
    return Math.min(...pending);
  }

  /** Advances tweens and particles; true while anything is moving. */
  private tick(now: number): boolean {
    let live = false;
    if (this.shift && now >= this.shift.done) this.shift = null;
    if (this.tweens.length) {
      const still: Tween[] = [];
      for (const t of this.tweens) {
        if (now < t.t0) {
          still.push(t);
          continue;
        }
        const p = clamp01((now - t.t0) / t.dur);
        t.step(p);
        if (p < 1) still.push(t);
        live = true;
      }
      this.tweens = still;
    }
    if (this.particles.length) {
      this.particles = this.particles.filter((p) => now - p.t0 < p.life);
      live = true;
    }
    if (this.beam) {
      if (now > this.beam.t0 + this.beam.dur) this.beam = null;
      live = true;
    }
    if (this.reaction && now > this.reaction.until) {
      this.reaction = null;
      live = true;
    }
    if (this.reaction?.alternate || this.reaction?.cycle || this.reaction?.then) live = true;
    if (this.bellyFlicker.some((f) => f !== null)) live = true;
    if (this.sandAllowed() && now >= this.nextSand) {
      this.blowSand(now);
      this.nextSand = now + AMBIENT.sandGap + this.sandRand() * AMBIENT.sandSpread;
    }
    if (this.meteorsAllowed(now) && now >= this.nextMeteor && !this.meteor) {
      this.meteor = this.shootingStar(now);
      this.nextMeteor = now + AMBIENT.meteorGap * (1 + this.rand());
    }
    if (this.meteor) {
      if (now - this.meteor.t0 > this.meteor.dur) this.meteor = null;
      live = true;
    }
    if (this.flybysAllowed(now) && !this.flyby && now >= this.nextFlyby) {
      const dur = (this.W + MINI_W * 2) / AMBIENT.flybySpeed;
      // Under the header, and above the mesa tops at the end of its climb.
      const lane = Math.max(1, this.groundY - Math.max(...this.skyline) - this.topLimit - MINI_H - 16);
      this.flyby = {
        t0: now,
        dur,
        dir: this.rand() < 0.5 ? 1 : -1,
        y: this.topLimit + 4 + Math.floor(this.rand() * lane),
        climb: Math.round((this.rand() - 0.5) * 16),
      };
      this.nextFlyby = now + dur + AMBIENT.flybyGap * (1 + this.rand());
    }
    if (this.flyby) {
      if (now - this.flyby.t0 > this.flyby.dur) this.flyby = null;
      live = true;
    }
    return live;
  }

  /** The wind only moves sand while someone is standing in it. */
  private sandAllowed(): boolean {
    return !this.reduced && !this.completion && this.actorsFit && this.starFade >= 1;
  }

  /** Two or three grains blown along the ripples. */
  private blowSand(now: number): void {
    const rows = Math.min(FIELD.rows, this.H - this.groundY - 2);
    const y = this.groundY + 2 + Math.floor(this.sandRand() * rows);
    const x = Math.floor(this.sandRand() * this.W);
    const color = this.look.grain;
    for (let i = 2 + Math.floor(this.sandRand() * 2); i > 0; i--) {
      const vx = 0.035 + this.sandRand() * 0.03;
      this.particles.push({ x: x - i * 3, y, vx, vy: 0, gravity: 0, t0: now + i * FRAME, life: 700, color, front: false, steady: true });
    }
  }

  /** The frame of a still alien: breathing, with a blink, and now and then a look at the pad or a hand at its chin. */
  private restFrame(now: number): AlienFrame {
    if (this.reduced) return 'idleA';
    // Watching the clock, it taps its foot on every half breath.
    if (this.tapping) return Math.floor(now / (AMBIENT.breath / 2)) % 2 ? 'tapB' : 'tapA';
    if (now % AMBIENT.glance < AMBIENT.glanceBeat) return Math.floor(now / AMBIENT.glance) % 2 ? 'note' : 'lookDown';
    if (Math.floor(now / AMBIENT.blink) % this.blinkEvery === 0) return 'blink';
    return Math.floor(now / AMBIENT.breath) % 2 ? 'idleB' : 'idleA';
  }

  /**
   * Shooting stars come every so often, but only once the night shows (not
   * while a turn to it still shows the blue hour), never with reduced motion,
   * and not while the visitor departs: only once the ship has gone.
   */
  private meteorsAllowed(now: number): boolean {
    return !this.reduced && this.lightAt(now) === 'night' && this.starFade >= 1 && (!this.completion || this.flight >= 1);
  }

  /** Another ship of the fleet crosses now and then after dark, but not while the visitor departs. */
  private flybysAllowed(now: number): boolean {
    return !this.reduced && this.lightAt(now) === 'night' && !this.completion && this.starFade >= 1;
  }

  /** Whether the roof dish is turning: whenever the ship is in view, but never under reduced motion. */
  private dishTurns(): boolean {
    return !this.reduced && this.actorsFit && this.saucer.visible;
  }

  /**
   * Whether the hazard lamps are blinking: the two outer rim lamps, after
   * sunset, while the rim keeps the score and no prompt is live (between
   * prompts). Never under reduced motion.
   */
  private hazard(now: number): boolean {
    return !this.reduced && this.rim === 'progress' && this.actorsFit && this.saucer.visible && this.lightAt(now) !== 'golden' && !this.progress.includes('live');
  }

  /** A new shooting star somewhere in the open sky (or in the ending camera's view), clear of the header. */
  private shootingStar(now: number): Meteor {
    const dir = this.rand() < 0.5 ? 1 : -1;
    const run = this.rand() < 0.5 ? 2 : 3;
    const reach = 34 + Math.floor(this.rand() * 20);
    const len = 12 + Math.floor(this.rand() * 7);
    const dur = AMBIENT.meteor + Math.round(this.rand() * AMBIENT.meteorSpread);
    const view = this.endingCamera > 0 ? this.cameraView() : { x: 0, y: 0, w: this.W, h: this.H };
    const header = Math.ceil((this.topLimit * view.h) / this.H);
    const top = view.y + header + 2;
    const bottom = Math.min(view.y + view.h, Math.round(this.groundY * 0.55)) - Math.ceil(reach / run) - 2;
    const left = view.x + (dir > 0 ? 2 : reach + 2);
    const right = view.x + view.w - (dir > 0 ? reach + 2 : 2);
    return {
      t0: now,
      dur,
      dir,
      run,
      reach,
      len,
      x: Math.round(left + this.rand() * Math.max(0, right - left)),
      y: Math.round(top + this.rand() * Math.max(0, bottom - top)),
    };
  }

  /** Changes only when an ambient loop reaches its next tick. */
  private ambientKey(now: number): string {
    if (this.reduced) return 'still';
    const rimStep = this.rimPeriod();
    return [
      this.shift ? (now < this.shift.half ? 'from' : 'half') : '',
      rimStep ? Math.floor(now / rimStep) : 0,
      this.dishTurns() ? Math.floor(now / AMBIENT.dishStep) : '',
      this.hazard(now) ? Math.floor(now / AMBIENT.hazardBlink) : '',
      Math.floor(now / AMBIENT.twinkle),
      Math.floor(now / AMBIENT.breath),
      this.alien.visible ? this.restFrame(now) : '',
      this.companion.r ? Math.floor(now / AMBIENT.planetStep) : 0,
      this.prop === 'mast' ? Math.floor(now / AMBIENT.mastBlink) : 0,
      ...AMBIENT.drift.map((d) => Math.floor(now / d)),
    ].join(',');
  }

  /** How often the running lights step, or null while they hold still. */
  private rimPeriod(): number | null {
    // The scoreboard holds still but for the live prompt's lamp, which blinks (and holds lit under reduced motion).
    if (this.rim === 'progress') return !this.reduced && this.progress.includes('live') ? AMBIENT.rimStep * 4 : null;
    if (this.rim === 'fast' || this.rim === 'party') return AMBIENT.rimStepFast;
    if (this.rim === 'chase' || this.rim === 'flicker') return AMBIENT.rimStep;
    return null;
  }

  /* ------------------------------------------------------------ sequences */

  /** Puts the world in its resting state with no arrival: landed, lit, alien standing. */
  settle(): void {
    this.tweens = [];
    this.completion = false;
    this.farewell = 0;
    this.boarding = 0;
    this.engine = 0;
    this.flight = 0;
    this.endingCamera = 0;
    this.particles = [];
    this.beam = null;
    this.reaction = null;
    this.flyby = null;
    this.meteor = null;
    this.bellyFlicker = [null, null, null];
    this.starFade = 1;
    this.planetRise = 0;
    this.starBoost = 0;
    this.saucer.y = this.saucer.restY;
    this.saucer.visible = true;
    this.saucer.hatch = 1;
    this.saucer.ramp = RAMP_RISE;
    this.saucer.legs = LEG_ROWS;
    this.saucer.squash = false;
    this.saucer.stretch = false;
    this.saucer.hover = 0;
    this.saucer.wobble = 0;
    this.shakeY = 0;
    this.hatchDark = false;
    this.cameraRest = 0;
    this.starsDim = false;
    this.bellyPulse = false;
    this.alien.visible = true;
    this.alien.x = this.alien.homeX;
    this.alien.y = this.groundY - ALIEN_H + 1;
    this.alien.frame = 'auto';
    this.alien.flip = false;
    this.alien.walking = false;
    this.alien.lift = 0;
    this.alien.ramp = 0;
    this.rim = 'progress';
    this.dirty = true;
    this.wake();
  }

  /** Before the landing: an empty night, waiting for the saucer. */
  prepareArrival(): void {
    this.settle();
    this.starFade = 0;
    this.planetRise = 1;
    this.saucer.visible = false;
    this.alien.visible = false;
    this.rim = 'off';
    this.dirty = true;
    this.wake();
  }

  /** Between prompts: the rim back to the score, stars back to normal, beam off. */
  calm(): void {
    if (this.completion) {
      this.settle();
      return;
    }
    this.rim = this.saucer.visible ? 'progress' : 'off';
    this.starBoost = 0;
    this.starsDim = false;
    this.beam = null;
    this.reaction = null;
    this.dirty = true;
    this.wake();
  }

  /** The final empty landing site, without travel or camera motion. */
  settleCompletion(): void {
    this.settle();
    this.applyCompletion();
    this.wake();
  }

  /** Reduced motion's second still: the visitor has gone, and only its marks are left. */
  settleEmptySite(): void {
    this.settle();
    this.applyCompletion();
    this.wake();
  }

  /** Reduced motion keeps the visitor still while its farewell is read. */
  settleFarewell(): void {
    this.settle();
    this.completion = true;
    this.farewell = 1;
    this.wake();
  }

  private applyCompletion(): void {
    this.completion = true;
    this.farewell = 0;
    this.boarding = 1;
    this.engine = 0;
    this.flight = 1;
    this.endingCamera = 1;
    this.cameraRest = 1;
    this.saucer.visible = false;
    this.saucer.y = this.saucer.restY;
    this.saucer.hatch = 0;
    this.saucer.ramp = 0;
    this.saucer.legs = 0;
    this.saucer.hover = 0;
    this.saucer.wobble = 0;
    this.saucer.squash = false;
    this.alien.visible = false;
    this.alien.x = this.alien.homeX;
    this.alien.y = this.groundY - ALIEN_H + 1;
    this.alien.walking = false;
    this.alien.flip = false;
    this.alien.frame = 'auto';
    this.alien.lift = 0;
    this.alien.ramp = 0;
    this.rim = 'off';
    this.starBoost = 0.4;
  }

  /** The landing. Offsets from ARRIVAL; `delay` shifts the whole thing. */
  arrive(delay = 0): void {
    if (this.reduced) {
      this.settle();
      return;
    }
    const A = ARRIVAL;
    // The landing has the sky to itself. Anything due while the opening popup
    // was up would otherwise fire the moment the stars are back, mid-descent.
    const landed = performance.now() + delay + A.done;
    this.nextMeteor = Math.max(this.nextMeteor, landed + AMBIENT.meteorGap / 2);
    this.nextFlyby = Math.max(this.nextFlyby, landed + AMBIENT.flybyFirst);
    this.starFade = 0;
    this.planetRise = 1;
    this.saucer.visible = true;
    this.saucer.y = -SAUCER_H - 4;
    this.saucer.hatch = 0;
    this.saucer.ramp = 0;
    this.saucer.legs = 0;
    this.alien.visible = false;
    this.rim = 'flicker';

    this.at(delay + A.starsUp, 1200, (p) => (this.starFade = p));
    this.at(delay + A.planetRise, A.planetRisen - A.planetRise, (p) => (this.planetRise = 1 - easeOut(p)));
    const fall = A.touchdown - A.saucerEnter;
    const top = -SAUCER_H - 4;
    // A shallow swoop in from the side away from the pad, rocking as it slows.
    const swoop = this.layout === 'side' ? -SWOOP : SWOOP;
    this.at(delay + A.saucerEnter, fall, (p) => {
      const e = easeOut(p);
      this.saucer.y = Math.round(top + (this.saucer.restY - top) * e);
      this.saucer.wobble = Math.round(swoop * (1 - e) + Math.sin(p * 9) * 2 * (1 - p));
    });
    // Its legs fold down, struts first and then the feet, and reach for the ground on the stretch.
    this.at(delay + A.legsDown, FRAME * (LEGS_DOWN.length - 1), (p) => (this.saucer.legs = LEGS_DOWN[Math.round(p * (LEGS_DOWN.length - 1))] ?? LEG_ROWS));
    this.at(delay + A.touchdown - FRAME, FRAME, (p) => {
      this.saucer.stretch = p < 1;
      if (p === 1) this.saucer.legs = LEG_ROWS;
    });
    this.at(delay + A.touchdown, A.settle - A.touchdown, (p) => (this.saucer.squash = p < 1));
    this.at(delay + A.touchdown, 1, (p) => {
      if (p === 1) this.dust();
    });
    // It rebounds a pixel off its feet, and sets down for good in a smaller puff.
    this.at(delay + A.settle, FRAME * 2, (p) => (this.saucer.hover = p < 1 ? 1 : 0));
    this.at(delay + A.settle + FRAME * 2, 1, (p) => {
      if (p === 1) this.puffs({ x: this.saucer.x + FEET.x0, y: this.groundY - 1, w: FEET.x1 - FEET.x0, h: 1 }, 6, false);
    });
    this.at(delay + A.lightsSteady, 1, () => (this.rim = 'progress'));
    // The hatch's light opens across the belly over three frames, then the ramp drops from it a row a frame.
    this.at(delay + A.hatchOpen, FRAME * 2, (p) => (this.saucer.hatch = (Math.round(p * 2) + 1) / 3));
    this.at(delay + A.rampDown, FRAME * (RAMP_RISE - 1), (p) => (this.saucer.ramp = 1 + Math.round(p * (RAMP_RISE - 1))));
    const hatchX = Math.round(this.saucer.x + HATCH_MID - ALIEN_W / 2);
    const facing = this.alien.homeX < hatchX;
    const climb = A.alienOut - CLIMB.dur;
    // It rises through the hatch onto the top of the ramp, head first, a row at a time.
    this.at(delay + A.alienRise, climb - A.alienRise, (p) => {
      this.alien.visible = true;
      this.alien.x = hatchX;
      this.alien.flip = facing;
      this.alien.ramp = RAMP_RISE;
      this.alien.frame = 'idleA';
      this.boarding = 1 - p;
    });
    // Down the ramp in two steps, then onto the ground.
    this.at(delay + climb, CLIMB.dur, (p) => {
      const second = p >= 0.5;
      this.alien.frame = second ? 'climbA' : 'climbB';
      this.alien.ramp = second ? CLIMB.low : CLIMB.high;
    });
    this.at(delay + A.alienOut, A.alienTurn - A.alienOut, (p) => {
      this.alien.visible = true;
      this.alien.walking = p < 1;
      this.alien.ramp = 0;
      this.alien.flip = facing;
      this.alien.x = Math.round(hatchX + (this.alien.homeX - hatchX) * p);
    });
    this.at(delay + A.alienTurn, A.padRaised - A.alienTurn, (p) => {
      this.alien.flip = false;
      this.alien.frame = p < 1 ? 'idleA' : 'hold';
    });
    // The real pad takes off from its hands, so its hands are empty from here.
    this.at(delay + A.padGrow, 1, () => (this.alien.frame = 'auto'));
  }

  /**
   * A short pose: a nod and then a hand at its chin, recoil, shrug, tilt (a
   * mirrored nod), glance, the three-frame celebration, a dance (one arm up,
   * then the other), a wave, a head shake, a slump, a facepalm, or the hand
   * at its chin on its own.
   */
  react(kind: Reaction, delay = 0): void {
    if (this.reduced || !this.alien.visible) return;
    const nodFor = 260;
    const hold: Record<Reaction, number> = {
      nod: nodFor + FRAME * 10,
      recoil: FRAME * 4,
      shrug: 340,
      tilt: 280,
      glance: FRAME * 3,
      celebrate: 150 * 4,
      dance: 150 * 5,
      wave: 150 * 4,
      headshake: 150 * 4,
      slump: 640,
      facepalm: 640,
      note: FRAME * 10,
    };
    this.at(delay, 1, () => {
      const now = performance.now();
      const until = now + hold[kind];
      if (kind === 'celebrate') this.reaction = { frame: 'cheerA', cycle: ['cheerA', 'cheerB', 'cheerC'], flip: false, until };
      else if (kind === 'nod') this.reaction = { frame: 'nod', then: { frame: 'note', at: now + nodFor }, flip: false, until };
      else if (kind === 'dance') this.reaction = { frame: 'waveA', alternate: 'waveA', mirror: true, flip: false, until };
      else if (kind === 'wave') this.reaction = { frame: 'waveA', alternate: 'waveB', flip: false, until };
      else if (kind === 'headshake') this.reaction = { frame: 'lookL', alternate: 'lookR', flip: false, until };
      else if (kind === 'tilt') this.reaction = { frame: 'nod', flip: true, until };
      else if (kind === 'glance') this.reaction = { frame: 'lookDown', flip: false, until };
      else this.reaction = { frame: kind, flip: false, until };
    });
  }

  /** Watching the clock (`on`), the alien taps its foot until it stops. Nothing under reduced motion. */
  tapFoot(on: boolean): void {
    if (on && this.reduced) return;
    this.tapping = on;
    this.wake();
  }

  /**
   * The round's seven prompts, as `selectProgressLamps` gives them. The rim
   * shows them whenever it is in its resting 'progress' mode: off ahead, the
   * live prompt blinking phosphor, each finished prompt in its tier's colour.
   */
  setProgress(lamps: readonly ProgressLamp[]): void {
    this.progress = Array.from({ length: ROUND_LAMPS }, (_, i) => lamps[i] ?? 'off');
    this.wake();
  }

  /** The alien jumps `height` world pixels and lands again. */
  hop(delay = 0, height = 3): void {
    if (this.reduced) return;
    this.at(delay, FRAME * 6, (p) => (this.alien.lift = Math.round(Math.sin(Math.PI * p) * height)));
  }

  /** The saucer hops off its legs, rocking as it goes, and lands in a puff of dust. */
  bounce(delay = 0, dur = FRAME * 14): void {
    if (this.reduced) return;
    this.at(delay, dur, (p) => {
      this.saucer.hover = Math.round(Math.sin(Math.PI * p) * 5);
      this.saucer.wobble = p < 1 ? Math.round(Math.sin(p * Math.PI * 4)) : 0;
    });
    this.at(delay + dur, 1, () => this.dust());
  }

  /** The saucer coughs: its lights stutter, the hull squashes onto its legs and puffs smoke. */
  sputter(delay = 0): void {
    if (this.reduced) return;
    this.rimMode('flicker', delay);
    this.at(delay, FRAME * 4, (p) => (this.saucer.squash = p < 1 && Math.floor(p * 4) % 2 === 0));
    this.at(delay, 1, () => this.puffs({ x: this.saucer.x + 6, y: this.saucer.y + 1, w: SAUCER_W - 12, h: 2 }, 10, false));
    this.rimMode('progress', delay + FRAME * 14);
  }

  /** Grey smoke rising off a rect (CSS px), drifting as it thins. */
  smoke(from: CssRect, delay = 0, count = 14): void {
    if (this.reduced) return;
    const r = this.toWorld(from);
    this.at(delay, 1, () => this.puffs(r, count, true));
  }

  private puffs(r: WRect, count: number, front: boolean): void {
    const t0 = performance.now();
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: r.x + this.rand() * r.w,
        y: r.y + this.rand() * r.h,
        vx: (this.rand() - 0.5) * 0.012,
        vy: -0.008 - this.rand() * 0.014,
        t0: t0 + this.rand() * 160,
        life: 520 + this.rand() * 360,
        color: this.col(this.rand() < 0.5 ? 'ink-faint' : 'ink-dim'),
        gravity: 0,
        front,
      });
    }
  }

  /** The open sky over the landing site, clear of the pad: where the ship's own displays go. */
  private skyOverCast(): WRect {
    const floor = this.groundY - SAUCER_H - 12;
    const top = Math.max(this.topLimit + 6, floor - 80);
    const right = this.layout === 'side' ? Math.max(12, this.pad.x - 6) : this.W - 6;
    return { x: 6, y: top, w: Math.max(1, right - 6), h: Math.max(1, floor - top) };
  }

  /** The saucer fires `count` flares into the sky over the cast, `stagger` apart, each bursting in its colour. */
  fireworks(delay = 0, count = 3, stagger = FRAME * 5): void {
    if (this.reduced || !this.saucer.visible) return;
    const sky = this.skyOverCast();
    const cx = this.saucer.x + SAUCER_W / 2;
    const colors = ['ok', 'phos', 'scan', 'rare'];
    for (let i = 0; i < count; i++) {
      const x = Math.round(Math.max(sky.x, Math.min(sky.x + sky.w, cx + (i - (count - 1) / 2) * 24 + (this.rand() - 0.5) * 8)));
      const y = Math.round(sky.y + sky.h * (0.15 + this.rand() * 0.45));
      this.at(delay + i * stagger, 1, () => this.flare(i % 3, x, y, colors[i % colors.length] ?? 'ok'));
    }
  }

  /** A shower of shooting stars across the open sky over the cast, `stagger` apart. */
  shower(delay = 0, count = 5, stagger = FRAME * 3): void {
    if (this.reduced) return;
    const sky = this.skyOverCast();
    for (let i = 0; i < count; i++) {
      const x = Math.round(sky.x + this.rand() * Math.max(1, sky.w - 40));
      const y = Math.round(sky.y + this.rand() * sky.h * 0.6);
      this.at(delay + i * stagger, 1, () => this.streak(x, y));
    }
  }

  /** One falling star: a bright head with a fading tail on the same path, down and to the right. */
  private streak(x: number, y: number): void {
    const t0 = performance.now();
    const life = 420 + this.rand() * 160;
    const v = 0.07 + this.rand() * 0.03;
    ['ink-bright', 'ink-bright', 'ink', 'ink-dim', 'ink-faint'].forEach((c, k) => {
      this.particles.push({ x, y, vx: v, vy: v / 2, gravity: 0, t0: t0 + k * 16, life: life - k * 16, color: this.col(c), front: false, steady: k < 2 });
    });
  }

  /** The beam sweeps a row (lock), flags it in the warning colour (misplaced), or covers the pad (win). */
  beamAt(kind: BeamKind, target: CssRect, delay: number, dur: number, options: { arrow?: 'up' | 'down'; cell?: CssRect } = {}): void {
    if (this.reduced) return;
    const color = kind === 'flag' ? this.col('warnBeam') : kind === 'wide' ? this.col('okBeam') : this.col('beam');
    const t = this.toWorld(target);
    const cell = options.cell ? this.toWorld(options.cell) : null;
    this.at(delay, 1, () => {
      this.beam = { kind, target: t, t0: performance.now(), dur, color, arrow: options.arrow ?? null, cell };
    });
    // The saucer lifts off its legs a little while it scans.
    this.at(delay, dur, (p) => (this.saucer.hover = p < 0.15 ? Math.round(p / 0.05) : p > 0.85 ? Math.round((1 - p) / 0.05) : 3));
  }

  /** Strike lamps under the saucer: snap to `lit` of three, the spent ones dark from the left as on the pad. */
  setLamps(lit: number): void {
    this.belly = [0, 1, 2].map((i) => i >= 3 - lit);
    this.wake();
  }

  /** A key goes down, and the ship's lamps answer it. */
  pulseBelly(delay = 0): void {
    if (this.reduced) return;
    this.at(delay, FRAME * 3, (p) => (this.bellyPulse = p < 1));
  }

  /** Far off, high up, one last point of light. The ship and its surveyor are long gone by now. */
  distantGlint(delay = 0): void {
    if (this.reduced) return;
    const x = Math.round(this.W * (this.layout === 'side' ? 0.47 : 0.6));
    const y = Math.round(Math.max(5, Math.min(this.topLimit + 10, this.groundY * 0.2)));
    this.at(delay, 1, () => {
      const t0 = performance.now();
      const spark = (dx: number, dy: number, color: string, life: number) =>
        this.particles.push({ x: x + dx, y: y + dy, vx: 0, vy: 0, gravity: 0, t0, life, color: this.col(color), front: false, steady: true });
      spark(0, 0, 'ink-bright', FRAME * 6);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) spark(dx, dy, 'scan-soft', FRAME * 3);
    });
  }

  /** One belly lamp flickers and dies. */
  lampOut(index: number, delay = 0): void {
    if (this.reduced) {
      this.at(delay, 1, () => (this.belly[index] = false));
      return;
    }
    this.at(delay, DURATION.flicker, (p) => {
      this.bellyFlicker[index] = p < 1 ? p : null;
      if (p === 1) this.belly[index] = false;
    });
  }

  rimMode(mode: RimMode, delay = 0): void {
    this.at(delay, 1, () => (this.rim = mode));
  }

  /** The stars brighten, and hold. */
  brighten(delay = 0, amount = 1): void {
    this.at(delay, 300, (p) => (this.starBoost = Math.max(this.starBoost, p * amount)));
  }

  /** The last seconds of a prompt: every star a tone dimmer, until this or calm() clears it. */
  dimStars(on: boolean): void {
    this.starsDim = on;
    this.wake();
  }

  /** A short brightening of a few stars, then back. */
  flareStars(delay = 0): void {
    if (this.reduced) return;
    this.at(delay, 600, (p) => (this.starBoost = (p < 0.5 ? p : 1 - p) * 1.6));
  }

  /** Sparks rising off the top of a rect (CSS px), in the success colour. */
  burst(from: CssRect, delay = 0): void {
    if (this.reduced) return;
    const r = this.toWorld(from);
    this.at(delay, 1, () => {
      const t0 = performance.now();
      for (let i = 0; i < 36; i++) {
        this.particles.push({
          x: r.x + this.rand() * r.w,
          y: r.y + this.rand() * 6,
          vx: (this.rand() - 0.5) * 0.02,
          vy: -0.03 - this.rand() * 0.05,
          t0: t0 + this.rand() * 200,
          life: 700 + this.rand() * 500,
          color: this.col(this.rand() < 0.7 ? 'okSpark' : 'ink-bright'),
          gravity: 0.00002,
          front: true,
        });
      }
    });
  }

  /** A puff of pixel dust from under the hull. */
  private dust(): void {
    const t0 = performance.now();
    const baseY = this.groundY;
    for (let i = 0; i < 18; i++) {
      const left = i % 2 === 0;
      this.particles.push({
        x: this.saucer.x + (left ? FEET.x0 : FEET.x1),
        y: baseY - 1,
        vx: (left ? -1 : 1) * (0.012 + this.rand() * 0.03),
        vy: -0.01 - this.rand() * 0.02,
        t0,
        life: 380 + this.rand() * 300,
        color: this.col(this.rand() < 0.5 ? 'ink-faint' : 'pad-hi'),
        gravity: 0.00006,
        front: false,
      });
    }
  }

  /**
   * The surveyor boards, seals the hatch, then arcs away into a single distant
   * light. After a strong round the ship salutes first, and the farewell waits.
   */
  complete(delay = 0, salute = false): void {
    if (this.reduced) {
      this.settleCompletion();
      return;
    }
    this.settle();
    this.completion = true;
    this.alien.frame = 'hold';
    const T = salute ? COMPLETION_SALUTE : COMPLETION;
    this.react('celebrate', delay + T.celebrate);
    this.at(delay, T.board, (p) => (this.endingCamera = smooth(p)));
    // Until the glass has cleared: the salute's own cheer must outlive this.
    this.at(delay + T.lowerPad, COMPLETION.thanks - T.lowerPad, () => {
      this.reaction = null;
      this.alien.frame = 'idleA';
    });
    if (salute) this.salute(delay + COMPLETION.thanks);
    this.at(delay + T.thanks, FRAME * 2, (p) => (this.farewell = p));
    // It waves its thanks where it stands, facing you as it did all round, until the balloon closes.
    this.at(delay + T.thanks, 1, () => {
      this.reaction = { frame: 'waveA', alternate: 'waveB', flip: false, until: performance.now() + T.farewellDone - T.thanks };
    });
    this.at(delay + T.farewellDone, T.walkBack - T.farewellDone, (p) => (this.farewell = 1 - smooth(p)));
    this.at(delay + T.walkBack, 1, () => {
      this.alien.flip = this.saucer.x + HATCH_MID > this.alien.homeX + ALIEN_W / 2;
    });
    const climb = T.board - CLIMB.dur;
    this.at(delay + T.walkBack, climb - T.walkBack, (p) => {
      const hatchX = Math.round(this.saucer.x + HATCH_MID - ALIEN_W / 2);
      this.alien.walking = p < 1;
      this.alien.x = Math.round(this.alien.homeX + (hatchX - this.alien.homeX) * smooth(p));
      this.alien.frame = 'idleA';
    });
    // Up the ramp in two steps, to stand in the hatch.
    this.at(delay + climb, CLIMB.dur, (p) => {
      const second = p >= 0.5;
      this.alien.walking = false;
      this.alien.frame = second ? 'climbB' : 'climbA';
      this.alien.ramp = second ? CLIMB.high : CLIMB.low;
    });
    this.at(delay + T.board, T.hatchClose - T.board, (p) => {
      this.alien.ramp = RAMP_RISE;
      this.alien.frame = 'idleA';
      this.boarding = p;
      if (p === 1) this.alien.visible = false;
    });
    this.at(delay + T.hatchClose - FRAME * 3, FRAME * 3, (p) => (this.hatchDark = p > 0.33 && p < 0.67));
    // Aboard: the ramp folds up a row a frame, and the hatch's light closes behind it.
    this.at(delay + T.rampUp, FRAME * (RAMP_RISE - 1), (p) => (this.saucer.ramp = RAMP_RISE - 1 - Math.round(p * (RAMP_RISE - 1))));
    this.at(delay + T.rampUp + FRAME * (RAMP_RISE - 1), FRAME * 2, (p) => (this.saucer.hatch = 1 - p));
    this.rimMode('fast', delay + T.powerUp);
    this.at(delay + T.powerUp, T.liftOff - T.powerUp, (p) => {
      this.engine = easeOut(p);
      this.belly = [true, true, true];
      this.saucer.hover = Math.round(smooth(p) * 3);
      this.starBoost = p * 0.3;
    });
    this.at(delay + T.liftOff, 1, () => this.dust());
    this.at(delay + T.liftOff, FRAME * 2, (p) => (this.shakeY = p < 1 ? -1 : 0));
    // The legs fold up under it as it leaves the ground.
    this.at(delay + T.legsUp, FRAME * (LEG_ROWS - 1), (p) => (this.saucer.legs = LEG_ROWS - 1 - Math.round(p * (LEG_ROWS - 1))));
    this.at(delay + T.gone, T.handoff - T.gone, (p) => (this.cameraRest = p));
    this.at(delay + T.liftOff, T.gone - T.liftOff, (p) => {
      this.flight = p;
      this.engine = 1 - smooth(clamp01((p - 0.66) / 0.3));
      this.starBoost = 0.3 + p * 0.3;
      if (p === 1) {
        this.saucer.visible = false;
        this.saucer.hover = 0;
        this.engine = 0;
        this.rim = 'off';
      }
    });
  }

  /** A strong round: the ship lifts, its lights chase in four colours, and it fires flares over the cast. */
  private salute(delay: number): void {
    const S = SALUTE;
    this.rimMode('party', delay + S.lift);
    this.at(delay + S.lift, FRAME * 3, (p) => (this.saucer.hover = Math.round(p * 2)));
    this.at(delay + S.settle, FRAME * 3, (p) => (this.saucer.hover = Math.round((1 - p) * 2)));
    this.rimMode('progress', delay + S.settle);
    this.react('celebrate', delay + S.burst);
    // Burst high in the final shot's frame, so the sparks stay in view as the camera pushes in.
    const view = this.cameraView(1);
    const top = Math.max(view.y, this.topLimit) + 8;
    const floor = this.groundY - SAUCER_H - 14;
    const spots = [
      { fx: 0.3, fy: 0.3, color: 'ok' },
      { fx: 0.52, fy: 0.14, color: 'phos' },
      { fx: 0.74, fy: 0.32, color: 'scan' },
    ];
    spots.forEach(({ fx, fy, color }, i) => {
      const x = Math.round(Math.max(view.x + 6, Math.min(view.x + view.w - 6, view.x + view.w * fx)));
      const y = Math.round(Math.max(top, Math.min(floor, view.y + view.h * fy)));
      this.at(delay + S.launch + i * S.flareStagger, 1, () => this.flare(i, x, y, color));
    });
  }

  /** One flare: it climbs off the hull to (x, y), slowing to a stop, and bursts there. */
  private flare(i: number, x: number, y: number, color: string): void {
    const t0 = performance.now();
    const climb = SALUTE.burst - SALUTE.launch;
    // Off the rim, from the second, third and fourth lamps.
    const x0 = this.saucer.x + (RIM_LIGHTS[1 + i] ?? SAUCER_W / 2);
    const y0 = this.saucer.y - this.saucer.hover + RIM_Y;
    // Thrown at twice the average speed and slowed evenly, it stops exactly at the top.
    const vx = (x - x0) / climb;
    const vy = (2 * (y - y0)) / climb;
    const gravity = (-2 * (y - y0)) / (climb * climb);
    ['ink-bright', 'ink', 'ink-dim', 'ink-faint'].forEach((c, k) => {
      this.particles.push({ x: x0, y: y0, vx, vy, gravity, t0: t0 + k * FRAME, life: climb - k * FRAME, color: this.col(c), front: false, steady: true });
    });
    const at = t0 + climb;
    const lit = this.col(color);
    const bright = this.col('ink-bright');
    const still = (dx: number, dy: number, c: RGBA, life: number) =>
      this.particles.push({ x: x + dx, y: y + dy, vx: 0, vy: 0, gravity: 0, t0: at, life, color: c, front: false, steady: true });
    // The flash: a bright core for a frame, and a cross in the flare's colour for two.
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) still(dx, dy, bright, FRAME);
    for (let r = 2; r <= 4; r++) [[r, 0], [-r, 0], [0, r], [0, -r]].forEach(([dx = 0, dy = 0]) => still(dx, dy, lit, FRAME * 2));
    // Then a ring of sparks, falling as they spread and thinning out as they go.
    for (let s = 0; s < 28; s++) {
      const a = (s / 28) * Math.PI * 2 + (this.rand() - 0.5) * 0.4;
      const v = 0.025 + this.rand() * 0.03;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        gravity: 0.00006,
        t0: at,
        life: 480 + this.rand() * 240,
        color: this.rand() < 0.75 ? lit : bright,
        front: false,
      });
    }
  }

  /** Abandon: the alien takes the pad back. */
  retrieve(delay = 0): void {
    if (this.reduced) return;
    this.at(delay + ABANDON.takeBack, ABANDON.handoff, (p) => (this.alien.frame = p < 0.8 ? 'hold' : 'auto'));
  }

  /* ----------------------------------------------------------------- draw */

  private draw(now: number): void {
    const { W, H, b32, f32 } = this;
    this.lastDrawAt = now;
    const hasFront = Boolean(this.beam && this.actorsFit) || this.particles.some((p) => p.front);
    this.look = this.lookAt(now);
    b32.set(this.look.sky);
    if (hasFront || this.frontVisible) f32.fill(0);

    this.drawStars(now);
    this.drawCompanion(now);
    this.drawPlanet();
    this.behindSkyline = true;
    this.drawFlyby(now);
    this.drawMeteor(now);
    this.behindSkyline = false;
    this.drawMastLight(now);
    if (this.actorsFit) {
      this.drawContactShadows();
      this.drawContrail();
      this.drawEngine(now);
      this.drawSaucer(now);
      this.drawAlien(now);
      this.drawFarewell();
    } else this.drawVisitor(now);
    this.drawParticles(now);
    this.drawBeam(now);

    this.bbctx.putImageData(this.back, 0, 0);
    this.bctx.imageSmoothingEnabled = false;
    const view = this.cameraView();
    this.bctx.drawImage(this.bbuf, view.x, view.y, view.w, view.h, 0, 0, view.w * view.k, view.h * view.k);
    // Usually nothing crosses the glass. Upload the front only for an effect,
    // plus one clear when that effect ends, instead of a second full canvas.
    if (hasFront || this.frontVisible) {
      this.fbctx.putImageData(this.front, 0, 0);
      this.fctx.imageSmoothingEnabled = false;
      this.fctx.clearRect(0, 0, W * this.scale, H * this.scale);
      this.fctx.drawImage(this.fbuf, view.x, view.y, view.w, view.h, 0, 0, view.w * view.k, view.h * view.k);
    }
    this.frontVisible = hasFront;
  }

  /**
   * A quiet push toward the cast, in up to three held cuts: each world pixel is
   * always `k` whole device pixels, and the last partial pixel falls off the edge.
   */
  private cameraView(camera = this.endingCamera): WRect & { k: number } {
    const reach = Math.floor(this.scale * CAMERA_ZOOM) - this.scale;
    const cuts = Math.min(3, reach);
    const k = this.scale + (cuts ? Math.round((Math.round(camera * cuts) / cuts) * reach) : 0);
    const w = Math.min(this.W, Math.ceil((this.W * this.scale) / k));
    const h = Math.min(this.H, Math.ceil((this.H * this.scale) / k));
    const castX = (this.saucer.x + SAUCER_W / 2 + this.alien.homeX + ALIEN_W / 2) / 2;
    const ship = this.saucerPose();
    const follow = this.completion ? smooth(clamp01(this.flight * 1.5)) : 0;
    const cx = castX + (ship.x + ship.w / 2 - castX) * follow;
    const rest = this.groundY - CAMERA_LIFT;
    const cy = rest + (ship.y - rest) * follow * (0.5 - this.cameraRest * 0.2);
    return {
      x: Math.max(0, Math.min(this.W - w, Math.round(cx - w / 2))),
      y: Math.max(0, Math.min(this.H - h, Math.round(cy - h / 2) + this.shakeY)),
      w,
      h,
      k,
    };
  }

  /** Perspective is sampled into integer-sized sprites, never a softened CSS transform. */
  private saucerPose(p = this.flight): WRect {
    const climb = easeIn(p);
    const distance = smooth(clamp01((p - 0.13) / 0.82));
    const w = Math.max(1, Math.round(SAUCER_W * (1 - distance * 0.94)));
    const h = Math.max(1, Math.round(SAUCER_H * (w / SAUCER_W)));
    const startX = this.saucer.x + SAUCER_W / 2;
    const endX = this.W * (this.layout === 'side' ? 0.47 : 0.6);
    const skyY = Math.max(5, Math.min(this.topLimit + 10, this.groundY * 0.2));
    return {
      x: Math.round(startX + (endX - startX) * smooth(p) - w / 2 + this.saucer.wobble),
      y: Math.round(this.saucer.y - this.saucer.hover + (skyY - this.saucer.restY) * climb),
      w,
      h,
    };
  }

  /** Small contact patches keep the tiny cast planted in the landing site. */
  private drawContactShadows(): void {
    const s = this.saucer;
    if (s.visible) {
      const pose = this.saucerPose();
      const height = Math.max(0, s.restY - pose.y);
      const strength = clamp01(1 - height / 36);
      // Cast away from the light, one pixel to the lower right.
      const cx = pose.x + Math.floor(pose.w / 2) + 1;
      const radius = Math.round(SAUCER_W * 0.48 - height * 0.08);
      if (strength > 0) {
        for (let dy = -2; dy <= 3; dy++) {
          for (let dx = -radius - 4; dx <= radius + 4; dx++) {
            const q = (dx / (radius + 4)) ** 2 + (dy / 3) ** 2;
            if (q > 1 || bayer(cx + dx, this.groundY + dy) > strength * (1 - q * 0.7)) continue;
            const c = q < 0.35 ? this.look.landing : this.look.landingEdge;
            this.set(this.b32, cx + dx, this.groundY + 2 + dy, c);
          }
        }
        for (let dx = -radius; dx <= radius; dx++) {
          if (bayer(cx + dx, this.groundY + 2) < strength * 0.8) {
            this.set(this.b32, cx + dx, this.groundY + 2, this.look.deep);
          }
        }
      }
    }
    if (this.completion && !s.visible) this.drawScorch();
    // Only under feet on the ground that show: none while it is on the ramp or tucked into the hatch.
    const { dip, maxY } = this.hatchClip();
    if (this.alien.visible && this.alien.ramp === 0 && this.alien.y + ALIEN_H - 1 + dip <= maxY) {
      const cx = this.alien.x + Math.floor(ALIEN_W / 2) + 1;
      for (let dx = -6; dx <= 6; dx++) {
        this.set(this.b32, cx + dx, this.groundY + 2, this.look.deep);
        if (Math.abs(dx) < 4 && (cx + dx) % 2 === 0) this.set(this.b32, cx + dx, this.groundY + 3, this.look.hill);
      }
    }
  }

  /**
   * What the ship leaves: scorched sand where it stood, and a one-pixel ring
   * burnt through the outer points of its three feet.
   */
  private drawScorch(): void {
    // Both centre on the ship's middle, between its two middle columns, and mirror about it.
    const mid = this.saucer.x + (SAUCER_W - 1) / 2;
    const rx = Math.round(SAUCER_W * 0.44);
    const burnt = this.look.deep;
    for (let dy = -2; dy <= 2; dy++) {
      for (let x = Math.ceil(mid - rx); x <= Math.floor(mid + rx); x++) {
        const dx = x - mid;
        const q = (dx / rx) ** 2 + (dy / 3) ** 2;
        const y = this.groundY + 3 + dy;
        // The dither counts out from the middle both ways, so the burn is its own mirror image.
        if (q > 1 || bayer(Math.abs(dx) - 0.5, y) > 0.7 * (1 - q * 0.6)) continue;
        this.set(this.b32, x, y, mix(this.b32[y * this.W + x] ?? 0, burnt, 0.6));
      }
    }
    // The ring: as wide as the outer feet, flattened onto the ground, a pixel thick. Its far side runs under the rear foot.
    const ring = { y: this.groundY + 2, rx: (FEET.x1 - FEET.x0) / 2, ry: 2 };
    for (let x = this.saucer.x + FEET.x0; x <= this.saucer.x + FEET.x1; x++) {
      const reach = ring.ry * Math.sqrt(Math.max(0, 1 - ((x - mid) / ring.rx) ** 2));
      this.set(this.b32, x, Math.round(ring.y - reach), burnt);
      this.set(this.b32, x, Math.round(ring.y + reach), burnt);
    }
  }

  /** The way up: three pixels of pale exhaust behind the ship, thinning by dither as it climbs away. */
  private drawContrail(): void {
    if (!this.completion || this.flight <= 0 || !this.saucer.visible) return;
    const tail = this.col('scan-soft');
    const steps = 32;
    const near = this.saucerPose(0);
    let from = { x: near.x + Math.floor(near.w / 2), y: this.hullBottom(near) };
    for (let i = 1; i <= steps; i++) {
      const pose = this.saucerPose((this.flight * i) / steps);
      const to = { x: pose.x + Math.floor(pose.w / 2), y: this.hullBottom(pose) };
      const keep = (i / steps) * (1 - this.flight * 0.5);
      for (let y = from.y; y > to.y; y--) {
        const x = Math.round(from.x + ((to.x - from.x) * (from.y - y)) / Math.max(1, from.y - to.y));
        for (let dx = -1; dx <= 1; dx++) if (bayer(x + dx, y) < keep) this.set(this.b32, x + dx, y, tail);
      }
      from = to;
    }
  }

  private set(buf: Uint32Array, x: number, y: number, c: RGBA): void {
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    if (this.behindSkyline && y >= this.groundY - (this.skyline[x] ?? 0)) return;
    buf[(y | 0) * this.W + (x | 0)] = c;
  }

  private drawStars(now: number): void {
    const tw = Math.floor(now / AMBIENT.twinkle);
    const tones = [this.col('ink-faint'), this.col('ink-dim'), this.col('ink-bright')];
    const boost = this.starBoost;
    for (const s of this.stars) {
      // As the night comes up star by star, and as the evening darkens.
      if (s.order > this.starFade * this.look.stars) continue;
      const drift = this.reduced ? 0 : Math.floor(now / (AMBIENT.drift[s.depth] ?? 1));
      const x = (((s.x - drift) % this.W) + this.W) % this.W;
      if (s.y >= this.groundY - (this.skyline[x] ?? 0)) continue;
      let level: number = s.depth - (this.starsDim ? 1 : 0);
      // Two beats: it dips, then sparkles.
      const beat = s.twinkles && !this.reduced ? (tw + s.phase) % 6 : -1;
      if (beat === 0) level -= 1;
      if (beat === 1) level += 1;
      if (boost > 0 && s.order < boost * 0.6) level += 1;
      this.set(this.b32, x, s.y, level >= 2 && s.tint ? this.col(s.tint) : (tones[Math.max(0, Math.min(2, level))] ?? 0));
      if (s.depth === 2 && level >= 2 && (s.phase % 3 === 0 || boost > 0.5 || beat === 1)) {
        const dim = tones[1] ?? 0;
        this.set(this.b32, x - 1, s.y, dim);
        this.set(this.b32, x + 1, s.y, dim);
        this.set(this.b32, x, s.y - 1, dim);
        this.set(this.b32, x, s.y + 1, dim);
      }
    }
  }

  private drawPlanet(): void {
    if (this.planetRise >= 1) return;
    const rise = Math.round(this.planetRise * 14);
    const { x, y } = this.planet;
    for (const layer of [this.planet.back, this.planet.body, this.planet.front]) {
      for (const [dx, dy, c] of layer) {
        const py = y + dy + rise;
        if (py >= this.groundY - (this.skyline[x + dx] ?? 0)) continue;
        this.setFaint(x + dx, py, c);
      }
    }
  }

  /** A planet's pixel, pale against a sky that is still light: as strong as the light lets the planets show. */
  private setFaint(x: number, y: number, c: RGBA): void {
    const show = this.look.planets;
    if (show >= 1) this.set(this.b32, x, y, c);
    else if (x >= 0 && y >= 0 && x < this.W && y < this.H) this.set(this.b32, x, y, mix(this.b32[y * this.W + x] ?? 0, c, show));
  }

  private drawCompanion(now: number): void {
    const planet = this.companion;
    if (!planet.r || this.planetRise >= 1) return;
    const frame = ((this.reduced ? 0 : Math.floor(now / AMBIENT.planetStep)) + planet.phase) % AMBIENT.planetFrames;
    const x = planet.x - (this.reduced ? 0 : Math.min(planet.travel, Math.floor(now / (AMBIENT.drift[0] ?? 1))));
    const y = planet.y + Math.round(this.planetRise * 14);
    for (const layer of [planet.halo, planet.frames[frame] ?? []]) {
      for (const [dx, dy, color] of layer) {
        if (y + dy >= this.groundY - (this.skyline[x + dx] ?? 0)) continue;
        this.setFaint(x + dx, y + dy, color);
      }
    }
  }

  /** Engine light uses stepped colour bands and ordered dither, matching the rest of the world. */
  private drawEngine(now: number): void {
    if (!this.saucer.visible) return;
    const pose = this.saucerPose();
    const cx = pose.x + Math.floor(pose.w / 2);
    const bottom = this.hullBottom(pose);
    if (this.engine <= 0) {
      if (this.saucer.hatch > 0 && this.boarding < 1 && !this.hatchDark) {
        // A quiet spill while the visitor is out; the full light once it heads home.
        const half = Math.round(this.saucer.hatch * (this.completion ? 7 : 3));
        const pitch = this.completion ? 2 : 4;
        for (let y = this.saucer.y + HATCH_Y1; y <= this.groundY; y++) {
          for (let dx = -half; dx <= half; dx++) {
            if ((cx + dx + y) % pitch === 0) this.set(this.b32, cx + dx, y, this.col('scan-soft'));
          }
        }
        const spill = half + 2;
        for (let dx = -spill; dx <= spill; dx++) {
          if ((dx + this.groundY) % 2 === 0) this.set(this.b32, cx + dx, this.groundY + 1, this.look.landing);
        }
      }
      return;
    }
    if (!this.completion) return;
    const height = Math.max(2, Math.round((5 + this.flight * 19) * this.engine * (pose.w / SAUCER_W)));
    const half = Math.max(1, Math.round(pose.w * 0.15));
    const pulse = this.reduced ? 0 : Math.floor(now / 66) % 2;
    for (let dy = 0; dy < height; dy++) {
      const t = dy / height;
      const spread = Math.max(1, Math.round(half * (1 - t * 0.7)));
      for (let dx = -spread - 1; dx <= spread + 1; dx++) {
        const edge = Math.abs(dx) >= spread;
        if (edge && bayer(cx + dx, bottom + dy) > this.engine * (1 - t)) continue;
        const core = !edge && t < 0.4 && Math.abs(dx) < Math.max(1, spread - 1);
        this.set(this.b32, cx + dx, bottom + dy, this.col(core ? 'engineCore' : edge ? 'engineGlow' : 'scan'));
      }
      if (dy === height - 1 && pulse && height > 5) this.set(this.b32, cx, bottom + dy + 1, this.col('scan-soft'));
    }
    if (this.flight < 0.2) {
      const radius = Math.round(8 + this.engine * 13);
      for (let dy = 0; dy < 4; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const amount = this.engine * (1 - Math.abs(dx) / radius) * (1 - dy / 5) * 0.6;
          if (bayer(cx + dx, this.groundY + dy) < amount) this.set(this.b32, cx + dx, this.groundY + dy, this.look.landing);
        }
      }
    }
  }

  /** Where the cast cannot fit, a small ship hovers near the horizon, so the world still has its visitor. */
  private drawVisitor(now: number): void {
    if (!this.saucer.visible || this.completion) return;
    const x = this.W - MINI_W - 14;
    const y = this.groundY - MINI_H - 3;
    this.blit(this.b32, SAUCER_MINI, x, y, this.look.ship, false);
    const n = MINI_RIM.length;
    const lead = this.reduced ? 0 : Math.floor(now / AMBIENT.rimStep) % n;
    MINI_RIM.forEach((lx, i) => {
      const c = i === lead ? this.col('phos') : (i + 1) % n === lead ? this.col('phos-soft') : this.look.lampOff;
      this.set(this.b32, x + lx, y + MINI_RIM_Y, c);
    });
  }

  /** Another saucer of the fleet crossing the far sky: running lights chasing, its engine glowing behind it. */
  private drawFlyby(now: number): void {
    const f = this.flyby;
    if (!f) return;
    const p = clamp01((now - f.t0) / f.dur);
    const span = this.W + MINI_W * 2;
    const x = Math.round(f.dir > 0 ? -MINI_W + p * span : this.W - p * span);
    const y = Math.round(f.y + f.climb * p + Math.sin(p * Math.PI * 6) * 1.2);
    const pulse = Math.floor(now / AMBIENT.flybyPulse) % 2;

    // Exhaust: stepped bands thinning into dither behind the hull, as on the departing saucer.
    const tail = [this.col('engineCore'), this.col('scan'), this.col('scan'), this.col('scan-soft'), this.col('scan-soft'), this.col('engineGlow'), this.col('engineGlow')];
    const back = f.dir > 0 ? x - 1 : x + MINI_W;
    const ty = y + MINI_RIM_Y + 1;
    tail.forEach((c, i) => {
      const tx = back - f.dir * i;
      if (i >= 4 && bayer(tx, ty) < (i - 3) / 4) return;
      this.set(this.b32, tx, ty, c);
    });
    if (pulse) this.set(this.b32, back - f.dir * tail.length, ty, this.col('engineGlow'));

    this.blit(this.b32, SAUCER_MINI, x, y, this.look.ship, false);

    // Its belly glows like the main ship's engine: a bright core, a dithered skirt that pulses.
    const ex = x + MINI_ENGINE.x;
    const ey = y + MINI_ENGINE.y;
    this.set(this.b32, ex, ey, this.col('engineCore'));
    this.set(this.b32, ex - 1, ey, this.col('engineGlow'));
    this.set(this.b32, ex + 1, ey, this.col('engineGlow'));
    if (pulse) this.set(this.b32, ex, ey + 1, this.col('scan-soft'));

    // Running lights chase the way it is flying, a lead bulb and a softer one behind.
    const n = MINI_RIM.length;
    const lead = Math.floor(now / AMBIENT.rimStep) % n;
    MINI_RIM.forEach((lx, i) => {
      const k = f.dir > 0 ? i : n - 1 - i;
      const c = k === lead ? this.col('phos') : (k + 1) % n === lead ? this.col('phos-soft') : this.look.lampOff;
      this.set(this.b32, x + lx, y + MINI_RIM_Y, c);
    });
  }

  /** A shooting star: a bright head on a shallow diagonal, its tail growing, then burning out into dither. */
  private drawMeteor(now: number): void {
    const m = this.meteor;
    if (!m) return;
    const p = clamp01((now - m.t0) / m.dur);
    const head = Math.round(easeOut(p) * m.reach);
    const fade = 1 - smooth(clamp01((p - 0.6) / 0.4));
    const tail = Math.max(1, Math.round(m.len * Math.min(1, p * 3) * fade));
    const at = (k: number) => ({ x: m.x + m.dir * k, y: m.y + Math.floor(k / m.run) });
    for (let i = tail; i >= 1; i--) {
      const k = head - i;
      if (k < 0) continue;
      const t = i / tail;
      const { x, y } = at(k);
      if (t > 0.7 && bayer(x, y) < (t - 0.7) * 3) continue;
      this.set(this.b32, x, y, this.col(t <= 0.2 ? 'ink-bright' : t <= 0.45 ? 'scan' : t <= 0.7 ? 'scan-soft' : 'ink-dim'));
    }
    if (p >= 0.9) return;
    const { x, y } = at(head);
    this.set(this.b32, x, y, this.col('ink-bright'));
    // A soft halo above and below the head keeps it bright against the sky.
    this.set(this.b32, x, y - 1, this.col('scan-soft'));
    this.set(this.b32, x, y + 1, this.col('scan-soft'));
    // It catches light as it begins: a one-pixel glint for a few frames.
    if (now - m.t0 < FRAME * 3) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) this.set(this.b32, x + dx, y + dy, this.col('scan-soft'));
    }
  }

  /**
   * The far desert range behind the hills: worn peaks from a few seeded waves,
   * and a mesa or two standing flat-topped above them. It keeps below the
   * fleet's flight lane, and stays low on a short sky.
   */
  private raiseRidge(): number[] {
    const { W } = this;
    const rand = mulberry32(this.seed * 22695477 + 1);
    const top = Math.max(4, Math.min(20, Math.round((this.groundY - this.topLimit) * 0.22)));
    const fa = 0.018 + rand() * 0.012;
    const fb = 0.05 + rand() * 0.03;
    const fc = 0.12 + rand() * 0.06;
    const pa = rand() * 6.28;
    const pb = rand() * 6.28;
    const pc = rand() * 6.28;
    const ridge = Array.from({ length: W }, (_, x) =>
      top * (0.45 + 0.3 * Math.sin(x * fa + pa) + 0.15 * Math.sin(x * fb + pb) + 0.1 * Math.abs(Math.sin(x * fc + pc))),
    );
    this.mesas = [];
    for (let i = W > 300 ? 2 : 1; i > 0; i--) {
      const cx = rand() * W;
      const half = 6 + rand() * 12;
      const flat = Math.round(top * (0.8 + rand() * 0.2));
      this.mesas.push({ x0: Math.ceil(cx - half), x1: Math.floor(cx + half), top: flat });
      for (let x = 0; x < W; x++) {
        const d = Math.abs(x - cx) - half;
        // A sheer cliff for two pixels, then a talus slope down into the range.
        const h = d <= 0 ? flat : d <= 2 ? flat * (1 - d * 0.25) : flat * 0.5 - (d - 2) * 0.6;
        ridge[x] = Math.max(ridge[x] ?? 0, h);
      }
    }
    return ridge.map((h) => Math.max(0, Math.round(h)));
  }

  /**
   * Saguaros along the horizon, a few per screen at seeded spots and sizes, kept
   * clear of the saucer and the alien's walk between it and home, the pad's
   * column (when the horizon runs behind it), the mast and each other, and short
   * enough to stay under the header.
   */
  private plantCacti(saucerX: number, alienX: number): Planted[] {
    const { W, groundY } = this;
    const rand = mulberry32(this.seed * 69069 + 3);
    const room = groundY - this.topLimit - 3;
    const blocked: Array<[number, number]> = [
      [Math.min(saucerX, alienX), Math.max(saucerX + SAUCER_W, alienX + ALIEN_W)],
    ];
    if (this.layout === 'side') blocked.push([this.pad.x, this.pad.x + this.pad.w]);
    if (this.prop === 'mast') blocked.push([this.propX, this.propX + (MAST[0]?.length ?? 0)]);
    const cacti: Planted[] = [];
    const want = Math.max(2, Math.round(W / 70));
    for (let tries = 0; cacti.length < want && tries < want * 12; tries++) {
      const h = Math.min(room, 6 + Math.floor(rand() * 10));
      if (h < 6) break;
      const arm = (chance: number) => (h >= 7 && rand() < chance ? Math.round(h * (0.3 + rand() * 0.2)) : null);
      const sprite = saguaro(h, arm(0.7), arm(0.6));
      const w = sprite[0]?.length ?? 0;
      const x = 2 + Math.floor(rand() * Math.max(1, W - w - 4));
      if (blocked.some(([a, b]) => x + w + CACTUS_CLEARANCE > a && x < b + CACTUS_CLEARANCE)) continue;
      blocked.push([x, x + w]);
      cacti.push({ sprite, x, base: groundY });
    }
    return cacti;
  }

  /**
   * The range, hills, desert floor, cacti and the day's prop never move, so they
   * are drawn once into a light's sky buffer, in that light. Returns the colour
   * of the grains the wind blows along the ripples.
   */
  private bakeGround(sky: Uint32Array, light: Light): RGBA {
    const { W, H, groundY } = this;
    const hill = light.hill;
    const hillRim = light.deep;
    const put = (x: number, y: number, c: RGBA) => {
      if (x >= 0 && y >= 0 && x < W && y < H) sky[y * W + x] = c;
    };
    // The desert in this light, its shadow sides sinking further into the shadow. Each
    // mix is tuned by moonlight and scaled by the light's own, so the night is unchanged.
    const amount = (a: number) => Math.min(1, (a * light.lit) / MOONLIT);
    const dusk = (n: string, a = MOONLIT) => mix(light.shadow, this.col(n), amount(a));
    const desert: Palette = {
      C: dusk('cactus-hi'),
      c: dusk('cactus'),
      K: dusk('cactus', MOONLIT * 0.6),
      f: dusk('bloom', 0.7),
      h: dusk('dirt-hi', 0.55),
      r: mix(light.deep, this.col('dirt'), amount(0.35)),
      s: mix(light.deep, this.col('dirt'), amount(0.2)),
      B: dusk('scrub', 0.6),
      b: dusk('scrub', 0.4),
    };
    // The dusty air the range stands in front of, thickening toward the horizon.
    const hazeRows = Math.max(2, Math.max(...this.ridge) + 2);
    const haze = light.haze;
    for (let y = groundY - hazeRows; y < groundY; y++) {
      const thick = 0.4 * clamp01(1 - (groundY - y) / hazeRows);
      for (let x = 0; x < W; x++) put(x, y, mix(sky[y * W + x] ?? 0, haze, thick));
    }
    // The far range, paler with distance. Its rim catches the moonlight on the slopes
    // facing the upper left, and each mesa face carries two faint, broken bands of
    // strata (solid ones read as a building's windows).
    const ridge = light.ridge;
    const rim = light.ridgeHi;
    const strata = mix(ridge, rim, 0.3);
    for (let x = 0; x < W; x++) {
      const h = this.ridge[x] ?? 0;
      const rise = h - (this.ridge[x - 1] ?? h);
      for (let y = groundY - h; y < groundY; y++) put(x, y, ridge);
      if (h > 0 && rise >= 0) for (let k = 0; k < Math.max(1, rise); k++) put(x, groundY - h + k, rim);
    }
    for (const m of this.mesas) {
      for (let x = Math.max(0, m.x0); x <= Math.min(W - 1, m.x1); x++) {
        if ((this.ridge[x] ?? 0) !== m.top) continue;
        for (const d of [3, 6]) if (d < m.top - 1 && (x * 7 + d * 3) % 5 > 1) put(x, groundY - m.top + d, strata);
      }
    }
    // The desert floor: soil laid over the shadow, thin at the horizon and fuller toward
    // the viewer, dithered like the sky so it deepens without a seam. Only a strip under
    // the horizon carries detail; on a tall phone screen the ground below it eases off
    // into the dark, so the landing site stays the focus.
    const night = rgb(light.shadow);
    const soil = rgb(this.col('dirt'));
    // A wide screen's floor runs all the way down into the dark, reaching it at the bottom edge.
    const short = this.layout === 'top';
    const dark = rgb(mix(light.deep, this.col('dirt'), 0.03));
    const fade = short ? FIELD.fadeShort : Math.max(1, H - groundY - FIELD.rows);
    const fall = (y: number) => clamp01((y - groundY - FIELD.rows) / fade);
    const lip = mix(light.shadow, this.col('dirt-hi'), amount(0.4));
    const [far, near] = light.soil;
    for (let x = 0; x < W; x++) {
      const h = this.hills[x] ?? 0;
      for (let y = groundY - h; y < groundY; y++) put(x, y, hill);
      if (h > 0) put(x, groundY - h, hillRim);
      put(x, groundY, lip);
    }
    for (let y = groundY + 1; y < H; y++) {
      const a = far + (near - far) * clamp01((y - groundY) / FIELD.rows);
      const lit = night.map((n, i) => n + ((soil[i] ?? n) - n) * a);
      const sink = smooth(fall(y));
      const [r, g, b] = lit.map((c, i) => c + ((dark[i] ?? c) - c) * sink);
      for (let x = 0; x < W; x++) put(x, y, dithered(r ?? 0, g ?? 0, b ?? 0, x, y));
    }
    // Wind ripples run across the sand and open out toward the viewer: a broken,
    // gently wavering shadow line each. Below the strip they fade out with the floor.
    // Seeded, so the same every visit today.
    const rand = mulberry32(this.seed * 40503 + 7);
    const shade = light.deep;
    let y = groundY + 2;
    let gap = 2;
    // On a phone they start solider and run closer together toward the pad.
    for (let row = 0; y < H && fall(y) < 1; row++) {
      const depth = (short ? 0.5 : 0.35) * (1 - fall(y));
      const sway = Math.min(1, gap / 5);
      const skip = short ? 0.25 * (1 - fall(y) * 0.8) : 0.25;
      for (let x = 0; x < W; x++) {
        if (rand() < skip) continue;
        const ry = y + Math.round(Math.sin(x * (0.9 / gap) + row * 2.1) * sway);
        if (ry > groundY && ry < H) put(x, ry, mix(sky[ry * W + x] ?? 0, shade, depth));
      }
      y += Math.round(gap);
      gap += 0.9;
    }
    // Scattered over the strip: stones, dry brush and barrel cacti, small near the
    // horizon and larger toward the viewer, the nearer drawn over the farther.
    const rows = Math.min(short ? Math.max(FIELD.rows, this.pad.y - groundY) : FIELD.rows, H - groundY - 1);
    const scatter: Planted[] = [];
    const sow = (kinds: readonly Sprite[], per: number) => {
      for (let i = Math.round(W / (short ? per / 2.5 : per)); i > 0; i--) {
        // On a phone the band is deep: more of it gathers toward the pad.
        const depth = 2 + Math.floor((short ? Math.sqrt(rand()) : rand()) * Math.max(1, rows - 1));
        const sprite = kinds[Math.min(kinds.length - 1, Math.floor((depth / (rows + 1)) * kinds.length))];
        const x = Math.floor(rand() * W);
        if (sprite) scatter.push({ sprite, x, base: groundY + depth });
      }
    };
    sow(STONES, 45);
    sow(BRUSH, 55);
    sow(BARRELS, 110);
    scatter.sort((a, b) => a.base - b.base);
    for (const { sprite, x, base } of scatter) this.blit(sky, sprite, x, base - sprite.length + 1, desert, false);
    // Saguaros stand on the horizon and, like the range and the hills, hide the sky behind them.
    this.skyline = this.hills.map((h, x) => Math.max(h, this.ridge[x] ?? 0));
    for (const { sprite, x, base } of this.cacti) {
      const y0 = base - sprite.length + 1;
      this.blit(sky, sprite, x, y0, desert, false);
      for (let i = 0; i < (sprite[0]?.length ?? 0); i++) {
        const top = sprite.findIndex((r) => r[i] !== '.');
        if (top >= 0) this.skyline[x + i] = Math.max(this.skyline[x + i] ?? 0, groundY - (y0 + top));
      }
    }
    if (this.prop === 'fence') {
      const x0 = this.layout === 'side' ? this.pad.x + this.pad.w + 4 : 2;
      const x1 = this.layout === 'side' ? W - 2 : Math.min(W - 2, x0 + 30);
      for (let x = x0; x <= x1; x++) {
        if ((x - x0) % 6 === 0) for (let y = groundY - 5; y < groundY; y++) put(x, y, hill);
        put(x, groundY - 4, hill);
        put(x, groundY - 2, hill);
      }
    } else if (this.prop === 'mast') {
      MAST.forEach((row, y) => {
        for (let i = 0; i < row.length; i++) if (row[i] !== '.') put(this.propX + i, groundY - MAST.length + y, hill);
      });
    }
    return desert.h ?? 0;
  }

  /**
   * The near plane of a wide screen, in silhouette: two or three large stones and
   * one tall saguaro, all clear of the cast and the pad, standing in the floor's dark.
   */
  private bakeForeground(sky: Uint32Array, light: Light): void {
    const { W, H, groundY } = this;
    if (H - groundY < FLOOR.min + 4) return;
    const rand = mulberry32(this.seed * 1597 + 11);
    const hill = light.hill;
    const rim = mix(hill, light.ridgeHi, 0.5);
    const saucerX = this.saucer.x;
    const alienX = this.alien.homeX;
    const clear = [
      [Math.min(saucerX, alienX), Math.max(saucerX + SAUCER_W, alienX + ALIEN_W)],
      [this.pad.x, this.pad.x + this.pad.w],
    ] as Array<[number, number]>;
    const spot = (w: number): number | null => {
      for (let tries = 0; tries < 24; tries++) {
        const x = 2 + Math.floor(rand() * Math.max(1, W - w - 4));
        if (clear.every(([a, b]) => x + w + CACTUS_CLEARANCE <= a || x >= b + CACTUS_CLEARANCE)) {
          clear.push([x, x + w]);
          return x;
        }
      }
      return null;
    };
    // The saguaro stands in front of the horizon, and hides the sky behind it like any other.
    const tall = 20 + Math.floor(rand() * 11);
    const cactus = saguaro(tall, Math.round(tall * (0.3 + rand() * 0.2)), rand() < 0.7 ? Math.round(tall * (0.25 + rand() * 0.2)) : null);
    const width = cactus[0]?.length ?? 0;
    const at = spot(width);
    if (at !== null) {
      const y0 = H - tall;
      this.blit(sky, cactus, at, y0, { C: rim, c: hill, K: hill }, false);
      for (let i = 0; i < width; i++) {
        const top = cactus.findIndex((r) => r[i] !== '.');
        if (top >= 0) this.skyline[at + i] = Math.max(this.skyline[at + i] ?? 0, groundY - (y0 + top));
      }
    }
    for (let i = 2 + Math.floor(rand() * 2); i > 0; i--) {
      const stone = NEAR_STONES[i % NEAR_STONES.length] as Sprite;
      const x = spot(stone[0]?.length ?? 0);
      if (x !== null) this.blit(sky, stone, x, H - stone.length, { h: rim, r: hill }, false);
    }
  }

  /** The mast's warning light blinks on its own slow beat. */
  private drawMastLight(now: number): void {
    if (this.prop !== 'mast') return;
    const on = this.reduced || Math.floor(now / AMBIENT.mastBlink) % 2 === 0;
    if (on) this.set(this.b32, this.propX + 2, this.groundY - MAST.length - 1, this.col('warn'));
  }

  private blit(buf: Uint32Array, sprite: Sprite, x0: number, y0: number, palette: Palette, flip: boolean, maxY = Infinity): void {
    const w = sprite[0]?.length ?? 0;
    sprite.forEach((row, y) => {
      if (y0 + y > maxY) return;
      for (let i = 0; i < row.length; i++) {
        const key = row[i] as string;
        if (key === '.') continue;
        const c = palette[key];
        if (c === undefined) continue;
        this.set(buf, x0 + (flip ? w - 1 - i : i), y0 + y, c);
      }
    });
  }

  private blitSized(buf: Uint32Array, sprite: Sprite, x0: number, y0: number, w: number, h: number, palette: Palette): void {
    const sourceW = sprite[0]?.length ?? 1;
    for (let y = 0; y < h; y++) {
      const row = sprite[Math.min(sprite.length - 1, Math.floor((y / h) * sprite.length))] ?? '';
      for (let x = 0; x < w; x++) {
        const key = row[Math.min(sourceW - 1, Math.floor((x / w) * sourceW))] ?? '.';
        const c = palette[key];
        if (key !== '.' && c !== undefined) this.set(buf, x0 + x, y0 + y, c);
      }
    }
  }

  private drawSaucer(now: number): void {
    const s = this.saucer;
    if (!s.visible) return;
    const { x, y, w, h } = this.saucerPose();
    const sx = (value: number) => x + Math.min(w - 1, Math.round((value / SAUCER_W) * w));
    const sy = (value: number) => y + Math.min(h - 1, Math.round((value / SAUCER_H) * h));
    // A glint is the final readable frame of the ship, then it becomes part of the sky.
    if (this.flight > 0.91 || w <= DISTANCE.dot) {
      const cx = x + Math.floor(w / 2);
      this.set(this.b32, cx, y, this.col(this.flight < 0.97 ? 'ink-bright' : 'scan-soft'));
      if (this.flight < 0.95) {
        this.set(this.b32, cx - 1, y, this.col('scan-soft'));
        this.set(this.b32, cx + 1, y, this.col('scan-soft'));
        this.set(this.b32, cx, y - 1, this.col('scan-soft'));
        this.set(this.b32, cx, y + 1, this.col('scan-soft'));
      }
      return;
    }
    const full = w === SAUCER_W;
    const mini = w <= DISTANCE.mini;
    const ship = this.look.ship;
    // The stretch carries its own reach: the hull a row higher on longer legs, drawn one to one like the others.
    if (mini) this.blitSized(this.b32, SAUCER_MINI, x, y, w, Math.max(1, Math.round((w * MINI_H) / MINI_W)), ship);
    else this.blitSized(this.b32, this.hullSprite(), x, y, w, h, ship);

    // The hull's rows ride a row higher on the stretch: its lamps and hatch go with them.
    const rise = s.stretch ? STRETCH_RISE : 0;
    const hy = (value: number) => sy(value - rise);

    // The roof dish, on its mast. It rides the dome's top down when the hull squashes; the stretch keeps the dome's top where it was.
    const dish = DISH_FRAMES[this.dishTurns() ? Math.floor(now / AMBIENT.dishStep) % DISH_FRAMES.length : 0];
    if (dish && !mini) {
      const lift = s.squash ? 1 : 0;
      const dw = Math.max(1, Math.round(((dish[0]?.length ?? 0) * w) / SAUCER_W));
      const dh = Math.max(1, Math.round((dish.length * h) / SAUCER_H));
      this.blitSized(this.b32, dish, sx(DISH.x), sy(DISH.y) + lift, dw, dh, ship);
    }

    // The hatch: warm light widening from the middle of the belly, and the ramp let down from it to the ground.
    const hw = Math.round(s.hatch * HATCH_W);
    if (hw > 0) {
      // Its light blinks out once as the alien goes in.
      const palette = this.hatchDark ? { ...ship, r: ship.k ?? 0 } : ship;
      const warm = palette.r ?? 0;
      const hx = sx(HATCH_MID) - Math.floor(hw / 2);
      for (let yy = hy(HATCH_Y0); yy <= hy(HATCH_Y1); yy++) for (let i = 0; i < hw; i++) this.set(this.b32, hx + i, yy, warm);
      // It drops a row a frame once the light is open, and folds back up before it closes.
      const rows = full ? s.ramp : 0;
      if (rows > 0) this.blit(this.b32, RAMP.slice(0, rows), x, hy(HATCH_Y1) + 1, palette, false);
    }

    // The rim lamps: the round's scoreboard, or a show over all seven.
    const n = RIM_LIGHTS.length;
    const step = this.rimPeriod() ?? AMBIENT.rimStep;
    const lead = this.reduced ? 0 : Math.floor(now / step) % n;
    const lamp = full ? LAMP_W : 1;
    const off = this.look.lampOff;
    // Between prompts after sunset the outer two are hazard lamps, amber and then dark.
    const hazard = this.hazard(now);
    const amber = Math.floor(now / AMBIENT.hazardBlink) % 2 === 0;
    RIM_LIGHTS.forEach((lx, i) => {
      let c = off;
      if (this.rim === 'progress') {
        const state = this.progress[i] ?? 'off';
        if (hazard && (i === 0 || i === n - 1)) c = amber ? this.col('hazard') : off;
        else if (state === 'live') c = this.reduced || Math.floor(now / step) % 2 === 0 ? this.col('phos') : off;
        else if (state !== 'off') c = this.col(PROGRESS_TONE[state]);
      } else if (this.rim === 'chase' || this.rim === 'fast') {
        if (i === lead) c = this.col('phos');
        else if ((i + 1) % n === lead) c = this.col('phos-soft');
      } else if (this.rim === 'party') {
        c = this.col(PARTY[(i + Math.floor(now / step)) % PARTY.length] ?? 'phos');
      } else if (this.rim === 'flicker') {
        c = (Math.floor(now / 90) + i * 3) % 5 === 0 ? this.col('phos') : off;
      } else if (this.rim === 'dim') {
        c = this.col('pad-lo');
      }
      for (let k = 0; k < lamp; k++) this.set(this.b32, sx(lx) + k, hy(RIM_Y), c);
    });

    // Belly lamps: the strike lamps' twins.
    BELLY_LAMPS.forEach((lx, i) => {
      const flicker = this.bellyFlicker[i];
      let lit = this.belly[i] ?? false;
      if (flicker !== null && flicker !== undefined) lit = Math.floor(flicker * 8) % 2 === 0;
      const hot = this.engine > 0 || this.bellyPulse;
      for (let k = 0; k < lamp; k++) this.set(this.b32, sx(lx) + k, hy(BELLY_Y), lit ? this.col(hot ? 'engineCore' : 'phos') : off);
    });
  }

  /**
   * How far the alien has sunk into the hatch, and the last row of it that
   * shows. It keeps the same layer throughout: its lower edge reveals the body
   * a row at a time instead of the hull hiding the whole torso until boarding
   * reaches exactly zero.
   */
  private hatchClip(): { dip: number; maxY: number } {
    const tucked = smooth(this.boarding);
    return {
      dip: Math.round(tucked * ALIEN_SINK),
      // The row it stands on: in the hatch, at the top of the ramp, as it goes in or comes out.
      maxY: this.boarding > 0 ? this.alien.y + ALIEN_H - 1 - this.alien.ramp : Infinity,
    };
  }

  /**
   * The first row under the hull drawn at `pose`: under its feet while its legs
   * are down, under the belly once they fold. The small far-off hull keeps its
   * old base, the pose's height.
   */
  private hullBottom(pose: WRect): number {
    const s = this.saucer;
    if (pose.w <= DISTANCE.mini || s.squash || s.stretch) return pose.y + pose.h;
    // blitSized shows sprite row r on the pose's rows y with floor(y * SAUCER_H / h) = r.
    return pose.y + Math.ceil(((LEG_TOP + s.legs) * pose.h) / SAUCER_H);
  }

  /** The hull as it stands now: pressed down at touchdown, reaching on the stretch, otherwise with its legs as far down as they are. */
  private hullSprite(): Sprite {
    const s = this.saucer;
    if (s.squash) return SAUCER_SQUASH;
    if (s.stretch) return SAUCER_STRETCH;
    return HULL_LEGS[s.legs] ?? SAUCER;
  }

  private drawAlien(now: number): void {
    const a = this.alien;
    if (!a.visible) return;
    let frame: AlienFrame;
    let flip = a.flip;
    const r = this.reaction;
    if (r?.cycle) {
      frame = r.cycle[Math.floor(now / REACTION_BEAT) % r.cycle.length] ?? r.frame;
      flip = r.flip;
    } else if (r?.then && now >= r.then.at) {
      frame = r.then.frame;
      flip = r.flip;
    } else if (r) {
      const second = Boolean(r.alternate) && Math.floor(now / REACTION_BEAT) % 2 === 1;
      frame = second && r.alternate ? r.alternate : r.frame;
      flip = second && r.mirror ? !r.flip : r.flip;
    } else if (a.walking) {
      frame = WALK[Math.floor(now / 120) % WALK.length] ?? 'walkA';
    } else if (a.frame === 'auto') {
      frame = this.restFrame(now);
    } else frame = a.frame;
    const hop = a.walking && Math.floor(now / 120) % 2 ? -1 : 0; // the passing frames ride high
    const { dip, maxY } = this.hatchClip();
    const y = a.y + hop + dip - a.lift - a.ramp;
    this.rimOverShip(ALIEN[frame], a.x, y, flip, maxY);
    this.blit(this.b32, ALIEN[frame], a.x, y, this.look.sprite, flip, maxY);
  }

  /**
   * The alien's suit is close to the hull's steel. Standing in front of the
   * ship it would melt into it, so wherever the sprite borders the hull it
   * gets a one-pixel dark rim and stays a solid figure. Against the sky
   * nothing changes.
   */
  private rimOverShip(sprite: Sprite, x0: number, y0: number, flip: boolean, maxY: number): void {
    const s = this.saucer;
    if (!s.visible || this.flight > 0) return;
    const hull = this.hullSprite();
    const pose = this.saucerPose();
    const onHull = (x: number, y: number) => (hull[y - pose.y]?.[x - pose.x] ?? '.') !== '.';
    const w = sprite[0]?.length ?? 0;
    const solid = (x: number, y: number) => {
      const i = flip ? w - 1 - (x - x0) : x - x0;
      return y <= maxY && i >= 0 && i < w && (sprite[y - y0]?.[i] ?? '.') !== '.';
    };
    for (let y = y0 - 1; y <= y0 + sprite.length; y++) {
      for (let x = x0 - 1; x <= x0 + w; x++) {
        if (solid(x, y) || !onHull(x, y)) continue;
        if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) this.set(this.b32, x, y, this.look.sprite.k ?? 0);
      }
    }
  }

  /** A clean comic balloon: high-contrast letters, clipped corners and a tail toward the speaker. */
  private drawFarewell(): void {
    if (this.farewell <= 0 || !this.alien.visible) return;
    const view = this.cameraView();
    const w = (THANKS[0]?.length ?? 0) + 10;
    const h = THANKS.length + 8;
    const headX = this.alien.x + Math.floor(ALIEN_W / 2);
    // Clamp to the camera's crop, rather than the full canvas, on narrow screens.
    const x = Math.round(Math.max(view.x + 3, Math.min(view.x + view.w - w - 3, headX - w / 2)));
    const y = Math.round(Math.max(view.y + 3, this.alien.y - h - 7 + Math.round((1 - this.farewell) * 2)));
    const edge = this.col('void-0');
    const paper = this.col('ink-bright');
    const shadow = this.col('ink-dim');
    const lit = this.col('scan-soft');
    // It pops: a small blank bubble for a frame, then the whole balloon.
    if (this.farewell < 0.5) {
      for (let row = 2; row < h - 2; row++) {
        for (let col = 4; col < w - 4; col++) this.set(this.b32, x + col, y + row, paper);
      }
      return;
    }
    for (let row = 0; row < h; row++) {
      const inset = row === 0 || row === h - 1 ? 3 : row === 1 || row === h - 2 ? 1 : 0;
      for (let col = inset; col < w - inset; col++) {
        this.set(this.b32, x + col + 2, y + row + 2, edge);
        const outline = row === 0 || row === h - 1 || col === inset || col === w - inset - 1;
        // Lit along the top left like everything else, with a bevel on the far sides.
        const near = row === 1 || col === inset + 1;
        const far = row === h - 2 || col === w - inset - 2;
        this.set(this.b32, x + col, y + row, outline ? edge : far ? shadow : near ? lit : paper);
      }
    }
    const tailX = Math.max(x + 5, Math.min(x + w - 8, headX - 3));
    for (let row = 0; row < 4; row++) {
      const width = 7 - row * 2;
      for (let col = 0; col < width; col++) {
        this.set(this.b32, tailX + row + col, y + h - 1 + row, col === 0 || col === width - 1 || row === 3 ? edge : paper);
      }
    }
    this.blit(this.b32, THANKS, x + 5, y + 4, { '#': edge }, false);
  }

  private drawParticles(now: number): void {
    for (const p of this.particles) {
      const t = now - p.t0;
      if (t < 0) continue;
      const x = Math.round(p.x + p.vx * t);
      const y = Math.round(p.y + p.vy * t + 0.5 * p.gravity * t * t);
      // Fade by thinning out: late in life, only every other particle shows.
      const age = t / p.life;
      if (!p.steady && age > 0.6 && (Math.floor(p.x * 7) + Math.floor(t / 66)) % 2 === 0) continue;
      this.set(p.front ? this.f32 : this.b32, x, y, p.color);
    }
  }

  private drawBeam(now: number): void {
    const b = this.beam;
    if (!b || !this.actorsFit) return;
    if (b.kind === 'wide') {
      this.drawWideBeam(b, now);
      return;
    }
    const p = clamp01((now - b.t0) / b.dur);
    const ex = this.saucer.x + this.saucer.wobble + EMITTER.x;
    const hull = this.saucer.y - this.saucer.hover;
    const t = b.target;
    // A row above the ship (the landing site beside the pad) is reached from the dome, not the belly.
    const up = t.y + t.h / 2 < hull;
    const dir = up ? -1 : 1;
    const ey = up ? hull - 1 : hull + EMITTER.y + 1;
    const reach = clamp01(p / 0.3);
    const sweep = b.kind === 'sweep' ? clamp01((p - 0.3) / 0.6) : 0.5;
    const cx = t.x + t.w * sweep;
    const half = Math.max(3, Math.round(t.w * (b.kind === 'flag' ? 0.5 : 0.1)));
    const end = up ? t.y : t.y + t.h;
    const by = Math.round(ey + (end - ey) * reach);
    const edge = b.kind === 'flag' ? this.col('warnEdge') : this.col('beamEdge');
    for (let y = ey; up ? y >= by : y <= by; y += dir) {
      const k = (y - ey) / (up ? Math.min(-1, end - ey) : Math.max(1, end - ey));
      const left = Math.round(ex - 1 + (cx - half - (ex - 1)) * k);
      const right = Math.round(ex + 1 + (cx + half - (ex + 1)) * k);
      for (let x = left; x <= right; x++) {
        const atEdge = x - left < 2 || right - x < 2;
        if (atEdge && (x + y) % 2 === 1) continue; // dithered edge
        this.set(this.f32, x, y, atEdge ? edge : b.color);
      }
    }
    // A flag: a dashed band across the row, and an arrow in the rank cell.
    if (b.kind === 'flag' && reach >= 1) {
      const midY = t.y + Math.floor(t.h / 2);
      for (let x = t.x + 2; x < t.x + t.w - 2; x++) if ((x - t.x) % 6 < 4) this.set(this.f32, x, midY, this.col('warn'));
      if (b.arrow && b.cell && p < 0.9) {
        const c = b.cell;
        this.blit(this.f32, b.arrow === 'up' ? ARROW_UP : ARROW_DOWN, c.x + Math.floor((c.w - 5) / 2), c.y + Math.floor((c.h - 5) / 2), { '#': this.col('warn') }, false);
      }
    }
  }

  /**
   * The whole-form beam: it opens over four frames, washes the full target,
   * and closes over its last four. When the target sits above the ship (the
   * landing site beside the pad) it rises from the dome instead of the belly.
   */
  private drawWideBeam(b: Beam, now: number): void {
    const el = now - b.t0;
    const t = b.target;
    const open = Math.min(easeOut(clamp01(el / (FRAME * 4))), clamp01((b.dur - el) / (FRAME * 4)));
    const reach = clamp01(el / (FRAME * 3));
    const ex = this.saucer.x + this.saucer.wobble + EMITTER.x;
    const hull = this.saucer.y - this.saucer.hover;
    const up = t.y + t.h / 2 < hull;
    const dir = up ? -1 : 1;
    const ey = up ? hull - 1 : hull + EMITTER.y + 1;
    // The cone widens until the target's near edge, then washes all of it.
    const near = up ? Math.min(t.y + t.h - 1, ey) : Math.max(t.y, ey);
    const far = up ? t.y : t.y + t.h - 1;
    const span = near - ey;
    const cx = t.x + t.w / 2;
    const half = Math.max(2, (t.w / 2 + 2) * open);
    const last = Math.round(ey + (far - ey) * reach);
    const edge = this.col('okEdge');
    for (let y = ey; up ? y >= last : y <= last; y += dir) {
      const k = span === 0 ? 1 : Math.min(1, (y - ey) / span);
      const left = Math.round(ex - 1 + (cx - half - (ex - 1)) * k);
      const right = Math.round(ex + 1 + (cx + half - (ex + 1)) * k);
      for (let x = left; x <= right; x++) {
        const atEdge = x - left < 2 || right - x < 2;
        if (atEdge && (x + y) % 2 === 1) continue; // dithered edge
        this.set(this.f32, x, y, atEdge ? edge : b.color);
      }
    }
  }
}
