/**
 * Flourishes: the fanfare or the groan a judged probe earns on top of its
 * verdict. Every lock and every strike plays one, and so does every
 * estimate, cheering a strong one and groaning at a weak one. There are two
 * sets of them, cheers and groans; PICKS chooses which one each kind of
 * prompt plays, and the rest wait in the sets to be chosen again.
 *
 * A flourish carries no news of its own: the stamp, the dead lamp and the
 * score card still say what happened, so reduced motion simply skips it.
 * Everything is drawn on the pixel grid a frame at a time, in the effects
 * layer or in the world, and is gone when its scope ends.
 */
import { mulberry32, shuffle, type Random } from '../game/random';
import { animate, frameCount, held, token, unitOf } from './animate';
import { prefersReducedMotion } from './reducedMotion';
import { onEnd, type Scope } from './registry';
import type { Stage } from './sequences';
import { CHEER, ESTIMATE_CHEER_FROM, FRAME, GROAN, SALUTE } from './tokens';

export type Mood = 'win' | 'miss';
export type CheerName = keyof typeof CHEER;
export type GroanName = keyof typeof GROAN;
export type FlourishName = CheerName | GroanName;

export interface Flourish {
  readonly name: FlourishName;
  readonly mood: Mood;
  /** What the review sheet calls it. */
  readonly label: string;
  /** From its start until its last pixel is gone. */
  readonly length: number;
}

const CHEER_LABELS: Readonly<Record<CheerName, string>> = {
  confetti: 'Confetti',
  fireworks: 'Fireworks',
  starfall: 'Shooting stars',
  jig: 'Victory jig',
  hop: 'Saucer hop',
  hearts: 'Hearts',
  shockwave: 'Shockwave',
  exclaim: 'Exclamation',
  twinkle: 'Twinkle',
  glint: 'Glint',
  tractor: 'Tractor beam',
  goldStar: 'Gold star',
  marquee: 'Marquee',
};

const GROAN_LABELS: Readonly<Record<GroanName, string>> = {
  static: 'Static',
  raincloud: 'Rain cloud',
  cross: 'Big X',
  crack: 'Cracked glass',
  fizzle: 'Fizzle',
  sputter: 'Engine sputter',
  headshake: 'Head shake',
  buzzer: 'Buzzer',
  melt: 'Meltdown',
  puzzled: 'Puzzled',
  deflate: 'Deflate',
  tumbleweed: 'Tumbleweed',
};

/** Every winning flourish, in review order. */
export const CHEERS: readonly Flourish[] = (Object.keys(CHEER) as CheerName[]).map((name) => ({
  name,
  mood: 'win',
  label: CHEER_LABELS[name],
  length: CHEER[name].done,
}));

/** Every groan, in review order. */
export const GROANS: readonly Flourish[] = (Object.keys(GROAN) as GroanName[]).map((name) => ({
  name,
  mood: 'miss',
  label: GROAN_LABELS[name],
  length: GROAN[name].done,
}));

export type PromptKind = 'rank' | 'estimate';

/**
 * What each kind of prompt plays, every time: a rank prompt's cheer on each
 * verified answer and groan on each strike, and an estimate's cheer when it
 * is worth ESTIMATE_CHEER_FROM and groan when it is not. Name any other cheer
 * or groan here to swap it in, or null to let the verdict play alone: a rank
 * answer's own beam sweep and nod. Gold is rank 1's: a cheer drawn in --rare
 * can't be named for every answer, only for that one. Mind the time too: a
 * lock's cheer that outlasts LOCK.done holds up the score card.
 */
export const PICKS: Readonly<Record<PromptKind, { readonly win: CheerName | null; readonly miss: GroanName | null }>> = {
  rank: { win: 'glint', miss: 'buzzer' },
  estimate: { win: 'shockwave', miss: 'static' },
};

/** The flourish a prompt of `kind` plays for `mood`: its choice in PICKS, or none. */
export function pickedFlourish(kind: PromptKind, mood: Mood): Flourish | null {
  const name = PICKS[kind][mood];
  if (!name) return null;
  return [...CHEERS, ...GROANS].find((f) => f.name === name) ?? (mood === 'win' ? CHEERS : GROANS)[0]!;
}

/** What an estimate worth `points` earns: a cheer from ESTIMATE_CHEER_FROM up, a groan below it. */
export function estimateMood(points: number): Mood {
  return points >= ESTIMATE_CHEER_FROM ? 'win' : 'miss';
}

/**
 * The `n`th flourish of a mood, for a round that rotates through a whole set
 * rather than playing PICKS. Each pass through the set is its own seeded
 * shuffle, and a pass never opens with the flourish the last one ended on.
 * The game plays PICKS for now; this stays for going back to a rotation.
 */
export function pickFlourish(mood: Mood, n: number, seed: number): Flourish {
  const set = mood === 'win' ? CHEERS : GROANS;
  const deck = (pass: number) => shuffle(set, mulberry32(seed * 31 + pass * 977 + (mood === 'win' ? 1 : 2)));
  const pass = Math.floor(n / set.length);
  let cards = deck(pass);
  if (pass > 0 && cards[0] === deck(pass - 1).at(-1)) cards = [...cards.slice(1), ...cards.slice(0, 1)];
  return cards[n % set.length] ?? set[0]!;
}

/**
 * Plays `flourish` over `target` (the locked row, the refused field or the
 * estimate's readout), `at` ms into `scope`. Returns when it is over, on the
 * same clock: with reduced motion it plays nothing and is over at once.
 */
export function playFlourish(scope: Scope, stage: Stage, flourish: Flourish, target: HTMLElement | null, at: number): number {
  if (prefersReducedMotion()) return at;
  const rect = inkBox(target ?? stage.pad.querySelector<HTMLElement>('[data-glass]'));
  if (!rect) return at;
  const seed = Math.round(rect.left * 7 + rect.top * 13) + flourish.name.length * 101;
  PLAYERS[flourish.name]({ scope, stage, target: rect, el: target, at, u: unitOf(), rand: mulberry32(seed) });
  return at + flourish.length;
}

/**
 * Where an element's contents are drawn: a right-aligned readout's digits
 * rather than its whole line. Falls back to the element's own box.
 */
function inkBox(el: HTMLElement | null): DOMRect | null {
  if (!el) return null;
  const box = el.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(el);
  const ink = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null;
  return ink && ink.width > 0 && ink.height > 0 ? ink : box;
}

/* ---------------------------------------------------------------- drawing */

interface Fx {
  readonly scope: Scope;
  readonly stage: Stage;
  /** Where the judged thing is, in CSS px. */
  readonly target: DOMRect;
  /** The judged thing itself, when it is on the page. */
  readonly el: HTMLElement | null;
  /** The flourish's start, in ms into its scope. */
  readonly at: number;
  readonly u: number;
  readonly rand: Random;
}

/** Pixel art: rows of palette keys, '.' empty. */
type Art = readonly string[];
type Colors = Readonly<Record<string, string>>;

const snap = (v: number, u: number) => Math.round(v / u) * u;
const px = (v: number) => `${v}px`;
const glassOf = (fx: Fx) => fx.stage.pad.querySelector<HTMLElement>('[data-glass]');

/** A temporary box in the effects layer at (x, y) CSS px: hidden except while it animates, gone when the scope ends. */
function box(fx: Fx, x: number, y: number, w: number, h: number, style: Partial<CSSStyleDeclaration> = {}, parent?: HTMLElement): HTMLElement {
  const { u } = fx;
  const el = document.createElement('div');
  el.className = 'fx-box';
  Object.assign(el.style, { left: px(snap(x, u)), top: px(snap(y, u)), width: px(snap(w, u)), height: px(snap(h, u)), opacity: '0' }, style);
  (parent ?? fx.stage.fx).append(el);
  onEnd(fx.scope, () => el.remove());
  return el;
}

interface Clip {
  readonly layer: HTMLElement;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A box over the glass that clips what is drawn inside it to the glass. Children are placed from its corner. */
function overGlass(fx: Fx): Clip {
  return clipTo(fx, glassOf(fx)?.getBoundingClientRect() ?? fx.target);
}

/** Clipped to the glass when the target is on it, otherwise to the whole casing (a field in the dock). */
function overTarget(fx: Fx): Clip {
  const g = glassOf(fx)?.getBoundingClientRect();
  const t = fx.target;
  const onGlass = g && t.top + t.height / 2 >= g.top && t.top + t.height / 2 <= g.bottom;
  return onGlass ? clipTo(fx, g) : clipTo(fx, fx.stage.pad.getBoundingClientRect());
}

function clipTo(fx: Fx, r: DOMRect): Clip {
  const layer = box(fx, r.left, r.top, r.width, r.height, { overflow: 'hidden', opacity: '1' });
  return { layer, x: snap(r.left, fx.u), y: snap(r.top, fx.u), w: r.width, h: r.height };
}

/** A box-shadow per lit pixel, `scale` units square, for an element `scale` units square at the art's top-left. */
function shadows(art: Art, colors: Colors, size: number): string {
  const out: string[] = [];
  art.forEach((row, j) =>
    [...row].forEach((k, i) => {
      const c = colors[k];
      if (c) out.push(`${(i + 1) * size}px ${(j + 1) * size}px 0 ${c}`);
    }),
  );
  return out.join(', ') || 'none';
}

interface Sprite {
  /** The positioned box: move and fade this. */
  readonly el: HTMLElement;
  /** The pixels inside it: swap poses on this. */
  readonly dots: HTMLElement;
  /** Each pose's pixels, ready to use as a box-shadow keyframe. */
  readonly poses: string[];
}

/** Pixel art in the effects layer, each art pixel `scale` units square. Several arts make poses of one sprite. */
function sprite(fx: Fx, arts: Art | readonly Art[], colors: Colors, x: number, y: number, scale = 1, parent?: HTMLElement): Sprite {
  const list = (typeof arts[0] === 'string' ? [arts] : arts) as readonly Art[];
  const first = list[0] ?? [];
  const size = fx.u * scale;
  const el = box(fx, x, y, (first[0]?.length ?? 0) * size, first.length * size, {}, parent);
  const poses = list.map((art) => shadows(art, colors, size));
  const dots = document.createElement('i');
  Object.assign(dots.style, { position: 'absolute', left: px(-size), top: px(-size), width: px(size), height: px(size), boxShadow: poses[0] ?? 'none' });
  el.append(dots);
  return { el, dots, poses };
}

/** Rings art with a one-pixel outline in key 'o' wherever a lit pixel borders an empty one. */
function outline(art: Art): Art {
  const w = (art[0]?.length ?? 0) + 2;
  const lit = (x: number, y: number) => (art[y - 1]?.[x - 1] ?? '.') !== '.';
  return Array.from({ length: art.length + 2 }, (_, y) =>
    Array.from({ length: w }, (_, x) => {
      if (lit(x, y)) return art[y - 1]?.[x - 1] ?? '.';
      return lit(x - 1, y) || lit(x + 1, y) || lit(x, y - 1) || lit(x, y + 1) ? 'o' : '.';
    }).join(''),
  );
}

/** Stepped frames on `el`, each held `each` ms, from `delay` into the flourish. The last frame is where it rests. */
function frames(fx: Fx, el: Element | null, list: Keyframe[], delay: number, each = FRAME): void {
  animate(fx.scope, el, held(list), { duration: each * Math.max(1, list.length - 1), delay: fx.at + delay, fill: 'none' });
}

/** Steps a sprite through its poses in the order given (indices into its poses), a frame each. */
function pose(fx: Fx, s: Sprite, order: readonly number[], delay: number, each = FRAME): void {
  frames(fx, s.dots, order.map((i) => ({ boxShadow: s.poses[i] ?? 'none' })), delay, each);
}

/** Shown for `on` frames, then winks out twice: the way every leftover leaves. */
const blinkOut = (on: Keyframe, n: number): Keyframe[] => [
  ...Array.from({ length: n }, () => on),
  { ...on, opacity: 0 },
  on,
  { ...on, opacity: 0 },
  on,
  { ...on, opacity: 0 },
];

/** The glass jolts a unit, `times` over. */
function jolt(fx: Fx, delay: number, times = 1, u = fx.u): void {
  const list: Keyframe[] = [];
  for (let i = 0; i < times; i++) list.push({ transform: `translate(${u}px, ${u}px)` }, { transform: `translate(${-u}px, 0)` });
  list.push({ transform: 'none' });
  frames(fx, glassOf(fx), list, delay);
}

/** A word in the device's pixel face at `size` times its labels, outlined in the dark. */
function word(fx: Fx, text: string, color: string, cx: number, cy: number, size = 3): HTMLElement {
  const { u } = fx;
  const el = box(fx, cx, cy, 0, 0, {
    width: 'auto',
    height: 'auto',
    fontFamily: 'var(--font-ui)',
    fontSize: `calc(var(--fs-ui) * ${size})`,
    lineHeight: `calc(var(--lh-ui) * ${size})`,
    letterSpacing: `calc(var(--track-ui) * ${size})`,
    whiteSpace: 'nowrap',
    color,
    textShadow: [`${u}px 0`, `${-u}px 0`, `0 ${u}px`, `0 ${-u}px`, `${u}px ${u * 2}px`].map((o) => `${o} 0 ${token('--void-0')}`).join(', '),
  });
  el.textContent = text;
  const r = el.getBoundingClientRect();
  el.style.left = px(snap(cx - r.width / 2, u));
  el.style.top = px(snap(cy - r.height / 2, u));
  return el;
}

/** A slam onto the glass: big, an overshoot, rest. Then held for `hold` frames. */
const slamIn = (hold: number, extra: Keyframe = {}): Keyframe[] => [
  { ...extra, opacity: 1, transform: 'scale(1.6)' },
  { ...extra, opacity: 1, transform: 'scale(1.2)' },
  { ...extra, opacity: 1, transform: 'scale(0.92)' },
  ...Array.from({ length: hold }, () => ({ ...extra, opacity: 1, transform: 'none' })),
];

/* ------------------------------------------------------------------- art */

const HEART: Art = ['.HH.HH.', 'HwHHHHH', 'HHHHHHH', '.HHHHH.', '..HHH..', '...H...'];

const NOTE: Art = ['..##', '..#.#', '..#..', '..#..', '###..', '###..'].map((r) => r.padEnd(5, '.'));

const SPARKLE: readonly Art[] = [
  ['.....', '.....', '..w..', '.....', '.....'],
  ['.....', '..s..', '.sws.', '..s..', '.....'],
  ['..s..', '..s..', 'sswss', '..s..', '..s..'],
];

const STAR: Art = [
  '.....o.....',
  '....oHo....',
  '....oYo....',
  'ooooYYYoooo',
  'oHYYYYYYYYo',
  '.oYYYYYYYo.',
  '..oYYYYYo..',
  '..oYYYYYo..',
  '.oYYYoYYYo.',
  '.oYYo.oYYo.',
  'oYo.....oYo',
  'oo.......oo',
];

const CLOUD: Art = ['...HHH......', '..HHHHH.HH..', '.HHHHHHHHHH.', 'HHHHHHHHHHHH', 'CCCCCCCCCCCC', '.CCCCCCCCCC.'];

const CROSS: Art = outline([
  'XX.......XX',
  'XXX.....XXX',
  '.XXX...XXX.',
  '..XXX.XXX..',
  '...XXXXX...',
  '....XXX....',
  '...XXXXX...',
  '..XXX.XXX..',
  '.XXX...XXX.',
  'XXX.....XXX',
  'XX.......XX',
]);

const QUERY: Art = outline(['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..']);

const PUFFS: readonly Art[] = [
  ['.....', '.....', '..h..', '.....', '.....'],
  ['.....', '.hh..', '.hhh.', '..cc.', '.....'],
  ['.hhh.', 'hhhhh', 'hhhcc', '.ccc.', '.....'],
  ['.h.h.', 'h...h', '.....', 'c...c', '.c.c.'],
];

const WEED: Art = [
  '..b.bb...',
  '.bBb..bb.',
  'b..bBb..b',
  'bb.B.b.Bb',
  '.b.bbb.b.',
  'b.Bb.bB.b',
  'b..b.b..b',
  '.bb.Bbb..',
  '...bb.b..',
];

/* ------------------------------------------------------------- the cheers */

function confetti(fx: Fx): void {
  const { u, target: t, rand } = fx;
  const T = CHEER.confetti;
  const colors = ['--phos', '--scan', '--ok', '--rare', '--warn-hi', '--ink-bright'].map((c) => token(c));
  const n = frameCount(T.done - T.burst);
  for (let i = 0; i < 36; i++) {
    const left = i % 2 === 0;
    const late = Math.floor(rand() * 3);
    // Thrown up and inward, slowed by the air, then swaying down past the answer.
    let dx = (left ? 1 : -1) * u * (2 + rand() * 6);
    let dy = -u * (5 + rand() * 5);
    let x = 0;
    let y = 0;
    const sway = rand() * Math.PI * 2;
    const piece = box(fx, left ? t.left + u * 2 : t.right - u * 5, t.top + t.height / 2, u * 3, u * 3, { background: colors[i % colors.length] ?? '' });
    const list: Keyframe[] = [];
    const life = n - late;
    for (let f = 0; f < life; f++) {
      const drift = f > T.flutter / FRAME ? Math.sin(sway + f / 2) * u * 2 : 0;
      const spin = (f + i) % 4 < 2;
      list.push({ transform: `translate(${snap(x + drift, u)}px, ${snap(y, u)}px)`, height: px(spin ? u : u * 3), opacity: f > life * 0.75 && f % 2 ? 0 : 1 });
      x += dx;
      y += dy;
      dx *= 0.88;
      dy = Math.min(dy + u * 0.8, u * 1.5);
    }
    list.push({ opacity: 0 });
    frames(fx, piece, list, T.burst + late * FRAME);
  }
  fx.stage.scene?.react('celebrate', fx.at + T.burst);
}

function fireworks(fx: Fx): void {
  const { u, target: t } = fx;
  const T = CHEER.fireworks;
  fx.stage.scene?.fireworks(fx.at + T.launch, 3, T.flareStagger);
  fx.stage.scene?.react('celebrate', fx.at + T.cheer);
  fx.stage.scene?.flareStars(fx.at + T.cheer);
  // On the glass, the answer's outline flashes in each flare's colour as it bursts.
  const ring = box(fx, t.left - u, t.top - u, t.width + u * 2, t.height + u * 2, { border: `${u}px solid`, boxSizing: 'border-box' });
  const climb = SALUTE.burst - SALUTE.launch;
  ['--ok', '--phos', '--scan'].forEach((c, i) => {
    const lit = { opacity: 1, borderColor: token(c) };
    frames(fx, ring, [lit, lit, { ...lit, opacity: 0 }, lit, { opacity: 0 }], T.launch + climb + i * T.flareStagger);
  });
}

function starfall(fx: Fx): void {
  const { u, target: t } = fx;
  const T = CHEER.starfall;
  fx.stage.scene?.shower(fx.at + T.streak, 6, T.streakStagger);
  fx.stage.scene?.flareStars(fx.at + T.flare);
  fx.stage.scene?.react('glance', fx.at + T.flare);
  // One star falls right across the answer too, its tail thinning behind it.
  const colors = { f: token('--ink-faint'), d: token('--ink-dim'), i: token('--ink'), I: token('--scan'), W: token('--ink-bright') };
  const tail = sprite(fx, ['....ffddiiIWW', '.......ddiIWW'], colors, t.left - u * 26, t.top - u * 2, 2);
  const n = 12;
  const list: Keyframe[] = Array.from({ length: n }, (_, f) => ({
    opacity: 1,
    transform: `translate(${snap(((t.width + u * 26) * f) / (n - 1), u)}px, ${snap((f * u) / 2, u)}px)`,
  }));
  list.push({ opacity: 0 });
  frames(fx, tail.el, list, T.flare);
}

function jig(fx: Fx): void {
  const { u, target: t, rand } = fx;
  const T = CHEER.jig;
  fx.stage.scene?.react('dance', fx.at + T.dance);
  fx.stage.scene?.hop(fx.at + T.hop);
  fx.stage.scene?.hop(fx.at + T.hopAgain);
  // The answer hops along, twice.
  const hop = [0, -2, -3, -2, 0].map((k) => ({ transform: `translateY(${k * u}px)` }));
  frames(fx, fx.el, hop, T.hop);
  frames(fx, fx.el, hop, T.hopAgain);
  // Notes bob up off both ends.
  const notes = { '#': token('--phos') };
  [t.left + u * 2, t.right - u * 7, t.left + t.width / 2].forEach((x, i) => {
    const s = sprite(fx, NOTE, i === 1 ? { '#': token('--scan') } : notes, x, t.top - u * 4);
    const rise = 10;
    const list: Keyframe[] = Array.from({ length: rise }, (_, f) => ({
      opacity: 1,
      transform: `translate(${(Math.floor(f / 3) % 2 ? 1 : -1) * u}px, ${-f * u}px)`,
    }));
    frames(fx, s.el, [...list, ...blinkOut(list[rise - 1] ?? {}, 0)], T.hop + i * FRAME * 3 + Math.floor(rand() * 2) * FRAME);
  });
}

function hop(fx: Fx): void {
  const { u } = fx;
  const T = CHEER.hop;
  fx.stage.scene?.rimMode('party', fx.at + T.lift);
  fx.stage.scene?.bounce(fx.at + T.lift, T.land - T.lift);
  fx.stage.scene?.react('wave', fx.at + T.lift);
  fx.stage.scene?.rimMode('progress', fx.at + T.done);
  // The answer floats up with the ship and drops back as it lands.
  const n = frameCount(T.land - T.lift);
  const list = Array.from({ length: n + 1 }, (_, f) => ({ transform: `translateY(${-Math.round(Math.sin((Math.PI * f) / n) * 3) * u}px)` }));
  frames(fx, fx.el, [...list, { transform: `translateY(${u}px)` }, { transform: 'none' }], T.lift);
}

function hearts(fx: Fx): void {
  const { u, target: t, rand } = fx;
  const T = CHEER.hearts;
  const pinks = [
    { H: token('--warn'), w: token('--warn-hi') },
    { H: token('--bloom'), w: token('--ink-bright') },
    { H: token('--rare'), w: token('--rare-hi') },
  ];
  for (let i = 0; i < 5; i++) {
    const x = t.left + (t.width - u * 7) * ((i + 0.5 + (rand() - 0.5) * 0.6) / 5);
    const s = sprite(fx, HEART, pinks[i % 3 === 2 ? 2 : i % 2] ?? {}, x, t.top + t.height / 2 - u * 3);
    const rise = 12;
    const list: Keyframe[] = Array.from({ length: rise }, (_, f) => ({
      opacity: 1,
      transform: `translate(${(Math.floor((f + i) / 3) % 2 ? u : -u) * (f > 2 ? 1 : 0)}px, ${-f * u - (f > 0 ? u * 2 : 0)}px)`,
    }));
    frames(fx, s.el, [...list, ...blinkOut(list[rise - 1] ?? {}, 0)], T.rise + i * T.riseStagger);
  }
  fx.stage.scene?.react('wave', fx.at + T.rise);
}

function shockwave(fx: Fx): void {
  const { u, target: t } = fx;
  const T = CHEER.shockwave;
  ['--ok-hi', '--ok', '--scan'].forEach((c, i) => {
    const ring = box(fx, t.left, t.top, t.width, t.height, { border: `${u}px solid ${token(c)}`, boxSizing: 'border-box' });
    const n = 8;
    const list: Keyframe[] = Array.from({ length: n }, (_, f) => {
      const grow = (f + 1) * u * 3;
      return {
        opacity: f > n - 3 && f % 2 ? 0 : 1,
        transform: `translate(${-grow}px, ${-grow}px)`,
        width: px(snap(t.width, u) + grow * 2),
        height: px(snap(t.height, u) + grow * 2),
      };
    });
    list.push({ opacity: 0 });
    frames(fx, ring, list, T.ring + i * T.ringStagger);
  });
  jolt(fx, T.ring, 1, u * 2);
  fx.stage.scene?.flareStars(fx.at + T.ring);
  fx.stage.scene?.react('nod', fx.at + T.ring);
}

const PRAISE = ['NICE!', 'YES!', 'BINGO!', 'SPOT ON!', 'WOW!', 'NAILED IT!'];

function exclaim(fx: Fx): void {
  const { u, target: t, rand } = fx;
  const T = CHEER.exclaim;
  const text = PRAISE[Math.floor(rand() * PRAISE.length)] ?? 'YES!';
  const el = word(fx, text, token('--rare'), t.left + t.width / 2, t.top + t.height / 2);
  const rest = { opacity: 1, transform: 'none' };
  const float: Keyframe[] = Array.from({ length: (T.done - T.float) / FRAME - 5 }, (_, f) => ({ opacity: 1, transform: `translateY(${-(f + 1) * u}px)` }));
  frames(fx, el, [...slamIn((T.float - T.slam) / FRAME - 3, rest), ...float, ...blinkOut(float.at(-1) ?? rest, 0)], T.slam);
  // A flash of the bright face as it lands.
  frames(fx, el, [{ color: token('--ink-bright') }, { color: token('--rare-hi') }, { color: token('--rare') }], T.slam + FRAME * 3);
  jolt(fx, T.slam + FRAME * 3);
  fx.stage.scene?.react('celebrate', fx.at + T.slam + FRAME * 3);
}

/** Three sparkles at the end of the answer, gold only on rank 1, and the surveyor's nod. */
function glint(fx: Fx): void {
  const { u, target: t, el } = fx;
  const T = CHEER.glint;
  const gold = el?.dataset.slot === '1';
  const end = el?.querySelector('[data-slot-name]')?.getBoundingClientRect().right ?? t.left + t.width / 2;
  [[0, -5], [7, 1], [-6, 3]].forEach(([dx = 0, dy = 0], i) => {
    const tone = gold ? '--rare' : i % 2 ? '--scan' : '--ok';
    const s = sprite(fx, SPARKLE, { w: token('--ink-bright'), s: token(tone) }, end + u * (dx + 2), t.top + t.height / 2 + u * (dy - 3), 1);
    const order = [0, 1, 2, 1, 0];
    const at = T.spark + i * T.sparkStagger;
    frames(fx, s.el, [...order.map(() => ({ opacity: 1 })), { opacity: 0 }], at);
    pose(fx, s, [...order, 0], at);
  });
  fx.stage.scene?.react('nod', fx.at + T.nod);
}

function twinkle(fx: Fx): void {
  const { u, target: t, rand } = fx;
  const T = CHEER.twinkle;
  const spots = [
    [0, 0], [1, 0], [0.5, 0], [0, 1], [1, 1], [0.3, 1], [0.75, 1],
  ] as const;
  spots.forEach(([fxp, fyp], i) => {
    const x = t.left + t.width * fxp - u * 5 + (rand() - 0.5) * u * 10;
    const y = t.top + t.height * fyp - u * 5 + (fyp ? u * 2 : -u * 2);
    const tone = i % 2 ? '--rare' : '--scan';
    const s = sprite(fx, SPARKLE, { w: token('--ink-bright'), s: token(tone) }, x, y, 2);
    const order = [0, 1, 2, 2, 1, 0, 1, 2, 1, 0];
    const at = T.wink + i * T.winkStagger;
    frames(fx, s.el, [...order.map(() => ({ opacity: 1 })), { opacity: 0 }], at);
    pose(fx, s, [...order, 0], at);
  });
  fx.stage.scene?.flareStars(fx.at + T.wink);
  fx.stage.scene?.react('nod', fx.at + T.wink);
}

function tractor(fx: Fx): void {
  const { u, target: t, rand } = fx;
  const T = CHEER.tractor;
  const scene = fx.stage.scene;
  scene?.beamAt('wide', t, fx.at + T.beam, T.done - T.beam - FRAME * 4);
  scene?.react('nod', fx.at + T.motes);
  const to = scene?.anchor('emitter') ?? { x: t.left + t.width / 2, y: t.top - u * 40 };
  const colors = ['--ok-hi', '--ok', '--scan', '--ink-bright'].map((c) => token(c));
  for (let i = 0; i < 16; i++) {
    const x0 = t.left + rand() * t.width;
    const y0 = t.top + rand() * t.height;
    const mote = box(fx, x0, y0, u * (i % 3 ? 1 : 2), u * (i % 3 ? 1 : 2), { background: colors[i % colors.length] ?? '' });
    const n = 12;
    // Drawn up toward the emitter, slowly at first, then all at once.
    const list: Keyframe[] = Array.from({ length: n }, (_, f) => {
      const p = (f / (n - 1)) ** 2;
      const wiggle = f % 4 < 2 ? u : -u;
      return { opacity: 1, transform: `translate(${snap((to.x - x0) * p + wiggle, u)}px, ${snap((to.y - y0) * p, u)}px)` };
    });
    list.push({ opacity: 0 });
    frames(fx, mote, list, T.motes + Math.floor(rand() * 8) * FRAME);
  }
}

function goldStar(fx: Fx): void {
  const { u, target: t } = fx;
  const T = CHEER.goldStar;
  const size = 12 * u * 2;
  const s = sprite(fx, STAR, { o: token('--void-0'), Y: token('--rare'), H: token('--rare-hi') }, t.right - size - u * 10, t.top + t.height / 2 - size / 2, 2);
  const rest = { opacity: 1, transform: 'rotate(-8deg)' };
  const slap = slamIn((T.flip - T.slap) / FRAME - 3, rest).map((k) => ({ ...k, transform: `${k.transform === 'none' ? '' : k.transform} rotate(-8deg)` }));
  const spin = [0.6, 0.2, -0.2, -0.6, -1, -0.6, -0.2, 0.2, 0.6].map((k) => ({ opacity: 1, transform: `rotate(-8deg) scaleX(${k})` }));
  frames(fx, s.el, [...slap, ...spin, ...blinkOut(rest, (T.done - T.flip) / FRAME - spin.length - 5)], T.slap);
  fx.stage.scene?.burst(new DOMRect(t.right - size - u * 10, t.top, size, t.height), fx.at + T.slap + FRAME * 2);
  fx.stage.scene?.react('nod', fx.at + T.slap + FRAME * 2);
}

function marquee(fx: Fx): void {
  const { u, target: t } = fx;
  const T = CHEER.marquee;
  const gap = u * 6;
  const left = t.left - u * 3;
  const top = t.top - u * 3;
  const w = t.width + u * 4;
  const h = t.height + u * 4;
  const spots: Array<[number, number]> = [];
  for (let x = 0; x <= w; x += gap) spots.push([left + x, top]);
  for (let y = gap; y <= h; y += gap) spots.push([left + w, top + y]);
  for (let x = w - gap; x >= 0; x -= gap) spots.push([left + x, top + h]);
  for (let y = h - gap; y > 0; y -= gap) spots.push([left, top + y]);
  const lit = token('--rare-hi');
  const warm = token('--rare');
  const dim = token('--rare-soft');
  const n = (T.done - T.chase) / FRAME - 4;
  spots.forEach(([x, y], i) => {
    const bulb = box(fx, x, y, u * 2, u * 2, { background: dim });
    const on = { opacity: 1, background: lit };
    const chase: Keyframe[] = Array.from({ length: n }, (_, f) => {
      const k = (i - f + 300) % 3;
      return { opacity: 1, background: k === 0 ? lit : k === 1 ? warm : dim };
    });
    frames(fx, bulb, [on, on, ...chase, on, { opacity: 0 }, on, { opacity: 0 }], T.lightsOn);
  });
  fx.stage.scene?.rimMode('party', fx.at + T.chase);
  fx.stage.scene?.rimMode('progress', fx.at + T.done);
  fx.stage.scene?.react('celebrate', fx.at + T.chase);
}

/* ------------------------------------------------------------- the groans */

function staticTear(fx: Fx): void {
  const { u, rand } = fx;
  const T = GROAN.static;
  const glass = overGlass(fx);
  const tones = ['--scan-soft', '--ink-faint', '--warn-soft', '--screen-hi', '--ink-dim', '--scan'].map((c) => token(c));
  const n = (T.done - T.tear) / FRAME - 1;
  for (let b = 0; b < 14; b++) {
    const bar = box(fx, 0, 0, glass.w, u, {}, glass.layer);
    const list: Keyframe[] = Array.from({ length: n }, () => {
      const show = rand() < 0.65;
      return {
        opacity: show ? 1 : 0,
        background: tones[Math.floor(rand() * tones.length)] ?? '',
        transform: `translate(${snap((rand() - 0.5) * glass.w * 0.6, u)}px, ${snap(rand() * glass.h, u)}px)`,
        width: px(snap(glass.w * (0.2 + rand() * 0.7), u)),
        height: px(u * (1 + Math.floor(rand() * 3))),
      };
    });
    list.push({ opacity: 0 });
    frames(fx, bar, list, T.tear);
  }
  // The screen underneath slips sideways a frame at a time.
  const slip = [2, -2, 1, -3, 2, 0, -1, 0].map((k) => ({ transform: `translateX(${k * u}px)` }));
  frames(fx, fx.stage.pad.querySelector('[data-screen]'), slip, T.tear);
  fx.stage.scene?.react('recoil', fx.at + T.tear);
}

function raincloud(fx: Fx): void {
  const { u, target: t, rand } = fx;
  const T = GROAN.raincloud;
  const glass = overTarget(fx);
  const cw = 24 * u;
  const cx = snap(t.left - glass.x + t.width * 0.62 - cw / 2, u);
  const cy = snap(t.top - glass.y - u * 14, u);
  const cloud = sprite(fx, CLOUD, { H: token('--ink-dim'), C: token('--ink-faint') }, cx, cy, 2, glass.layer);
  const n = (T.done - T.gather) / FRAME;
  const bob: Keyframe[] = Array.from({ length: n - 5 }, (_, f) => ({
    opacity: 1,
    transform: `translateY(${f === 0 ? -u * 2 : f === 1 ? -u : Math.floor(f / 4) % 2 ? u : 0}px)`,
  }));
  frames(fx, cloud.el, [...bob, ...blinkOut(bob.at(-1) ?? {}, 0)], T.gather);
  // A drizzle: short drops from under the cloud down to the answer's foot.
  const floor = t.bottom - glass.y - u * 2;
  const top = cy + u * 12;
  const fall = Math.max(u * 3, floor - top);
  const steps = Math.min(8, Math.max(2, Math.ceil(fall / (u * 3))));
  const rain = token('--scan');
  for (let d = 0; d < 10; d++) {
    const drop = box(fx, cx + u * 2 + rand() * (cw - u * 5), top, u, u * 3, { background: rain }, glass.layer);
    const list: Keyframe[] = Array.from({ length: steps }, (_, f) => ({ opacity: 1, transform: `translateY(${snap((fall * f) / (steps - 1), u)}px)` }));
    list.push({ opacity: 0 });
    frames(fx, drop, list, T.rain + d * FRAME + Math.floor(rand() * 2) * FRAME);
  }
  fx.stage.scene?.react('slump', fx.at + T.rain);
}

function cross(fx: Fx): void {
  const { u, target: t } = fx;
  const T = GROAN.cross;
  const scale = 2;
  const size = 13 * u * scale;
  const s = sprite(fx, CROSS, { X: token('--warn'), o: token('--void-0') }, t.left + t.width / 2 - size / 2, t.top + t.height / 2 - size / 2, scale);
  const rest = { opacity: 1, transform: 'none' };
  frames(fx, s.el, [...slamIn((T.blink - T.stamp) / FRAME - 3, rest), rest, { opacity: 0 }, rest, { opacity: 0 }, rest, { opacity: 0 }], T.stamp);
  jolt(fx, T.stamp + FRAME * 3, 1, u * 2);
  fx.stage.scene?.react('recoil', fx.at + T.stamp + FRAME * 3);
}

function crack(fx: Fx): void {
  const { u, target: t, rand } = fx;
  const T = GROAN.crack;
  const glass = overTarget(fx);
  const W = Math.max(1, Math.floor(glass.w / u));
  const H = Math.max(1, Math.floor(glass.h / u));
  const grid = Array.from({ length: H }, () => Array<string>(W).fill('.'));
  const put = (x: number, y: number, k: string) => {
    const row = grid[y];
    if (row && x >= 0 && x < W && row[x] === '.') row[x] = k;
  };
  const ox = Math.max(0, Math.min(W - 1, Math.round((t.left + t.width * 0.55 - glass.x) / u)));
  const oy = Math.max(0, Math.min(H - 1, Math.round((t.top + t.height / 2 - glass.y) / u)));
  // Two jagged runs out to the edges, with a few short forks off them.
  for (const dir of [-1, 1]) {
    let y = oy;
    for (let x = ox; x >= 0 && x < W; x += dir) {
      if (rand() < 0.35) y += rand() < 0.5 ? -1 : 1;
      y = Math.max(1, Math.min(H - 2, y));
      put(x, y, 'w');
      put(x, y + 1, 's');
      if (rand() < 0.06) {
        let fy = y;
        const up = rand() < 0.5 ? -1 : 1;
        for (let k = 0, fxx = x; k < 4 + rand() * 6; k++, fxx += dir) {
          fy += up;
          put(fxx, fy, 'w');
          put(fxx, fy + 1, 's');
        }
      }
    }
  }
  const s = sprite(fx, grid.map((r) => r.join('')), { w: token('--ink-bright'), s: token('--void-0') }, 0, 0, 1, glass.layer);
  const left = ox * u;
  const right = glass.w - ox * u;
  const n = 6;
  const split: Keyframe[] = Array.from({ length: n + 1 }, (_, f) => ({
    opacity: 1,
    clipPath: `inset(0 ${snap(right * (1 - f / n), u)}px 0 ${snap(left * (1 - f / n), u)}px)`,
  }));
  const open = { opacity: 1, clipPath: 'inset(0 0 0 0)' };
  const hold = Array.from({ length: (T.fade - T.split) / FRAME - n - 1 }, () => open);
  frames(fx, s.el, [...split, ...hold, ...blinkOut(open, (T.done - T.fade) / FRAME - 5)], T.split);
  jolt(fx, T.split, 2);
  fx.stage.scene?.react('recoil', fx.at + T.split);
}

function fizzle(fx: Fx): void {
  const { u, target: t, rand } = fx;
  const T = GROAN.fizzle;
  const colors = { h: token('--ink-dim'), c: token('--ink-faint') };
  for (let i = 0; i < 6; i++) {
    const x = t.left + rand() * (t.width - u * 10);
    const s = sprite(fx, PUFFS, colors, x, t.top + t.height / 2 - u * 8, 2);
    const life = 14;
    const drift = rand() < 0.5 ? -1 : 1;
    const list: Keyframe[] = Array.from({ length: life }, (_, f) => ({
      opacity: 1,
      transform: `translate(${snap((drift * f * u) / 3, u)}px, ${-f * u}px)`,
    }));
    const at = T.puff + i * T.puffStagger;
    frames(fx, s.el, [...list, { opacity: 0 }], at);
    pose(fx, s, [0, 1, 1, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3], at);
  }
  frames(fx, fx.el, [0.4, 1, 0.5, 1, 0.7, 1].map((opacity) => ({ opacity })), T.puff);
  fx.stage.scene?.react('recoil', fx.at + T.puff + FRAME * 3);
  fx.stage.scene?.react('recoil', fx.at + T.puff + FRAME * 9);
}

function sputter(fx: Fx): void {
  const T = GROAN.sputter;
  fx.stage.scene?.sputter(fx.at + T.cough);
  fx.stage.scene?.sputter(fx.at + T.coughAgain);
  fx.stage.scene?.react('glance', fx.at + T.cough);
  // The glass browns out with each cough.
  const glass = overGlass(fx);
  const dark = box(fx, 0, 0, glass.w, glass.h, { background: token('--screen-lo') }, glass.layer);
  const dip = [0.75, 0, 0.55, 0, 0.3, 0].map((opacity) => ({ opacity }));
  frames(fx, dark, dip, T.cough);
  frames(fx, dark, dip, T.coughAgain);
  frames(fx, fx.el, [0.4, 1, 0.6, 1].map((opacity) => ({ opacity })), T.coughAgain);
}

function headshake(fx: Fx): void {
  const { u } = fx;
  const T = GROAN.headshake;
  fx.stage.scene?.react('headshake', fx.at + T.shake);
  const wag = [-2, -2, 2, 2, -2, -2, 2, 2, -1, -1, 1, 1, 0].map((k) => ({ transform: `translateX(${k * u}px)` }));
  frames(fx, fx.el, wag, T.shake);
}

function buzzer(fx: Fx): void {
  const { u, target: t, rand } = fx;
  const T = GROAN.buzzer;
  const flash = box(fx, t.left - u, t.top - u, t.width + u * 2, t.height + u * 2, {
    background: token('--warn-glow'),
    border: `${u}px solid ${token('--warn')}`,
    boxSizing: 'border-box',
  });
  frames(fx, flash, [1, 1, 0, 1, 1, 0, 1, 1, 0].map((opacity) => ({ opacity })), T.buzz);
  const text = word(fx, 'BZZT!', token('--warn'), t.left + t.width / 2, t.top - u * 8);
  const n = (T.done - T.buzz) / FRAME - 1;
  const jitter: Keyframe[] = Array.from({ length: n }, (_, f) => ({
    opacity: f > n - 4 && f % 2 ? 0 : 1,
    transform: `translate(${snap((rand() - 0.5) * u * 4, u)}px, ${snap((rand() - 0.5) * u * 3, u)}px)`,
  }));
  frames(fx, text, [...jitter, { opacity: 0 }], T.buzz);
  jolt(fx, T.buzz, 4);
  fx.stage.scene?.react('recoil', fx.at + T.buzz);
}

function melt(fx: Fx): void {
  const { u, target: t, rand } = fx;
  const T = GROAN.melt;
  const glass = overTarget(fx);
  // The colour of the answer's own letters: the typed guess, the locked name, or the readout's digits.
  const letters = fx.el?.querySelector('input, [data-slot-name]') ?? fx.el;
  const ink = (letters && getComputedStyle(letters).color) || token('--ink');
  const sag = [0, 0, 1, 1, 2, 2, 2, 1, 0].map((k) => ({ transform: `translateY(${k * u}px)` }));
  frames(fx, fx.el, sag, T.drip, FRAME * 2);
  for (let i = 0; i < 9; i++) {
    const x = t.left - glass.x + u * 2 + ((t.width - u * 6) * (i + rand() * 0.6)) / 9;
    const y = t.bottom - glass.y - u * 3;
    const drip = box(fx, x, y, u * 2, u * 2, { background: ink }, glass.layer);
    // It stretches, pinches off and falls, faster each frame.
    const stretch = [2, 3, 4, 6, 7].map((k) => ({ opacity: 1, height: px(k * u) }));
    const fall: Keyframe[] = Array.from({ length: 8 }, (_, f) => ({
      opacity: f > 5 && f % 2 ? 0 : 1,
      height: px(u * 2),
      transform: `translateY(${u * 6 + snap(((f + 1) * (f + 2) * u) / 2, u)}px)`,
    }));
    frames(fx, drip, [...stretch, ...fall, { opacity: 0 }], T.drip + i * T.dripStagger + Math.floor(rand() * 3) * FRAME);
  }
  fx.stage.scene?.react('slump', fx.at + T.drip + FRAME * 4);
}

function puzzled(fx: Fx): void {
  const { u, target: t } = fx;
  const T = GROAN.puzzled;
  const scene = fx.stage.scene;
  const head = scene?.anchor('head');
  const colors = { '#': token('--rare'), o: token('--void-0') };
  const w = 7 * u;
  const spots = head
    ? [[head.x - w * 2, head.y - u * 12], [head.x - w / 2, head.y - u * 17], [head.x + w, head.y - u * 12]]
    : [[t.right - w * 4, t.top - u * 10], [t.right - w * 2.5, t.top - u * 14], [t.right - w, t.top - u * 10]];
  spots.forEach(([x = 0, y = 0], i) => {
    const s = sprite(fx, QUERY, colors, x, y);
    const at = T.pop + i * T.popStagger;
    const left = (T.done - at) / FRAME - 5;
    const pop: Keyframe[] = [
      { opacity: 1, transform: `translateY(${u * 3}px) scale(0.6)` },
      { opacity: 1, transform: `translateY(${-u * 2}px)` },
      ...Array.from({ length: Math.max(1, left - 2) }, (_, f) => ({ opacity: 1, transform: `translateY(${Math.floor(f / 3) % 2 ? -u : 0}px)` })),
    ];
    frames(fx, s.el, [...pop, ...blinkOut(pop.at(-1) ?? {}, 0)], at);
  });
  scene?.react('tilt', fx.at + T.pop);
  scene?.react('shrug', fx.at + T.pop + T.popStagger * 3);
}

function deflate(fx: Fx): void {
  const { u, target: t } = fx;
  const T = GROAN.deflate;
  const squash = [
    [1.04, 0.8],
    [1.08, 0.6],
    [1.1, 0.45],
    [1.1, 0.45],
    [1.06, 0.5],
    [0.96, 1.12],
    [1.02, 0.94],
    [1, 1],
  ].map(([x, y]) => ({ transformOrigin: 'center bottom', transform: `scale(${x}, ${y})` }));
  frames(fx, fx.el, squash, T.squash, FRAME * 2);
  // Air hisses out of one end in little dashes.
  const air = token('--ink-dim');
  for (let i = 0; i < 4; i++) {
    const y = t.top + t.height / 2 + (i - 1.5) * u * 3;
    const dash = box(fx, t.right, y, u * 3, u, { background: air });
    const list: Keyframe[] = Array.from({ length: 7 }, (_, f) => ({ opacity: f > 4 && f % 2 ? 0 : 1, transform: `translate(${(f + 1) * u * 3}px, ${(i - 1.5) * f * u * 0.5}px)` }));
    frames(fx, dash, [...list, { opacity: 0 }], T.puff + i * FRAME);
  }
  fx.stage.scene?.react('shrug', fx.at + T.puff);
}

function tumbleweed(fx: Fx): void {
  const { u, target: t } = fx;
  const T = GROAN.tumbleweed;
  const scene = fx.stage.scene;
  const ground = scene?.anchor('ground');
  const size = 9 * u;
  // Along the desert floor past the surveyor's feet, or along the answer's foot with no world to roll in.
  const y = (ground ? ground.y : t.bottom) - size;
  const x0 = ground ? Math.max(0, ground.x - u * 110) : t.left - size;
  const x1 = ground ? ground.x + u * 70 : t.right;
  const s = sprite(fx, WEED, { b: token('--scrub'), B: token('--dirt-hi') }, x0, y);
  const n = (T.done - T.roll) / FRAME - 5;
  const bounce = [0, -1, -2, -2, -1, 0, 0, -1, 0, 0];
  const list: Keyframe[] = Array.from({ length: n }, (_, f) => ({
    opacity: 1,
    transform: `translate(${snap(((x1 - x0) * f) / (n - 1), u)}px, ${(bounce[f % bounce.length] ?? 0) * u}px) rotate(${Math.floor(f / 2) * 90}deg)`,
  }));
  frames(fx, s.el, [...list, ...blinkOut(list.at(-1) ?? {}, 0)], T.roll);
  scene?.react('glance', fx.at + T.roll + FRAME * 8);
}

const PLAYERS: Readonly<Record<FlourishName, (fx: Fx) => void>> = {
  confetti,
  fireworks,
  starfall,
  jig,
  hop,
  hearts,
  shockwave,
  exclaim,
  twinkle,
  glint,
  tractor,
  goldStar,
  marquee,
  static: staticTear,
  raincloud,
  cross,
  crack,
  fizzle,
  sputter,
  headshake,
  buzzer,
  melt,
  puzzled,
  deflate,
  tumbleweed,
};
