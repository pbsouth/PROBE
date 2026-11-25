/**
 * The staged beats. Each sequence runs on the timeline of the same name in
 * tokens.ts, inside a scope that can be fast-forwarded, and each has a
 * reduced variant that says the same thing with a plain fade.
 *
 * Sequences only ever animate what React has already rendered in its final
 * state: a locked row is in the DOM the moment the guess is judged, and the
 * lock sequence holds it back until its beat. Fast-forwarding therefore
 * always lands on exactly what the state says.
 */
import { MAX_STRIKES, type GameStatus, type Rank } from '../game/types';
import { animate, arcKeyframes, frameCount, held, stepIn, stepInOut, stepOut, stepsOver, token, unitOf } from './animate';
import { playFlourish, type Flourish } from './flourishes';
import { prefersReducedMotion } from './reducedMotion';
import { after, finishAll, onEnd, openScope, type Scope } from './registry';
import type { Scene } from './scene';
import type { LightPhase } from './site/light';
import {
  ARRIVAL,
  CLOCK,
  COMPLETION,
  COMPLETION_SALUTE,
  CURVE,
  DUPLICATE,
  DURATION,
  EASE,
  ESTIMATE,
  FANFARE,
  FLOURISH_AT,
  FLOURISH_REST,
  FRAME,
  FULL_SCAN,
  HANDOFF,
  JACKPOT,
  LOCK,
  MISPLACED,
  MISS,
  PROMPT_IN,
  PROMPT_OUT,
  REDUCED,
  RESULTS,
  SCORE,
  SELECT,
  TIME_UP,
  typeDuration,
  type SequenceName,
} from './tokens';

export interface Stage {
  /** The datapad element ([data-pad]). */
  readonly pad: HTMLElement;
  /** The fixed layer temporary elements are drawn in. */
  readonly fx: HTMLElement;
  readonly scene: Scene | null;
}

/* ---------------------------------------------------------------- helpers */

const q = (root: ParentNode, selector: string) => root.querySelector<HTMLElement>(selector);
const qa = (root: ParentNode, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
const row = (stage: Stage, rank: number) => q(stage.pad, `[data-slot="${rank}"]`);

/** Resolves on the final beat, closing the scope so its temporary elements are cleared away. */
function done(scope: Scope, ms: number): Promise<void> {
  return new Promise((resolve) =>
    after(scope, ms, () => {
      scope.finishAll();
      resolve();
    }),
  );
}

/** The plain fade every reduced variant is made of. */
function fadeIn(scope: Scope, el: Element | null, duration: number, delay = 0): void {
  animate(scope, el, [{ opacity: 0 }, { opacity: 1 }], { duration, delay, easing: EASE.linear }, { force: true });
}

/** Prints text into place left to right, a letter's width at a time. */
function typeIn(scope: Scope, el: Element | null, delay: number): void {
  const chars = Math.max(1, el?.textContent?.trim().length ?? 1);
  const duration = typeDuration(chars);
  animate(scope, el, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], {
    duration: frameCount(duration) * FRAME,
    delay,
    easing: stepsOver(duration),
  });
}

/** A hint this short lands whole, in a bright frame. A longer one prints. */
const SHORT_HINT = 16;

/** The hint line answers: short news lands at once, anything longer prints. */
function printHint(scope: Scope, el: Element | null, delay: number): void {
  if ((el?.textContent?.trim().length ?? 0) > SHORT_HINT) {
    typeIn(scope, el, delay);
    return;
  }
  holdBack(scope, el, delay);
  const bright = { color: token('--ink-bright') };
  animate(scope, el, [bright, bright], { duration: FRAME, delay, easing: EASE.step, fill: 'none' });
}

/** Hides an element until `delay`, then shows it on the beat. */
function holdBack(scope: Scope, el: Element | null, delay: number): void {
  animate(scope, el, [{ opacity: 0 }, { opacity: 1 }], { duration: FRAME, delay, easing: EASE.step });
}

/** 1.4x, a two-frame overshoot, rest. */
function slam(scope: Scope, el: Element | null, delay: number): void {
  animate(
    scope,
    el,
    held([
      { transform: 'scale(1.4)', opacity: 0 },
      { transform: 'scale(1.4)', opacity: 1 },
      { transform: 'scale(1.12)', opacity: 1 },
      { transform: 'scale(0.94)', opacity: 1 },
      { transform: 'scale(1)', opacity: 1 },
    ]),
    { duration: DURATION.slam, delay },
  );
}

/** How the pad takes a blow: each is held frames of offset, in units. */
const WEIGHT = {
  /** A stamp comes down: a unit of contact, and back. */
  stamp: [[0, 0], [0, 1], [0, 0]],
  /** Time runs out: it stumbles sideways, twice. */
  stumble: [[0, 0], [1, 0], [-1, 0], [1, 0], [-1, 0], [0, 0]],
  /** Something heavy lands: two units down, recovering. */
  drop: [[0, 0], [0, 2], [0, 2], [0, 1], [0, 0]],
} as const;

/** The pad or the glass takes a blow, in the weight of what hit it. Stamps also catch the glass's lip for a frame. */
function jolt(scope: Scope, el: Element | null, weight: keyof typeof WEIGHT, delay: number, u: number): void {
  const frames = WEIGHT[weight];
  animate(scope, el, held(frames.map(([x, y]) => ({ transform: x || y ? `translate(${x * u}px, ${y * u}px)` : 'none' }))), {
    duration: FRAME * (frames.length - 1),
    delay,
    fill: 'none',
  });
  if (weight === 'stamp') lightBand(scope, el, '--lip', token('--screen-hi'), delay + FRAME);
}

/** One band of a surface's bevel catches the light for a frame. */
function lightBand(scope: Scope, el: Element | null, band: string, color: string, delay: number): void {
  animate(scope, el, [{ [band]: color } as Keyframe, { [band]: color } as Keyframe], { duration: FRAME, delay, easing: EASE.step, fill: 'none' });
}

/** The field's ring blinks twice in `color`: the probe was heard, and this is what it cost. */
function ringPulse(scope: Scope, field: Element | null, color: string, delay: number, duration: number): void {
  animate(
    scope,
    field,
    held([{ '--ring': color }, { '--ring': 'transparent' }, { '--ring': color }, { '--ring': 'transparent' }] as Keyframe[]),
    { duration, delay, fill: 'none' },
  );
}

/**
 * The answered screen wipes off the glass from the bottom up, a few rows a
 * frame, and stays dark until the next screen replaces it. Only the screen
 * goes: the glass and casing it sits in stay lit for whatever comes next.
 */
function fileOut(scope: Scope, stage: Stage, delay: number): void {
  const screen = q(stage.pad, '[data-screen]');
  if (prefersReducedMotion()) {
    animate(scope, screen, [{ opacity: 1 }, { opacity: 0 }], { duration: REDUCED.PROMPT_OUT, delay, fill: 'forwards' }, { force: true });
    return;
  }
  const u = unitOf();
  const height = screen?.clientHeight ?? 0;
  const n = frameCount(DURATION.fileOut);
  const frames = Array.from({ length: n + 1 }, (_, i) => ({ clipPath: `inset(0 0 ${Math.round((height * i) / n / u) * u}px 0)` }));
  frames[n] = { clipPath: 'inset(0 0 100% 0)' };
  animate(scope, screen, held(frames), { duration: DURATION.fileOut, delay, fill: 'forwards' });
}

/** A lamp that was lit flickers and goes dark on the beat. */
function lampDies(scope: Scope, lamp: Element | null, delay: number): void {
  const lit = token('--phos');
  const glow = token('--phos-glow');
  const dead = token('--pad-lo');
  const frames: Keyframe[] = [];
  for (let i = 0; i < 8; i++) {
    const on = i % 2 === 0 && i < 6;
    frames.push({ backgroundColor: on ? lit : dead, '--ring': on ? glow : 'transparent' } as Keyframe);
  }
  animate(scope, lamp, held(frames), { duration: DURATION.flicker, delay });
}

/** The key goes down for two frames, and the ship's lamps answer. */
function pressSubmit(scope: Scope, stage: Stage, delay: number, u: number): void {
  const down = { transform: `translateY(${u}px)` };
  animate(scope, q(stage.pad, '[data-submit]'), held([down, down, { transform: 'none' }]), { duration: FRAME * 2, delay, fill: 'none' });
  stage.scene?.pulseBelly(delay);
}

/** The strip's scan lamp stays lit while a beam is verifying something. */
function scanLamp(scope: Scope, pad: HTMLElement, delay: number, duration: number): void {
  const lit: Keyframe = { backgroundColor: token('--scan'), '--ring': token('--scan-glow') } as Keyframe;
  animate(scope, q(pad, '[data-pad-lamp="scan"]'), [lit, lit], { duration, delay, easing: EASE.step, fill: 'none' });
}

/** Text offsets, including the end of the line, snapped to the pixel grid. */
function letterOffsets(text: string, font: string, u: number, spacing = 0): number[] {
  const chars = [...text];
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return Array.from({ length: chars.length + 1 }, (_, i) => i * u * 6);
  ctx.font = font;
  ctx.fontKerning = 'none';
  return Array.from({ length: chars.length + 1 }, (_, i) =>
    Math.round((ctx.measureText(chars.slice(0, i).join('')).width + i * spacing) / u) * u,
  );
}

function textMetrics(el: HTMLElement, text: string, u: number) {
  const style = getComputedStyle(el);
  const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const spacing = parseFloat(style.letterSpacing) || 0;
  return { style, offsets: letterOffsets(text, font, u, spacing) };
}

interface Cell {
  readonly el: HTMLElement;
  readonly x: number;
  readonly y: number;
  readonly index: number;
}

/** The letters just typed, as glyph cells sitting exactly where the field drew them. */
function liftLetters(stage: Stage, scope: Scope, typed: string, u: number): Cell[] {
  const input = stage.pad.querySelector<HTMLInputElement>('[data-field]');
  if (!input || !typed.trim()) return [];
  const r = input.getBoundingClientRect();
  const { style: cs, offsets } = textMetrics(input, typed, u);
  const snap = (v: number) => Math.round(v / u) * u;
  const inset = parseFloat(cs.paddingLeft) || 0;
  // React has already cleared the field. App captures its scroll position at
  // submit, before that reset, so even a long guess lifts from visible glass.
  const scroll = Number(input.dataset.probeScroll ?? input.scrollLeft);
  delete input.dataset.probeScroll;
  const left = r.left + inset;
  const right = r.right - (parseFloat(cs.paddingRight) || 0);
  const cells: Cell[] = [];
  [...typed].forEach((ch, index) => {
    if (ch === ' ') return;
    const x = snap(left + (offsets[index] ?? 0) - scroll);
    const end = snap(left + (offsets[index + 1] ?? offsets[index] ?? 0) - scroll);
    // Only whole visible glyphs lift: partial edge letters would cover the
    // search icon or the casing when moved to the unmasked effects layer.
    if (r.width > 0 && (x < left || end > right || end <= left || x >= right)) return;
    const el = document.createElement('span');
    el.className = 'fx-glyph';
    el.textContent = ch;
    const y = snap(r.top);
    Object.assign(el.style, {
      fontFamily: cs.fontFamily,
      fontSize: cs.fontSize,
      fontWeight: cs.fontWeight,
      fontStyle: cs.fontStyle,
      lineHeight: cs.lineHeight,
      letterSpacing: cs.letterSpacing,
    });
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    stage.fx.append(el);
    cells.push({ el, x, y, index });
  });
  if (cells.length) {
    input.dataset.lifting = '';
    const clear = () => {
      cells.forEach((c) => c.el.remove());
      delete input.dataset.lifting;
      input.removeEventListener('beforeinput', clear);
      input.removeEventListener('input', clear);
    };
    // Keep the field immediately editable. The next draft owns its pixels;
    // outgoing letters must not sit over new typing during their stagger.
    input.addEventListener('beforeinput', clear);
    input.addEventListener('input', clear);
    onEnd(scope, clear);
  }
  return cells;
}

/** Where each letter of `text` would sit if printed at the start of `target`'s text line. */
function landingSpots(target: HTMLElement, text: string, u: number): Array<{ x: number; y: number }> {
  const r = target.getBoundingClientRect();
  const { offsets } = textMetrics(target, text, u);
  return offsets.slice(0, -1).map((dx) => ({ x: Math.round((r.left + dx) / u) * u, y: Math.round(r.top / u) * u }));
}

/* -------------------------------------------------------------- sequences */

export interface ArrivalOptions {
  /** Called once the pad is in the player's hands, or the arrival was skipped. */
  onDone: () => void;
}

/** First load of the day. A tap or a key fast-forwards it. */
export function playArrival(stage: Stage, { onDone }: ArrivalOptions): Scope {
  const scope = openScope('arrival');
  const { pad, scene } = stage;
  const skip = () => {
    finishAll(scope);
    scene?.finish();
  };

  if (prefersReducedMotion()) {
    scene?.settle();
    fadeIn(scope, pad, REDUCED.ARRIVAL);
    void done(scope, REDUCED.ARRIVAL).then(onDone);
    return scope;
  }

  window.addEventListener('pointerdown', skip, true);
  window.addEventListener('keydown', skip, true);
  onEnd(scope, () => {
    window.removeEventListener('pointerdown', skip, true);
    window.removeEventListener('keydown', skip, true);
  });
  scene?.arrive(0);
  const u = unitOf();
  const A = ARRIVAL;

  // The pad grows out of the alien's hands to where it rests. Measure the pad
  // and its glass at rest first: once the grow is applied, its first frame
  // shrinks them to a speck on the alien's suit.
  const hands = scene?.anchor('hands');
  const box = pad.getBoundingClientRect();
  const g = q(pad, '[data-glass]')?.getBoundingClientRect();
  const from = hands
    ? { x: hands.x - (box.left + box.width / 2), y: hands.y - (box.top + box.height / 2) }
    : { x: 0, y: box.height / 2 };
  // It overshoots for two frames and rests on the third, all inside its flight.
  const n = frameCount(A.padLanded - A.padGrow) - 3;
  const grow: Keyframe[] = [{ transform: `translate(${from.x}px, ${from.y}px) scale(0.04)`, opacity: 0 }];
  for (const t of stepOut(n)) {
    const x = Math.round((from.x * (1 - t)) / u) * u;
    const y = Math.round((from.y * (1 - t)) / u) * u;
    const s = 0.04 + 0.96 * t;
    grow.push({ transform: `translate(${x}px, ${y}px) scale(${s.toFixed(3)})`, opacity: 1 });
  }
  const over = { transform: `translateY(${-u}px) scale(1.03)`, opacity: 1 };
  grow.push(over, over, { transform: 'none', opacity: 1 });
  animate(scope, pad, held(grow), { duration: A.padLanded - A.padGrow, delay: A.padGrow });
  lightBand(scope, pad, '--tl', token('--pad-hi-3'), A.padLanded);
  // The glass is dark while the pad is in flight. Its screen comes up under
  // the cover, so no text shows, vanishes and shows again as it lands.
  holdBack(scope, q(pad, '[data-screen]'), A.powerOn);

  // The glass warms up from the top, a bright line leading the way down.
  if (g) {
    const cover = document.createElement('div');
    cover.className = 'fx-box';
    Object.assign(cover.style, {
      left: `${g.left}px`,
      top: `${g.top}px`,
      width: `${g.width}px`,
      height: `${g.height}px`,
      background: token('--screen-lo'),
    });
    const line = document.createElement('div');
    line.className = 'fx-box';
    Object.assign(line.style, { left: `${g.left}px`, top: `${g.top}px`, width: `${g.width}px`, height: `${u}px`, background: token('--phos-hi'), opacity: '0' });
    stage.fx.append(cover, line);
    onEnd(scope, () => {
      cover.remove();
      line.remove();
    });
    animate(scope, cover, [{ opacity: 0 }, { opacity: 1 }], { duration: A.powerOn, easing: EASE.step, fill: 'both' });
    animate(scope, cover, [{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(100% 0 0 0)' }], {
      duration: A.question - A.powerOn,
      delay: A.powerOn,
      easing: stepsOver(A.question - A.powerOn),
      fill: 'both',
    });
    const rows = frameCount(A.question - A.powerOn);
    const lead = Array.from({ length: rows + 1 }, (_, i) => ({
      transform: `translateY(${Math.round((g.height * i) / rows / u) * u}px)`,
      opacity: i < rows ? 1 : 0,
    }));
    animate(scope, line, held(lead), { duration: A.question - A.powerOn, delay: A.powerOn, fill: 'forwards' });
    // A frame of full-glass flash as the tube strikes, and a flicker before the first print.
    animate(scope, cover, [{ backgroundColor: token('--screen-hi') }, { backgroundColor: token('--screen-hi') }], { duration: FRAME, delay: A.powerOn, easing: EASE.step, fill: 'none' });
    animate(scope, q(pad, '[data-screen]'), held([{ opacity: 0.4 }, { opacity: 1 }, { opacity: 0.4 }]), { duration: FRAME * 2, delay: A.question - FRAME * 2, fill: 'none' });
  }

  // The question prints; the qualifier follows it.
  const question = q(pad, '[data-question] h2');
  typeIn(scope, question, A.question);
  holdBack(scope, q(pad, '[data-question] p'), A.slots);

  // The rows slide in from the right, one after another, once the title has printed.
  qa(pad, '[data-slot], [data-protocol]').forEach((el, i) => slideIn(scope, el, A.slots + i * A.slotStagger, u));

  void done(scope, A.done).then(onDone);
  return scope;
}

/** A new slot is selected. */
export function playSelect(stage: Stage, rank: Rank, previous: Rank | null): Scope {
  const scope = openScope('select');
  if (prefersReducedMotion()) {
    const r = row(stage, rank);
    fadeIn(scope, r && q(r, '[data-slot-caret]'), REDUCED.SELECT);
    return scope;
  }
  const u = unitOf();
  animate(scope, row(stage, rank), held([{ transform: `translateY(${u}px)` }, { transform: 'none' }]), {
    duration: SELECT.done,
    delay: SELECT.raise,
  });
  if (previous) {
    animate(scope, row(stage, previous), held([{ transform: `translateY(${-u}px)` }, { transform: 'none' }]), {
      duration: SELECT.done,
      delay: SELECT.raise,
    });
  }
  animate(scope, q(stage.pad, '[data-submit]'), held([{ opacity: 0.35 }, { opacity: 1 }]), {
    duration: FRAME * 2,
    delay: SELECT.flicker,
    fill: 'none',
  });
  stage.scene?.react('glance', SELECT.raise);
  return scope;
}

export interface LockInput {
  readonly rank: Rank;
  readonly typed: string;
  readonly name: string;
  /** The rank selection moved on to, if any. */
  readonly next: Rank | null;
  /** The cheer that rides on the stamp. */
  readonly flourish?: Flourish | null;
}

/** The right item in the right slot. */
export function playLock(stage: Stage, { rank, typed, name, next, flourish = null }: LockInput): Promise<void> {
  const scope = openScope('pad');
  const r = row(stage, rank);
  const nameEl = r && q(r, '[data-slot-name]');
  const cell = r && q(r, '[data-slot-cell]');
  const stamp = r && q(r, '[data-slot-stamp]');
  const hint = q(stage.pad, '[data-hint]');

  if (prefersReducedMotion()) {
    for (const el of [nameEl, stamp, cell, hint]) fadeIn(scope, el, REDUCED.LOCK);
    return done(scope, REDUCED.LOCK);
  }

  const u = unitOf();
  const T = LOCK;
  pressSubmit(scope, stage, T.lift, u);
  const cells = liftLetters(stage, scope, typed, u);
  const spots = nameEl ? landingSpots(nameEl, name, u) : [];
  const last = spots[spots.length - 1];
  // Every letter lands before the answer resolves, even at the 60-character
  // input limit. A longer word peels away faster rather than vanishing in air.
  const stagger = Math.min(
    DURATION.letterStagger,
    Math.floor((T.landed - T.lift - DURATION.flight - FRAME) / Math.max(1, cells.length - 1)),
  );
  const typedInk = token('--phos');
  const inked = nameEl ? getComputedStyle(nameEl).color : typedInk;
  cells.forEach((c, i) => {
    const spot = spots[c.index] ?? last ?? { x: c.x, y: c.y };
    const arc = arcKeyframes({ x: 0, y: 0 }, { x: spot.x - c.x, y: spot.y - c.y }, u * 10, DURATION.flight, u);
    // On the way across they turn from what was typed to what was verified.
    const flight = arc.map((frame, k) => ({ ...frame, color: `color-mix(in srgb, ${inked} ${Math.round((k / (arc.length - 1)) * 100)}%, ${typedInk})` }));
    animate(scope, c.el, flight, { duration: DURATION.flight, delay: T.lift + i * stagger, fill: 'forwards' });
    animate(scope, c.el, [{ opacity: 1 }, { opacity: 0 }], { duration: FRAME, delay: T.landed, easing: EASE.step, fill: 'forwards' });
  });

  holdBack(scope, nameEl, T.landed);
  if (r) {
    stage.scene?.beamAt('sweep', r.getBoundingClientRect(), T.beamOn, T.beamOff - T.beamOn);
    scanLamp(scope, stage.pad, T.beamOn, T.beamOff - T.beamOn);
    const fill = q(r, '[data-slot-fill]');
    animate(scope, fill, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], {
      duration: T.landed - T.sweep,
      delay: T.sweep,
      easing: stepsOver(T.landed - T.sweep),
      pseudoElement: '::after',
    });
    const bright = { backgroundColor: token('--ok-hi') };
    animate(scope, fill, [bright, bright], { duration: FRAME, delay: T.landed, easing: EASE.step, fill: 'none', pseudoElement: '::after' });
  }
  slam(scope, stamp, T.stamp);
  jolt(scope, q(stage.pad, '[data-glass]'), 'stamp', T.stamp + FRAME * 3, u);
  if (cell) {
    // The stamp presses the cell down for a frame.
    const pressed = { transform: `translateY(${u}px)` };
    animate(scope, cell, [pressed, pressed], { duration: FRAME, delay: T.stamp, easing: EASE.step, fill: 'none' });
    const lit = getComputedStyle(cell);
    animate(
      scope,
      cell,
      held([
        { backgroundColor: token('--pad'), color: token('--ink'), '--tl': token('--pad-hi'), '--br': token('--pad-lo') } as Keyframe,
        { backgroundColor: lit.backgroundColor, color: lit.color, '--tl': lit.getPropertyValue('--tl'), '--br': lit.getPropertyValue('--br') } as Keyframe,
      ]),
      { duration: FRAME * 2, delay: T.stamp },
    );
  }
  // A flourish brings the surveyor's own reaction.
  if (!flourish) stage.scene?.react('nod', T.nod);
  if (rank === 1 && r) {
    const glow = token('--rare-glow');
    animate(scope, r, held([{ backgroundColor: 'transparent' }, { backgroundColor: glow }, { backgroundColor: glow }, { backgroundColor: 'transparent' }]), {
      duration: FRAME * 6,
      delay: T.rare,
      fill: 'none',
    });
    stage.scene?.flareStars(T.rare);
  }
  if (next) {
    const nextRow = row(stage, next);
    holdBack(scope, nextRow && q(nextRow, '[data-slot-caret]'), T.advance);
    animate(scope, nextRow, held([{ transform: `translateY(${u}px)` }, { transform: 'none' }]), { duration: FRAME * 2, delay: T.advance, fill: 'none' });
  }
  printHint(scope, hint, T.stamp);
  const end = flourish ? playFlourish(scope, stage, flourish, r, FLOURISH_AT.lock) : 0;
  return done(scope, Math.max(T.done, end));
}

/**
 * All five verified: the saucer opens its beam over the whole glass and a
 * scanline re-reads the form, flashing each row as it crosses it.
 */
export function playFullScan(stage: Stage): Promise<void> {
  const scope = openScope('pad');
  const { pad, scene } = stage;
  const hint = q(pad, '[data-hint]');
  if (prefersReducedMotion()) {
    fadeIn(scope, hint, REDUCED.FULL_SCAN);
    return done(scope, REDUCED.FULL_SCAN);
  }
  const u = unitOf();
  const T = FULL_SCAN;
  const g = q(pad, '[data-glass]')?.getBoundingClientRect();
  if (g) {
    scene?.beamAt('wide', g, T.beamOn, T.beamOff + FRAME * 4 - T.beamOn);
    scanLamp(scope, stage.pad, T.beamOn, T.beamOff + FRAME * 4 - T.beamOn);
    // A lit line with a short band of the beam's light trailing above it.
    const band = u * 6;
    const line = document.createElement('div');
    line.className = 'fx-box';
    Object.assign(line.style, {
      left: `${g.left}px`,
      top: `${g.top}px`,
      width: `${g.width}px`,
      height: `${band}px`,
      boxSizing: 'border-box',
      background: token('--scan-glow'),
      borderBottom: `${u * 2}px solid ${token('--ok-hi')}`,
      opacity: '0',
    });
    stage.fx.append(line);
    onEnd(scope, () => line.remove());
    const n = frameCount(DURATION.scan);
    const travel = Math.max(0, g.height - band);
    const step = (i: number) => Math.round((travel * i) / n / u) * u;
    const frames = Array.from({ length: n + 1 }, (_, i) => ({ transform: `translateY(${step(i)}px)`, opacity: i < n ? 1 : 0 }));
    animate(scope, line, held(frames), { duration: DURATION.scan, delay: T.scan, fill: 'forwards' });

    const scanLit = token('--scan');
    const flash = (el: Element | null, frame: Keyframe, at: number) =>
      animate(scope, el, [frame, frame], { duration: FRAME * 3, delay: at, easing: EASE.step, fill: 'none' });
    qa(pad, '[data-slot]').forEach((r) => {
      const box = r.getBoundingClientRect();
      // The frame the line's lit edge reaches the middle of this row.
      const mid = box.top + box.height / 2 - g.top;
      const i = Array.from({ length: n + 1 }, (_, k) => k).find((k) => step(k) + band >= mid) ?? n;
      const at = T.scan + i * FRAME;
      // The row's own flash fades as the line moves on.
      animate(scope, r, held([{ backgroundColor: token('--scan-soft') }, { backgroundColor: token('--scan-glow') }, { backgroundColor: 'transparent' }]), { duration: FRAME * 3, delay: at, fill: 'none' });
      flash(q(r, '[data-slot-cell]'), { backgroundColor: scanLit, color: token('--screen'), '--tl': token('--ink-bright'), '--br': token('--scan-soft') } as Keyframe, at);
      flash(q(r, '[data-slot-name]'), { color: scanLit }, at);
      const check = q(r, '[data-slot-stamp]');
      flash(check, { color: scanLit }, at);
      // The check re-stamps as the row settles back to verified.
      animate(scope, check, held([{ transform: 'scale(1.4)' }, { transform: 'scale(0.94)' }, { transform: 'none' }]), {
        duration: FRAME * 3,
        delay: at + FRAME * 3,
        fill: 'none',
      });
    });
  }
  scene?.react('celebrate', T.beamOff);
  scene?.flareStars(T.beamOff);
  scene?.rimMode('party', T.beamOff);
  // The ship is the scoreboard: the rim goes back to the round's lamps once the party is over.
  scene?.rimMode('progress', T.done);
  printHint(scope, hint, T.verified);
  return done(scope, T.done);
}

export interface StrikeInput {
  readonly typed: string;
  /** Which strike lamp goes out (0-2). */
  readonly lamp: number;
  /** The groan that rides on the fall. */
  readonly flourish?: Flourish | null;
}

/** Not on the list. */
export function playMiss(stage: Stage, { typed, lamp, flourish = null }: StrikeInput): Promise<void> {
  const scope = openScope('pad');
  const lampEl = q(stage.pad, `[data-lamp="${lamp}"]`);
  const hint = q(stage.pad, '[data-hint]');
  if (prefersReducedMotion()) {
    fadeIn(scope, hint, REDUCED.MISS);
    fadeIn(scope, lampEl, REDUCED.MISS);
    stage.scene?.lampOut(lamp);
    return done(scope, REDUCED.MISS);
  }
  const u = unitOf();
  const T = MISS;
  pressSubmit(scope, stage, T.shake, u);
  const cells = liftLetters(stage, scope, typed, u);
  // The refusal shows where the player is looking, before the letters even fall.
  ringPulse(scope, q(stage.pad, '[data-field]')?.parentElement ?? null, token('--warn'), T.shake, DURATION.shake);
  const dock = q(stage.pad, '[data-dock]')?.getBoundingClientRect();
  const floor = dock ? dock.bottom : window.innerHeight;
  cells.forEach((c, i) => {
    animate(
      scope,
      c.el,
      held([0, 1, -1, 1, -1, 1, 0].map((k) => ({ transform: `translateX(${k * u}px)` }))),
      { duration: DURATION.shake, delay: T.shake, fill: 'none' },
    );
    // Tumble out with a little sideways scatter, then thin out on the floor of the pad.
    const n = frameCount(DURATION.fall);
    const gather = stepIn(n);
    const vx = ((i * 37) % 7) - 3;
    const drop = Math.max(u, floor - c.y - u * 14);
    const frames: Keyframe[] = [];
    let bounced = 0;
    for (let f = 0; f <= n; f++) {
      const t = f / n;
      const x = Math.round((vx * t * 6 * u) / u) * u;
      const y = Math.round((-3 * u * t + drop * (gather[f] ?? 1)) / u) * u;
      // The frame after it hits the floor, it bounces a unit back up.
      const onFloor = y >= drop;
      if (onFloor) bounced++;
      frames.push({ transform: `translate(${x}px, ${bounced === 2 ? drop - u : Math.min(y, drop)}px)`, opacity: t < 0.75 ? 1 : f % 2 ? 0 : 1 });
    }
    frames.push({ transform: `translate(0, ${drop}px)`, opacity: 0 });
    animate(scope, c.el, held(frames), { duration: DURATION.fall, delay: T.fall, fill: 'forwards' });
  });
  lampDies(scope, lampEl, T.lampFlicker);
  stage.scene?.lampOut(lamp, T.saucerLamp);
  printHint(scope, hint, T.hint);
  const field = q(stage.pad, '[data-field]')?.parentElement ?? null;
  const end = flourish ? playFlourish(scope, stage, flourish, field, FLOURISH_AT.miss) : 0;
  // The third strike (its lamp the last of three) earns a facepalm, over a groan's own recoil too; a flourish brings its own reaction to the others.
  if (lamp >= MAX_STRIKES - 1) stage.scene?.react('facepalm', T.recoil);
  else if (!flourish) stage.scene?.react('recoil', T.recoil);
  return done(scope, Math.max(T.done, end));
}

export interface MisplacedInput extends StrikeInput {
  readonly rank: Rank;
  readonly direction: 'higher' | 'lower';
}

/** On the list, wrong slot. */
export function playMisplaced(stage: Stage, { typed, lamp, rank, direction }: MisplacedInput): Promise<void> {
  const scope = openScope('pad');
  const lampEl = q(stage.pad, `[data-lamp="${lamp}"]`);
  const hint = q(stage.pad, '[data-hint]');
  if (prefersReducedMotion()) {
    fadeIn(scope, hint, REDUCED.MISPLACED);
    fadeIn(scope, lampEl, REDUCED.MISPLACED);
    stage.scene?.lampOut(lamp);
    return done(scope, REDUCED.MISPLACED);
  }
  const u = unitOf();
  const T = MISPLACED;
  const r = row(stage, rank);
  const fill = r && q(r, '[data-slot-fill]');
  const cells = liftLetters(stage, scope, typed, u);
  const spots = fill ? landingSpots(fill, typed, u) : [];
  const rowStep = r ? Math.round(r.getBoundingClientRect().height / u) * u : u * 18;
  const driftY = direction === 'higher' ? -rowStep : rowStep;
  const total = T.dissolve + FRAME * 4;
  cells.forEach((c, i) => {
    const spot = spots[c.index] ?? { x: c.x, y: c.y };
    const dx = spot.x - c.x;
    const dy = spot.y - c.y;
    const start = T.lift + i * DURATION.letterStagger;
    const flight = arcKeyframes({ x: 0, y: 0 }, { x: dx, y: dy }, u * 10, DURATION.flight, u);
    animate(scope, c.el, flight, { duration: DURATION.flight, delay: start, fill: 'forwards' });
    const drift: Keyframe[] = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
      transform: `translate(${dx}px, ${dy + Math.round((driftY * t) / u) * u}px)`,
    }));
    animate(scope, c.el, held(drift), { duration: T.dissolve - T.drift, delay: T.drift, fill: 'forwards' });
    animate(scope, c.el, held([{ opacity: 1 }, { opacity: 0 }, { opacity: 1 }, { opacity: 0 }]), {
      duration: total - T.dissolve,
      delay: T.dissolve,
      fill: 'forwards',
    });
  });
  if (r) {
    const cell = q(r, '[data-slot-cell]');
    stage.scene?.beamAt('flag', r.getBoundingClientRect(), T.beamOn, T.beamOff - T.beamOn, {
      arrow: direction === 'higher' ? 'up' : 'down',
      ...(cell ? { cell: cell.getBoundingClientRect() } : {}),
    });
  }
  lampDies(scope, lampEl, T.lampFlicker);
  stage.scene?.lampOut(lamp, T.saucerLamp);
  stage.scene?.react('shrug', T.shrug);
  typeIn(scope, hint, T.hint);
  return done(scope, T.done);
}

/** Already probed, or too unclear to judge: no strike. */
export function playNudge(stage: Stage, kind: 'duplicate' | 'ambiguous'): Promise<void> {
  const scope = openScope('pad');
  const field = q(stage.pad, '[data-field]')?.parentElement ?? null;
  const hint = q(stage.pad, '[data-hint]');
  if (prefersReducedMotion()) {
    fadeIn(scope, hint, REDUCED.DUPLICATE);
    return done(scope, REDUCED.DUPLICATE);
  }
  ringPulse(scope, field, token(kind === 'duplicate' ? '--ink-dim' : '--scan'), DUPLICATE.pulse, DUPLICATE.done - FRAME * 2);
  stage.scene?.react(kind === 'duplicate' ? 'tilt' : 'shrug', DUPLICATE.pulse);
  printHint(scope, hint, DUPLICATE.pulse);
  return done(scope, DUPLICATE.done);
}

/** A hint with nothing else to say (no slot selected). */
export function playHint(stage: Stage): Promise<void> {
  const scope = openScope('pad');
  const hint = q(stage.pad, '[data-hint]');
  if (prefersReducedMotion()) fadeIn(scope, hint, REDUCED.DUPLICATE);
  else printHint(scope, hint, 0);
  return done(scope, REDUCED.DUPLICATE);
}

/** Lower the instrument without moving the world's measured landing site. */
function recedePad(scope: Scope, pad: HTMLElement, delay: number): void {
  const u = unitOf();
  const n = frameCount(DURATION.cinemaRecede);
  const frames = stepInOut(n).map((eased) => ({ transform: `translateY(${Math.round(eased * 12) * u}px)`, opacity: 1 - eased }));
  const handle = animate(scope, pad, held(frames), { duration: DURATION.cinemaRecede, delay, fill: 'forwards' });
  // The same physical pad holds the score next; no hidden fill may survive.
  onEnd(scope, () => handle.animation?.cancel());
}

function settleCompletion(scope: Scope, scene: Scene | null): void {
  onEnd(scope, () => {
    scene?.finish();
    scene?.settleCompletion();
  });
}

export interface CompletionOptions {
  /** A strong round: the ship salutes before the farewell, and the hand-off waits for it. */
  readonly salute?: boolean;
}

/** One farewell after the whole round, with the ship's salute first after a strong one. */
export function playCompletion(stage: Stage, { salute = false }: CompletionOptions = {}): Promise<void> {
  const scope = openScope('completion');
  const { pad, scene } = stage;

  if (prefersReducedMotion()) {
    // Three stills: the farewell, the empty site, then the results.
    scene?.settleFarewell();
    const handle = animate(scope, pad, [{ opacity: 1 }, { opacity: 0 }], { duration: REDUCED.PROMPT_OUT, fill: 'forwards' }, { force: true });
    onEnd(scope, () => handle.animation?.cancel());
    settleCompletion(scope, scene);
    after(scope, REDUCED.COMPLETION / 2, () => scene?.settleEmptySite());
    return done(scope, REDUCED.COMPLETION);
  }
  const T = salute ? COMPLETION_SALUTE : COMPLETION;
  scene?.complete(0, salute);
  // The glass goes first: two flickers, and the screen files out before the casing lowers.
  const screen = q(pad, '[data-screen]');
  animate(scope, screen, held([{ opacity: 0.4 }, { opacity: 1 }, { opacity: 0.4 }, { opacity: 1 }]), { duration: FRAME * 3, delay: T.lowerPad - FRAME * 4, fill: 'none' });
  fileOut(scope, stage, T.lowerPad);
  recedePad(scope, pad, T.lowerPad + DURATION.fileOut);
  closeMattes(scope, T.liftOff);
  settleCompletion(scope, scene);
  return done(scope, T.handoff);
}

/** The letterbox draws in as the pad lowers, and opens a step wider as the ship lifts off. */
function closeMattes(scope: Scope, liftOff: number): void {
  const u = unitOf();
  for (const [edge, dir] of [['top', -1], ['bottom', 1]] as const) {
    const matte = q(document, `[data-matte="${edge}"]`);
    const height = matte?.offsetHeight ?? 0;
    const shy = Math.round((height * 0.3) / u) * u * dir;
    const n = 6;
    const close = Array.from({ length: n + 1 }, (_, i) => ({ transform: `translateY(${Math.round(((height * dir - shy) * (n - i)) / n / u) * u + shy}px)` }));
    animate(scope, matte, held(close), { duration: FRAME * n, fill: 'forwards' });
    animate(scope, matte, held([{ transform: `translateY(${shy}px)` }, { transform: 'none' }]), { duration: FRAME * 2, delay: liftOff, fill: 'forwards' });
  }
}

/** Each individual prompt simply files its answer and hands over to its card. */
export function playPromptOut(stage: Stage): Promise<void> {
  const scope = openScope('ending');
  fileOut(scope, stage, PROMPT_OUT.dim);
  return done(scope, prefersReducedMotion() ? REDUCED.PROMPT_OUT : PROMPT_OUT.done);
}

/** The result panel arriving on the glass. */
export function playHandoff(stage: Stage, status: Exclude<GameStatus, 'playing'>): Scope {
  const scope = openScope('handoff');
  const result = q(stage.pad, '[data-result]');
  if (!result) return scope;
  if (prefersReducedMotion()) {
    fadeIn(scope, result, REDUCED.HANDOFF);
    void done(scope, REDUCED.HANDOFF);
    return scope;
  }
  const u = unitOf();
  const T = HANDOFF;
  const stagger = status === 'won' ? T.rowStagger : T.rowStaggerSlow;
  animate(scope, result, held([4, 3, 2, 1, 0].map((k) => ({ transform: `translateY(${k * 2 * u}px)`, opacity: k === 4 ? 0 : 1 }))), {
    duration: FRAME * 5,
    delay: T.compact,
  });
  qa(result, '[data-result-row]').forEach((el, i) => {
    const at = T.rows + i * stagger;
    holdBack(scope, el, at);
    typeIn(scope, q(el, '[data-result-value]'), at + (T.values - T.rows));
    slam(scope, q(el, 'canvas'), at + FRAME * 2);
  });
  const outcome = q(result, '[data-outcome-stamp]');
  if (status === 'won') holdBack(scope, outcome, T.compact);
  else slam(scope, outcome, T.rows + 5 * stagger + FRAME * 2);
  return scope;
}

/**
 * A new screen is on the glass: the casing grows or shrinks to it from
 * `from` (its last height, CSS px), a few units a frame, rather than jumping.
 */
export function playResize(pad: HTMLElement, from: number): void {
  // Any resize still running ends first, so the target below is the casing's real height.
  const scope = openScope('casing');
  const to = pad.offsetHeight;
  const u = unitOf();
  if (prefersReducedMotion() || Math.abs(to - from) < u) return;
  const n = frameCount(DURATION.resize);
  const frames = stepOut(n).map((t) => ({ height: `${Math.round((from + (to - from) * t) / u) * u}px` }));
  frames[n] = { height: `${to}px` };
  // The glass may be briefly shorter than its screen: no scrollbar for a frame or two.
  pad.dataset.resizing = '';
  onEnd(scope, () => delete pad.dataset.resizing);
  const handle = animate(scope, pad, held(frames), { duration: DURATION.resize, fill: 'none' });
  void handle.finished.then(() => scope.finishAll());
}

/* ------------------------------------------------------------- the round */

/** Slides in from the right a step at a time, as the slots do on arrival. */
function slideIn(scope: Scope, el: Element | null, delay: number, u: number): void {
  const frames = [6, 4, 2, 1, 0].map((k) => ({ transform: `translateX(${k * 8 * u}px)`, opacity: k === 6 ? 0 : 1 }));
  animate(scope, el, held(frames), { duration: FRAME * 5, delay });
}

/** A prompt printing onto the pad. Resolves when it is live and the clock should start. */
export function playPromptIn(stage: Stage, opts: { phase?: LightPhase } = {}): Promise<void> {
  const scope = openScope('intro');
  const { pad, scene } = stage;
  scene?.calm();
  // The evening turns with the question: three held steps, or one cut under reduced motion.
  const turn = opts.phase && scene && opts.phase !== scene.phase ? opts.phase : null;
  if (prefersReducedMotion()) {
    if (turn) scene?.setPhase(turn, { cut: true });
    fadeIn(scope, q(pad, '[data-glass]'), REDUCED.PROMPT_IN);
    return done(scope, REDUCED.PROMPT_IN);
  }
  const u = unitOf();
  const T = PROMPT_IN;
  if (turn) scene?.setPhase(turn, { delay: T.question });
  typeIn(scope, q(pad, '[data-question] h2'), T.question);
  holdBack(scope, q(pad, '[data-question] p'), T.body);
  qa(pad, '[data-slot]').forEach((el, i) => slideIn(scope, el, T.body + i * T.slotStagger, u));
  const estimate = q(pad, '[data-estimate]');
  if (estimate) {
    qa(estimate, ':scope > :not([data-question])').forEach((el, i) => slideIn(scope, el, T.body + i * T.slotStagger, u));
  }
  // The dock powers up in order: the lamps, the field, its key, the line beneath.
  const field = q(pad, '[data-field]')?.parentElement ?? null;
  const parts = [q(pad, '[data-strikes]'), field, q(pad, '[data-submit]'), q(pad, '[data-hint]')];
  parts.forEach((el, i) => holdBack(scope, el, T.dock + i * T.dockStagger));
  holdBack(scope, q(pad, '[data-rank-skip]'), T.dock + 3 * T.dockStagger);
  ringPulse(scope, field, token('--phos'), T.dock + T.dockStagger, FRAME * 4);
  scene?.react('glance', T.question);
  return done(scope, T.done);
}

/** One beat of a prompt's last seconds: the pad jolts, the strip's lamp warns, and the surveyor looks up at three. */
export function playClockBeat(pad: HTMLElement, scene: Scene | null, seconds: number): void {
  if (prefersReducedMotion()) return;
  const scope = openScope('clock');
  const u = unitOf();
  animate(scope, pad, held([{ transform: `translateY(${u}px)` }, { transform: 'none' }]), { duration: FRAME * 2, fill: 'none' });
  const warn = { backgroundColor: token('--warn'), '--ring': token('--warn-glow') } as Keyframe;
  animate(scope, q(pad, '[data-pad-lamp="clock"]'), [warn, warn], { duration: CLOCK.urgentLamp, easing: EASE.step, fill: 'none' });
  if (seconds === 3) scene?.react('glance');
}

/** The clock ran out on a rank prompt: the pad freezes as it is. */
export function playTimeUp(stage: Stage): Promise<void> {
  const scope = openScope('ending');
  const { pad } = stage;
  const clock = q(document, '[data-clock]');
  const rows = qa(pad, '[data-slot]');
  if (prefersReducedMotion()) {
    // The screen, not the glass: the glass outlives this prompt and must not stay dimmed under the score.
    animate(scope, q(pad, '[data-screen]'), [{ opacity: 1 }, { opacity: 0.6 }], { duration: REDUCED.TIME_UP, fill: 'forwards' }, { force: true });
    return done(scope, REDUCED.TIME_UP);
  }
  const u = unitOf();
  const warn = token('--warn');
  const bright = token('--ink-bright');
  animate(scope, clock, held([warn, bright, warn, bright, warn].map((color) => ({ color }))), {
    duration: FRAME * 8,
    delay: TIME_UP.flash,
    fill: 'none',
  });
  jolt(scope, q(pad, '[data-glass]'), 'stumble', TIME_UP.freeze, u);
  rows.forEach((el) => {
    const locked = el.querySelector('[data-slot-name]');
    if (!locked) animate(scope, el, held([{ opacity: 1 }, { opacity: 0.35 }]), { duration: FRAME * 2, delay: TIME_UP.dim, fill: 'forwards' });
  });
  stage.scene?.react('glance', TIME_UP.freeze);
  stage.scene?.dimStars(true);
  fileOut(scope, stage, TIME_UP.fileOut);
  return done(scope, TIME_UP.done);
}

export interface EstimateOptions {
  /** The cheer or groan the estimate earned, played from the answer's tag once it lands. */
  readonly flourish?: Flourish | null;
  /** The value at slider position `t` (0-1) as the tag prints it while it rolls. Without it the tag shows the answer the whole way. */
  readonly count?: ((t: number) => string) | null;
}

/**
 * An estimate locks in: the readout stamps down and the slider's thumb
 * flashes. Then the truth rolls out along the slider and lands green when the
 * estimate was near, red when it was far.
 */
export function playEstimate(stage: Stage, { flourish = null, count = null }: EstimateOptions = {}): Promise<void> {
  const scope = openScope('ending');
  const { pad } = stage;
  const readout = q(pad, '[data-estimate-readout]');
  const pin = q(pad, '[data-slider-pin]');
  const tag = q(pad, '[data-slider-tag]');
  // A short screen scrolls the glass: the answer lands at the bottom of it.
  const screen = q(pad, '[data-screen]');
  if (screen) screen.scrollTop = screen.scrollHeight;
  if (prefersReducedMotion()) {
    for (const el of [readout, pin, tag, q(pad, '[data-slider-trail]')]) fadeIn(scope, el, REDUCED.ESTIMATE);
    return done(scope, REDUCED.ESTIMATE);
  }
  const u = unitOf();
  const E = ESTIMATE;
  // The flourish finds the tag where it rests, before the roll moves it back to the thumb.
  const end = flourish ? playFlourish(scope, stage, flourish, tag ?? readout, E.flourish) + FLOURISH_REST : 0;
  slam(scope, readout, E.stamp);
  pressSubmit(scope, stage, E.stamp, u);
  const thumb = q(pad, '[data-slider-thumb]');
  const phos = token('--phos');
  const lit = token('--ink-bright');
  animate(scope, thumb, held([lit, phos, lit, phos].map((backgroundColor) => ({ backgroundColor }))), {
    duration: FRAME * 6,
    delay: E.lock,
    fill: 'none',
  });
  // The thumb winds up before the pin leaves it, in whole units of height. It keeps its own position.
  const placed = thumb?.style.transform ?? '';
  animate(scope, thumb, held([16, 15, 14, 14, 16, 17, 16].map((height) => ({ transform: `${placed} scaleY(${height / 16})` }))), {
    duration: E.launch - E.lock,
    delay: E.lock,
    fill: 'none',
  });
  jolt(scope, q(pad, '[data-glass]'), 'stamp', E.stamp + FRAME * 3, u);
  countBank(scope, pad, E.total);
  const rest = rollAnswer(scope, stage, count, u);
  const near = pin ? pin.dataset.sliderPin === 'near' : flourish?.mood !== 'miss';
  if (near) {
    animate(scope, tag, held([{ transform: 'scale(1.25)' }, { transform: 'scale(0.94)' }, { transform: 'none' }]), {
      duration: FRAME * 3,
      delay: E.land,
      fill: 'none',
    });
    stage.scene?.react('nod', pin ? E.land : E.stamp);
  } else if (rest !== null) {
    animate(scope, pin, held([u, -u, u, 0].map((dx) => ({ transform: `translateX(${rest + dx}px)` }))), {
      duration: FRAME * 4,
      delay: E.land,
      fill: 'none',
    });
    jolt(scope, q(pad, '[data-glass]'), 'drop', E.land, u);
  }
  const out = Math.max(E.fileOut, end);
  fileOut(scope, stage, out);
  return done(scope, out + (E.done - E.fileOut));
}

/**
 * The answer rolls out along the slider. Its pin lifts off the thumb and
 * slides to the truth, slowing as it arrives, with the trail lit behind it
 * and its tag counting the values it passes. All of it stays neutral until
 * it lands, then flashes into the colour React drew it in. The end (or a
 * fast-forward) restores exactly the rendered tag. Returns where the pin
 * rests, from the slider's left edge, or null when there is no pin.
 */
function rollAnswer(scope: Scope, stage: Stage, count: ((t: number) => string) | null, u: number): number | null {
  const { pad } = stage;
  const slider = q(pad, '[data-slider]');
  const thumb = q(pad, '[data-slider-thumb]');
  const pin = q(pad, '[data-slider-pin]');
  const tag = q(pad, '[data-slider-tag]');
  if (!slider || !thumb || !pin) return null;
  const E = ESTIMATE;
  const origin = slider.getBoundingClientRect().left;
  const start = thumb.getBoundingClientRect().left - origin;
  const rest = pin.getBoundingClientRect().left - origin;
  const span = slider.clientWidth;
  const travel = span - pin.offsetWidth;
  const n = frameCount(DURATION.reveal);
  // Decelerating hard, like a die rolling to a stop, every frame on a whole unit.
  const xs = stepOut(n, CURVE.roll).map((t) => Math.round((start + (rest - start) * t) / u) * u);
  const roll = { duration: DURATION.reveal, delay: E.launch };

  // Neutral while it rolls, so nothing tells before it lands.
  const neutral = {
    '--verdict': token('--ink'),
    '--verdict-hi': token('--ink-bright'),
    '--verdict-lo': token('--ink-faint'),
    '--verdict-soft': token('--ink-dim'),
    '--verdict-glow': 'transparent',
  } as Keyframe;
  animate(scope, slider, held([neutral, neutral]), { duration: E.land, fill: 'none' });
  const near = pin.dataset.sliderPin === 'near';
  const on = token(near ? '--ok' : '--warn');
  const hi = token(near ? '--ok-hi' : '--warn-hi');
  const soft = token(near ? '--ok-soft' : '--warn-soft');
  const flash = [hi, on, hi, on, on].map((v, i) => ({ '--verdict': v, '--verdict-soft': i % 2 ? soft : on }) as Keyframe);
  animate(scope, slider, held(flash), { duration: FRAME * 4, delay: E.land, fill: 'none' });
  // The track flashes for a frame where it lands.
  const box = slider.getBoundingClientRect();
  const mark = document.createElement('div');
  mark.className = 'fx-box';
  Object.assign(mark.style, { left: `${box.left + rest + u * 2}px`, top: `${box.top + u * 9}px`, width: `${u * 2}px`, height: `${u * 6}px`, background: token('--ink-bright'), opacity: '0' });
  stage.fx.append(mark);
  onEnd(scope, () => mark.remove());
  animate(scope, mark, [{ opacity: 1 }, { opacity: 1 }], { duration: FRAME, delay: E.land, easing: EASE.step, fill: 'none' });

  holdBack(scope, pin, E.launch);
  animate(scope, pin, held(xs.map((x) => ({ transform: `translateX(${x}px)` }))), roll);

  const trail = q(pad, '[data-slider-trail]');
  const clip = (x: number) => (rest > start ? `inset(0 ${Math.abs(rest - x)}px 0 0)` : `inset(0 0 0 ${Math.abs(rest - x)}px)`);
  animate(scope, trail, held(xs.map((x) => ({ clipPath: clip(x) }))), roll);

  if (!tag) return rest;
  const text = [...tag.childNodes].find((node): node is Text => node instanceof Text);
  const final = text?.data ?? '';
  const labels = xs.map((x, i) => (text && count && travel > 0 && i < n ? count(x / travel) : final));
  // Each label's own width, so the tag stays centred under the pin and inside the track at every frame.
  const widths = labels.map((label) => {
    if (text) text.data = label;
    return tag.offsetWidth;
  });
  const settled = parseFloat(tag.style.left) || 0;
  const half = pin.offsetWidth / 2;
  const place = (x: number, w: number) => Math.round(Math.max(0, Math.min(x + half - w / 2, span - w)) / u) * u - settled;
  holdBack(scope, tag, E.launch);
  animate(scope, tag, held(xs.map((x, i) => ({ transform: `translateX(${place(x, widths[i] ?? 0)}px)` }))), roll);
  if (!text) return rest;
  const land = () => {
    text.data = final;
  };
  // Hidden until its beat, so it can start from the guess now.
  text.data = labels[0] ?? final;
  for (let i = 1; i < n; i++) after(scope, E.launch + i * FRAME, () => (text.data = labels[i] ?? final));
  after(scope, E.land, land);
  onEnd(scope, land);
  return rest;
}

/** The strip's bank climbs to the new total. The phase change after this ending unmounts what it leaves. */
function countBank(scope: Scope, pad: HTMLElement, delay: number): void {
  const el = q(pad, '[data-pad-total]');
  const digits = el?.firstChild;
  if (!(digits instanceof Text)) return;
  const from = Number(digits.data.replace(/,/g, ''));
  const to = Number(el?.dataset.totalTo);
  if (!(to > from)) return;
  const frames = 6;
  for (let i = 1; i <= frames; i++) {
    after(scope, delay + i * FRAME, () => (digits.data = Math.round(from + ((to - from) * i) / frames).toLocaleString('en-US')));
  }
}

/**
 * Rolls a printed number up to the value React rendered, a frame at a time,
 * slowing into the last few. Only the digits' text node changes, its box is
 * held at the final width so nothing beside it shuffles, and the end (or a
 * fast-forward) always restores exactly the rendered text.
 */
function countUp(scope: Scope, el: HTMLElement | null, delay: number): void {
  const digits = el && [...el.childNodes].reverse().find((n): n is Text => n instanceof Text && /\d/.test(n.data));
  if (!el || !digits) return;
  const final = digits.data;
  const figure = /\d[\d,]*/;
  const value = Number(final.match(figure)?.[0].replace(/,/g, ''));
  if (!Number.isSafeInteger(value) || value <= 0) return;
  const { minWidth, textAlign } = el.style;
  el.style.minWidth = `${el.getBoundingClientRect().width}px`;
  el.style.textAlign = 'right';
  const n = frameCount(DURATION.count);
  const curve = stepOut(n, CURVE.roll);
  const print = (i: number) => {
    digits.data = final.replace(figure, Math.round(value * (curve[i] ?? 1)).toLocaleString('en-US'));
  };
  const land = () => {
    digits.data = final;
    el.style.minWidth = minWidth;
    el.style.textAlign = textAlign;
  };
  // Hidden until its beat, so it can start from zero now.
  print(0);
  for (let i = 1; i < n; i++) after(scope, delay + i * FRAME, () => print(i));
  after(scope, delay + n * FRAME, land);
  onEnd(scope, land);
}

interface Roll {
  /** The cells the digits ride in while they roll, for the fanfare to light. */
  readonly cells: HTMLElement[];
  /** When the last digit has landed. */
  readonly landed: number;
}

/**
 * Rolls a score in like an odometer: every digit spins in place, then they
 * drop into place left to right. The digits ride in cells held at their final
 * widths while React's own text node stands empty beside them; the end (or a
 * fast-forward) always restores exactly the rendered text.
 */
function rollDigits(scope: Scope, el: HTMLElement | null, at: number, u: number, hi: string): Roll | null {
  const digits = el && [...el.childNodes].reverse().find((n): n is Text => n instanceof Text && /\d/.test(n.data));
  if (!el || !digits) return null;
  const final = digits.data;
  if (!(Number(final.replace(/\D/g, '')) > 0)) return null;
  const cells = [...final].map((ch) => {
    const cell = document.createElement('span');
    cell.textContent = ch;
    cell.style.display = 'inline-block';
    cell.style.textAlign = 'center';
    return cell;
  });
  digits.after(...cells);
  for (const cell of cells) cell.style.minWidth = `${cell.getBoundingClientRect().width}px`;
  digits.data = '';
  const land = () => {
    cells.forEach((cell) => cell.remove());
    digits.data = final;
  };
  onEnd(scope, land);

  const spinning = cells.flatMap((cell, i) => (/\d/.test(final[i] ?? '') ? [{ cell, digit: Number(final[i]) }] : []));
  const lockAt = (k: number) => at + JACKPOT.lock + k * JACKPOT.lockStagger;
  const last = lockAt(spinning.length - 1);
  for (let f = 0; at + JACKPOT.spin + f * FRAME < last; f++) {
    const t = at + JACKPOT.spin + f * FRAME;
    after(scope, t, () =>
      spinning.forEach(({ cell, digit }, k) => {
        if (t < lockAt(k)) cell.textContent = String((digit + f + k * 3 + 1) % 10);
      }),
    );
  }
  spinning.forEach(({ cell, digit }, k) => {
    after(scope, lockAt(k), () => (cell.textContent = String(digit)));
    animate(scope, cell, held([{ transform: `translateY(${-u * 3}px)`, color: hi }, { transform: `translateY(${u}px)`, color: hi }, { transform: 'none' }]), {
      duration: FRAME * 3,
      delay: lockAt(k),
      fill: 'none',
    });
  });
  return { cells, landed: last + FRAME * 2 };
}

/** A bright stripe crosses the lit part of the score's bar. */
function shineBar(scope: Scope, stage: Stage, delay: number, u: number): void {
  const progress = q(stage.pad, '[data-score-progress]');
  const bar = progress?.parentElement?.getBoundingClientRect();
  const lit = bar ? bar.width * Number(progress?.style.transform.match(/scaleX\(([\d.]+)\)/)?.[1] ?? 1) : 0;
  if (!bar || lit <= u * 2) return;
  const stripe = document.createElement('div');
  stripe.className = 'fx-box';
  Object.assign(stripe.style, { left: `${bar.left}px`, top: `${bar.top}px`, width: `${u * 2}px`, height: `${bar.height}px`, background: token('--ink-bright'), opacity: '0' });
  stage.fx.append(stripe);
  onEnd(scope, () => stripe.remove());
  const n = 6;
  const frames = Array.from({ length: n + 1 }, (_, i) => ({
    transform: `translateX(${Math.round(((lit - u * 2) * i) / n / u) * u}px)`,
    opacity: i < n ? 1 : 0,
  }));
  animate(scope, stripe, held(frames), { duration: FRAME * n, delay, fill: 'forwards' });
}

/**
 * A close or perfect score, from its last digit landing: the badge slams down
 * and a shine crosses the points, then the bar. A perfect score also flashes
 * and jolts the pad, and the surveyor cheers. Returns its end.
 */
function playFanfare(scope: Scope, stage: Stage, kind: 'max' | 'close', roll: Roll, u: number): number {
  const F = FANFARE;
  const t0 = roll.landed;
  const { pad, scene } = stage;
  slam(scope, q(pad, '[data-score-badge]'), t0 + F.badge);

  const bright = token('--ink-bright');
  roll.cells.forEach((cell, i) =>
    animate(scope, cell, [{ color: bright }, { color: bright }], { duration: FRAME * 2, delay: t0 + F.shine + i * FRAME, easing: EASE.step, fill: 'none' }),
  );
  shineBar(scope, stage, t0 + F.shine + roll.cells.length * FRAME, u);

  if (kind === 'max') {
    const top = token('--rare');
    animate(scope, q(pad, '[data-score-amount]'), held([bright, top, bright, top, bright, top].map((color) => ({ color }))), {
      duration: FRAME * 6,
      delay: t0 + F.flash,
      fill: 'none',
    });
    jolt(scope, q(pad, '[data-glass]'), 'drop', t0 + F.flash, u);
    lightBand(scope, pad, '--tl', token('--pad-hi-3'), t0 + F.flash);
    scene?.react('celebrate', t0 + F.cheer);
    scene?.flareStars(t0 + F.cheer);
  } else {
    scene?.react('nod', t0 + F.badge);
  }
  return t0 + F.done;
}

/** A score card arriving on the glass. `roll` makes its points an odometer rather than a count. */
function revealScore(scope: Scope, root: ParentNode, at: number, roll = false): Roll | null {
  const amount = q(root, '[data-score-amount]');
  const u = unitOf();
  const rolled = roll ? rollDigits(scope, amount, at, u, token(q(root, '[data-score-tier="max"], [data-results-tier="rare"]') ? '--rare-hi' : '--ok-hi')) : null;
  if (!roll) countUp(scope, amount, at);
  animate(scope, amount, held([
    { transform: `translateY(${u * 5}px)`, opacity: 0 },
    { transform: `translateY(${-u * 2}px)`, opacity: 1 },
    { transform: `translateY(${u}px)`, opacity: 1 },
    { transform: 'translateY(0)', opacity: 1 },
  ]), { duration: DURATION.slam * 2, delay: at });
  animate(scope, amount, [{ color: token('--phos-hi') }, { color: getComputedStyle(amount ?? document.documentElement).color }], {
    duration: DURATION.slam * 2,
    delay: at,
    easing: stepsOver(DURATION.slam * 2),
    fill: 'none',
  });
  // The bar grows from what the round had before this score, its lit end on a whole unit every frame.
  const progress = q(root, '[data-score-progress]');
  const to = Number(progress?.style.transform.match(/scaleX\(([\d.]+)\)/)?.[1] ?? 1);
  const from = Math.min(to, Number(progress?.dataset.scoreFrom ?? 0) || 0);
  const width = progress?.parentElement?.clientWidth ?? 0;
  const n = frameCount(DURATION.scoreFill);
  const fill: Keyframe[] = stepOut(n).map((t) => {
    const s = from + (to - from) * t;
    return { transform: `scaleX(${width ? Math.round((s * width) / u) * u / width : s})` };
  });
  fill[n] = { transform: `scaleX(${to})` };
  // It waits for the digits: the last one lands, the glass takes the contact, and only then the light fills.
  animate(scope, progress, held(fill), { duration: DURATION.scoreFill, delay: rolled?.landed ?? at + DURATION.slam });
  if (rolled) {
    jolt(scope, q(root, '[data-glass]'), 'stamp', rolled.landed - FRAME, u);
    const bright = { color: token('--ink-bright') };
    animate(scope, rolled.cells.at(-1), [bright, bright], { duration: FRAME, delay: rolled.landed - FRAME, easing: EASE.step, fill: 'none' });
  }
  return rolled;
}

/** The score appears only once the ending has given the world its last beat. */
export function playScore(stage: Stage): Promise<void> {
  const scope = openScope('handoff');
  const card = q(stage.pad, '[data-score]');
  if (prefersReducedMotion()) {
    fadeIn(scope, card, REDUCED.SCORE);
    return done(scope, REDUCED.SCORE);
  }
  const u = unitOf();
  const T = SCORE;
  animate(scope, card, held([4, 3, 2, 1, 0].map((k) => ({ transform: `translateY(${k * 2 * u}px)`, opacity: k === 4 ? 0 : 1 }))), {
    duration: FRAME * 5,
    delay: T.compact,
  });
  holdBack(scope, q(stage.pad, '[data-score-points]'), T.points);
  const roll = revealScore(scope, stage.pad, T.points, true);
  typeIn(scope, q(stage.pad, '[data-score-total]'), T.total);
  qa(stage.pad, '[data-score] [data-result-row]').forEach((el, i) => {
    holdBack(scope, el, T.rows + i * T.rowStagger);
  });
  slam(scope, q(stage.pad, '[data-score-stamp]'), T.rows - FRAME * 2);
  const fanfare = card?.dataset.fanfare;
  const end = roll && (fanfare === 'max' || fanfare === 'close') ? playFanfare(scope, stage, fanfare, roll, u) : 0;
  if (roll && !fanfare && card?.dataset.scoreTier === 'mid') stage.scene?.react('nod', roll.landed);
  return done(scope, Math.max(T.done, end));
}

/** The round results arriving. */
export function playResults(stage: Stage): Promise<void> {
  const scope = openScope('handoff');
  const results = q(stage.pad, '[data-results]');
  if (prefersReducedMotion()) {
    fadeIn(scope, results, REDUCED.RESULTS);
    return done(scope, REDUCED.RESULTS);
  }
  const u = unitOf();
  const T = RESULTS;
  // One by one the rows are filed, each printing its points as it lands.
  qa(stage.pad, '[data-results] [data-result-row]').forEach((el, i) => {
    const at = T.rows + i * T.rowStagger;
    slideIn(scope, el, at, u);
    typeIn(scope, q(el, '[data-result-value]'), at + FRAME * 3);
  });
  holdBack(scope, q(stage.pad, '[data-results-total]'), T.total);
  revealScore(scope, stage.pad, T.total, true);
  const chart = q(stage.pad, '[data-chart]');
  if (chart) {
    chart.dataset.held = '';
    const rise = () => {
      delete chart.dataset.held;
      chart.dataset.animate = '';
    };
    after(scope, T.chart, rise);
    onEnd(scope, () => delete chart.dataset.held);
  }
  slam(scope, q(stage.pad, '[data-results-stamp]'), T.stamp);
  stage.scene?.brighten(T.stamp, 0.6);
  stage.scene?.distantGlint(T.shine);
  if (results?.dataset.resultsTier === 'rare') shineBar(scope, stage, T.shine, u);
  return done(scope, T.done);
}

/** Which function stages each timeline. The motion test runs every one with motion reduced. */
export const SEQUENCES: Readonly<Record<SequenceName, (stage: Stage) => unknown>> = {
  ARRIVAL: (stage) => playArrival(stage, { onDone: () => undefined }),
  SELECT: (stage) => playSelect(stage, 2, 1),
  LOCK: (stage) => playLock(stage, { rank: 1, typed: 'Russia', name: 'Russia', next: 2 }),
  FULL_SCAN: (stage) => playFullScan(stage),
  MISS: (stage) => playMiss(stage, { typed: 'Peru', lamp: 0 }),
  MISPLACED: (stage) => playMisplaced(stage, { typed: 'Canada', lamp: 1, rank: 2, direction: 'lower' }),
  DUPLICATE: (stage) => playNudge(stage, 'duplicate'),
  COMPLETION: (stage) => playCompletion(stage),
  PROMPT_OUT: (stage) => playPromptOut(stage),
  ABANDON: (stage) => playPromptOut(stage),
  HANDOFF: (stage) => playHandoff(stage, 'won'),
  PROMPT_IN: (stage) => playPromptIn(stage),
  TIME_UP: (stage) => playTimeUp(stage),
  ESTIMATE: (stage) => playEstimate(stage),
  SCORE: (stage) => playScore(stage),
  RESULTS: (stage) => playResults(stage),
};
