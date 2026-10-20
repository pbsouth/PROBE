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
import type { GameStatus, Rank } from '../game/types';
import { animate, arcKeyframes, frameCount, held, token, unitOf } from './animate';
import { prefersReducedMotion } from './reducedMotion';
import { after, finishAll, onEnd, openScope, type Scope } from './registry';
import type { Scene } from './scene';
import {
  ABANDON,
  ARRIVAL,
  DUPLICATE,
  DURATION,
  EASE,
  ESTIMATE,
  FRAME,
  HANDOFF,
  LOCK,
  LOSS,
  MISPLACED,
  MISS,
  PROMPT_IN,
  REDUCED,
  RESULTS,
  SCORE,
  SELECT,
  TIME_UP,
  WIN,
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
  animate(scope, el, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], {
    duration: typeDuration(chars),
    delay,
    easing: `steps(${Math.min(chars, 36)}, end)`,
  });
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

/** A one-unit screen-space jolt. */
function shake(scope: Scope, el: Element | null, delay: number, u: number): void {
  animate(
    scope,
    el,
    held([{ transform: 'none' }, { transform: `translate(${u}px, ${u}px)` }, { transform: `translate(${-u}px, 0)` }, { transform: 'none' }]),
    { duration: FRAME * 3, delay, fill: 'none' },
  );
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
  // The empty field's placeholder would show through the letters as they leave.
  input.dataset.lifting = '';
  onEnd(scope, () => delete input.dataset.lifting);
  [...typed].forEach((ch, index) => {
    if (ch === ' ') return;
    const x = snap(left + (offsets[index] ?? 0) - scroll);
    const end = snap(left + (offsets[index + 1] ?? offsets[index] ?? 0) - scroll);
    // Do not conjure the offscreen part of a scrolled input over its casing.
    if (r.width > 0 && (end <= left || x >= right)) return;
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
  onEnd(scope, () => cells.forEach((c) => c.el.remove()));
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

  // The pad grows out of the alien's hands to where it rests.
  const hands = scene?.anchor('hands');
  const box = pad.getBoundingClientRect();
  const from = hands
    ? { x: hands.x - (box.left + box.width / 2), y: hands.y - (box.top + box.height / 2) }
    : { x: 0, y: box.height / 2 };
  const n = frameCount(A.padLanded - A.padGrow);
  const grow: Keyframe[] = [{ transform: `translate(${from.x}px, ${from.y}px) scale(0.04)`, opacity: 0 }];
  for (let i = 0; i <= n; i++) {
    const t = 1 - (1 - i / n) ** 2;
    const x = Math.round((from.x * (1 - t)) / u) * u;
    const y = Math.round((from.y * (1 - t)) / u) * u;
    const s = 0.04 + 0.96 * t;
    grow.push({ transform: `translate(${x}px, ${y}px) scale(${s.toFixed(3)})`, opacity: 1 });
  }
  animate(scope, pad, held(grow), { duration: A.padLanded - A.padGrow, delay: A.padGrow });

  // The glass warms up row by row from the top.
  const glass = q(pad, '[data-glass]');
  if (glass) {
    const g = glass.getBoundingClientRect();
    const cover = document.createElement('div');
    cover.className = 'fx-box';
    Object.assign(cover.style, {
      left: `${g.left}px`,
      top: `${g.top}px`,
      width: `${g.width}px`,
      height: `${g.height}px`,
      background: token('--screen-lo'),
      borderBottom: `${u}px solid ${token('--phos-soft')}`,
    });
    stage.fx.append(cover);
    onEnd(scope, () => cover.remove());
    const rows = Math.max(1, Math.round(g.height / (u * 4)));
    animate(scope, cover, [{ opacity: 0 }, { opacity: 1 }], { duration: A.powerOn, easing: EASE.step, fill: 'both' });
    animate(scope, cover, [{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(100% 0 0 0)' }], {
      duration: A.question - A.powerOn,
      delay: A.powerOn,
      easing: `steps(${rows}, end)`,
      fill: 'both',
    });
  }

  // The question prints; the qualifier follows it.
  const question = q(pad, '[data-question] h2');
  typeIn(scope, question, A.question);
  holdBack(scope, q(pad, '[data-question] p'), A.slots);

  // The five slots slide in from the right, one after another.
  qa(pad, '[data-slot]').forEach((el, i) => {
    const frames = [6, 4, 2, 1, 0].map((k) => ({ transform: `translateX(${k * 8 * u}px)`, opacity: k === 6 ? 0 : 1 }));
    animate(scope, el, held(frames), { duration: FRAME * 5, delay: A.slots + i * A.slotStagger });
  });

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
}

/** The right item in the right slot. */
export function playLock(stage: Stage, { rank, typed, name, next }: LockInput): Promise<void> {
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
  const cells = liftLetters(stage, scope, typed, u);
  const spots = nameEl ? landingSpots(nameEl, name, u) : [];
  const last = spots[spots.length - 1];
  // Every letter lands before the answer resolves, even at the 60-character
  // input limit. A longer word peels away faster rather than vanishing in air.
  const stagger = Math.min(
    DURATION.letterStagger,
    Math.floor((T.landed - T.lift - DURATION.flight - FRAME) / Math.max(1, cells.length - 1)),
  );
  cells.forEach((c, i) => {
    const spot = spots[c.index] ?? last ?? { x: c.x, y: c.y };
    const flight = arcKeyframes({ x: 0, y: 0 }, { x: spot.x - c.x, y: spot.y - c.y }, u * 10, DURATION.flight, u);
    animate(scope, c.el, flight, { duration: DURATION.flight, delay: T.lift + i * stagger, fill: 'forwards' });
    animate(scope, c.el, [{ opacity: 1 }, { opacity: 0 }], { duration: FRAME, delay: T.landed, easing: EASE.step, fill: 'forwards' });
  });

  holdBack(scope, nameEl, T.landed);
  if (r) {
    stage.scene?.beamAt('sweep', r.getBoundingClientRect(), T.beamOn, T.beamOff - T.beamOn);
    const fill = q(r, '[data-slot-fill]');
    animate(scope, fill, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], {
      duration: T.landed - T.sweep,
      delay: T.sweep,
      easing: 'steps(10, end)',
      pseudoElement: '::after',
    });
  }
  slam(scope, stamp, T.stamp);
  shake(scope, q(stage.pad, '[data-glass]'), T.stamp + FRAME * 3, u);
  if (cell) {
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
  stage.scene?.react('nod', T.nod);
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
  typeIn(scope, hint, T.stamp);
  return done(scope, T.done);
}

export interface StrikeInput {
  readonly typed: string;
  /** Which strike lamp goes out (0-2). */
  readonly lamp: number;
}

/** Not on the list. */
export function playMiss(stage: Stage, { typed, lamp }: StrikeInput): Promise<void> {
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
  const cells = liftLetters(stage, scope, typed, u);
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
    const vx = ((i * 37) % 7) - 3;
    const drop = Math.max(u, floor - c.y - u * 14);
    const frames: Keyframe[] = [];
    for (let f = 0; f <= n; f++) {
      const t = f / n;
      const x = Math.round((vx * t * 6 * u) / u) * u;
      const y = Math.round((-3 * u * t + drop * t * t) / u) * u;
      frames.push({ transform: `translate(${x}px, ${Math.min(y, drop)}px)`, opacity: t < 0.75 ? 1 : f % 2 ? 0 : 1 });
    }
    frames.push({ transform: `translate(0, ${drop}px)`, opacity: 0 });
    animate(scope, c.el, held(frames), { duration: DURATION.fall, delay: T.fall, fill: 'forwards' });
  });
  lampDies(scope, lampEl, T.lampFlicker);
  stage.scene?.lampOut(lamp, T.saucerLamp);
  stage.scene?.react('recoil', T.recoil);
  typeIn(scope, hint, T.hint);
  return done(scope, T.done);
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
  const color = token(kind === 'duplicate' ? '--ink-dim' : '--scan');
  animate(
    scope,
    field,
    held([{ '--ring': color }, { '--ring': 'transparent' }, { '--ring': color }, { '--ring': 'transparent' }] as Keyframe[]),
    { duration: DUPLICATE.done - FRAME * 2, delay: DUPLICATE.pulse, fill: 'none' },
  );
  if (kind === 'duplicate') stage.scene?.react('tilt', DUPLICATE.pulse);
  typeIn(scope, hint, DUPLICATE.pulse);
  return done(scope, DUPLICATE.done);
}

/** A hint with nothing else to say (no slot selected). */
export function playHint(stage: Stage): Promise<void> {
  const scope = openScope('pad');
  const hint = q(stage.pad, '[data-hint]');
  if (prefersReducedMotion()) fadeIn(scope, hint, REDUCED.DUPLICATE);
  else typeIn(scope, hint, 0);
  return done(scope, REDUCED.DUPLICATE);
}

export interface EndingOptions {
  /**
   * Whether a loss sends the saucer away. Inside a round it stays for the
   * next prompt; the departure is kept for a survey that ends the visit.
   */
  readonly depart?: boolean;
}

/** The closing sequence for a finished survey. Resolves when it is time for the result panel. */
export function playEnding(stage: Stage, status: Exclude<GameStatus, 'playing'>, { depart = true }: EndingOptions = {}): Promise<void> {
  const scope = openScope('ending');
  const { pad, scene } = stage;
  const rows = qa(pad, '[data-slot]');
  const glass = q(pad, '[data-glass]');

  if (prefersReducedMotion()) {
    const name = status === 'won' ? 'WIN' : status === 'lost' ? 'LOSS' : 'ABANDON';
    if (status === 'won') fadeIn(scope, q(pad, '[data-ending-stamp]'), REDUCED.WIN);
    else animate(scope, glass, [{ opacity: 1 }, { opacity: 0.4 }], { duration: REDUCED[name], fill: 'forwards' }, { force: true });
    if (status === 'lost' && depart) scene?.depart();
    return done(scope, REDUCED[name]);
  }
  const u = unitOf();

  if (status === 'won') {
    const glow = token('--ok-glow');
    [...rows].reverse().forEach((el, i) => {
      animate(scope, el, held([{ backgroundColor: 'transparent' }, { backgroundColor: glow }, { backgroundColor: glow }, { backgroundColor: 'transparent' }]), {
        duration: FRAME * 6,
        delay: WIN.rows + i * WIN.rowStagger,
        fill: 'none',
      });
    });
    scene?.win(pad.getBoundingClientRect());
    const bob = [0, -1, -2, -3, -2, -3, -2, -3, -2, -3, -2, -1, 0].map((k) => ({ transform: `translateY(${k * u}px)` }));
    animate(scope, pad, held(bob), { duration: WIN.handoff - WIN.beamWide, delay: WIN.beamWide, fill: 'none' });
    slam(scope, q(pad, '[data-ending-stamp]'), WIN.stamp);
    shake(scope, glass, WIN.stamp + FRAME * 3, u);
    return done(scope, WIN.handoff);
  }

  if (status === 'lost') {
    animate(scope, glass, held([1, 0.4, 1, 0.2, 0.8, 0.3, 1].map((opacity) => ({ opacity }))), {
      duration: LOSS.scanlines,
      delay: LOSS.flicker,
      fill: 'none',
    });
    if (glass) {
      const g = glass.getBoundingClientRect();
      const lines = document.createElement('div');
      lines.className = 'fx-box';
      Object.assign(lines.style, {
        left: `${g.left}px`,
        top: `${g.top}px`,
        width: `${g.width}px`,
        height: `${g.height}px`,
        backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${u * 2}px, ${token('--veil')} ${u * 2}px, ${token('--veil')} ${u * 3}px)`,
      });
      stage.fx.append(lines);
      onEnd(scope, () => lines.remove());
      const span = LOSS.handoff - LOSS.scanlines;
      animate(scope, lines, [{ backgroundPosition: '0 0' }, { backgroundPosition: `0 ${u * 30}px` }], {
        duration: span,
        delay: LOSS.scanlines,
        easing: 'steps(30, end)',
        fill: 'both',
      });
    }
    [...rows].reverse().forEach((el, i) => {
      animate(scope, el, held([{ opacity: 1 }, { opacity: 0.25 }]), { duration: FRAME * 2, delay: LOSS.rowsDark + i * LOSS.rowStagger, fill: 'forwards' });
    });
    if (depart) {
      scene?.depart(0);
      return done(scope, LOSS.handoff);
    }
    scene?.react('recoil', LOSS.rowsDark);
    return done(scope, LOSS.lowerPad + LOSS.rowsDark);
  }

  scene?.retrieve(0);
  [...rows].reverse().forEach((el, i) => {
    animate(scope, el, held([{ opacity: 1 }, { opacity: 0.25 }]), { duration: FRAME * 2, delay: ABANDON.rowsDark + i * ABANDON.rowStagger, fill: 'forwards' });
  });
  return done(scope, ABANDON.handoff);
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

/* ------------------------------------------------------------- the round */

/** Slides in from the right a step at a time, as the slots do on arrival. */
function slideIn(scope: Scope, el: Element | null, delay: number, u: number): void {
  const frames = [6, 4, 2, 1, 0].map((k) => ({ transform: `translateX(${k * 8 * u}px)`, opacity: k === 6 ? 0 : 1 }));
  animate(scope, el, held(frames), { duration: FRAME * 5, delay });
}

/** A prompt printing onto the pad. Resolves when it is live and the clock should start. */
export function playPromptIn(stage: Stage): Promise<void> {
  const scope = openScope('intro');
  const { pad, scene } = stage;
  scene?.calm();
  if (prefersReducedMotion()) {
    fadeIn(scope, q(pad, '[data-glass]'), REDUCED.PROMPT_IN);
    return done(scope, REDUCED.PROMPT_IN);
  }
  const u = unitOf();
  const T = PROMPT_IN;
  typeIn(scope, q(pad, '[data-question] h2'), T.question);
  holdBack(scope, q(pad, '[data-question] p'), T.body);
  qa(pad, '[data-slot]').forEach((el, i) => slideIn(scope, el, T.body + i * T.slotStagger, u));
  const estimate = q(pad, '[data-estimate]');
  if (estimate) {
    qa(estimate, ':scope > :not([data-question])').forEach((el, i) => slideIn(scope, el, T.body + i * T.slotStagger, u));
  }
  holdBack(scope, q(pad, '[data-dock]'), T.dock);
  return done(scope, T.done);
}

/** The clock ran out on a rank prompt: the pad freezes as it is. */
export function playTimeUp(stage: Stage): Promise<void> {
  const scope = openScope('ending');
  const { pad } = stage;
  const clock = q(document, '[data-clock]');
  const rows = qa(pad, '[data-slot]');
  if (prefersReducedMotion()) {
    animate(scope, q(pad, '[data-glass]'), [{ opacity: 1 }, { opacity: 0.6 }], { duration: REDUCED.TIME_UP, fill: 'forwards' }, { force: true });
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
  shake(scope, q(pad, '[data-glass]'), TIME_UP.freeze, u);
  rows.forEach((el) => {
    const locked = el.querySelector('[data-slot-name]');
    if (!locked) animate(scope, el, held([{ opacity: 1 }, { opacity: 0.35 }]), { duration: FRAME * 2, delay: TIME_UP.dim, fill: 'forwards' });
  });
  stage.scene?.react('glance', TIME_UP.freeze);
  return done(scope, TIME_UP.done);
}

/** An estimate locks in: the readout stamps down and the slider's thumb flashes. */
export function playEstimate(stage: Stage): Promise<void> {
  const scope = openScope('ending');
  const { pad } = stage;
  const readout = q(pad, '[data-estimate-readout]');
  if (prefersReducedMotion()) {
    fadeIn(scope, readout, REDUCED.ESTIMATE);
    return done(scope, REDUCED.ESTIMATE);
  }
  const u = unitOf();
  slam(scope, readout, ESTIMATE.stamp);
  const phos = token('--phos');
  const lit = token('--ink-bright');
  animate(scope, q(pad, '[data-slider-thumb]'), held([lit, phos, lit, phos].map((backgroundColor) => ({ backgroundColor }))), {
    duration: FRAME * 6,
    delay: ESTIMATE.lock,
    fill: 'none',
  });
  shake(scope, q(pad, '[data-glass]'), ESTIMATE.stamp + FRAME * 3, u);
  stage.scene?.react('nod', ESTIMATE.stamp);
  return done(scope, ESTIMATE.done);
}

/** A prompt's score card arriving on the glass. */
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
  typeIn(scope, q(stage.pad, '[data-score-points]'), T.points);
  typeIn(scope, q(stage.pad, '[data-score-total]'), T.total);
  qa(stage.pad, '[data-score] [data-result-row]').forEach((el, i) => {
    const at = T.rows + i * T.rowStagger;
    holdBack(scope, el, at);
    slam(scope, q(el, 'canvas'), at + FRAME * 2);
  });
  const drop = (el: Element | null, at: number) =>
    animate(scope, el, held([-6, -4, -2, 0].map((k) => ({ transform: `translateY(${k * u}px)`, opacity: k === -6 ? 0 : 1 }))), {
      duration: FRAME * 4,
      delay: at,
    });
  drop(q(stage.pad, '[data-marker-truth]'), T.rows);
  drop(q(stage.pad, '[data-marker-yours]'), T.yours);
  return done(scope, T.done);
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
  qa(stage.pad, '[data-results] [data-result-row]').forEach((el, i) => slideIn(scope, el, RESULTS.rows + i * RESULTS.rowStagger, u));
  typeIn(scope, q(stage.pad, '[data-results-total]'), RESULTS.total);
  holdBack(scope, results && q(results, 'ul'), RESULTS.summary);
  return done(scope, RESULTS.done);
}

/** Which function stages each timeline. The motion test runs every one with motion reduced. */
export const SEQUENCES: Readonly<Record<SequenceName, (stage: Stage) => unknown>> = {
  ARRIVAL: (stage) => playArrival(stage, { onDone: () => undefined }),
  SELECT: (stage) => playSelect(stage, 2, 1),
  LOCK: (stage) => playLock(stage, { rank: 1, typed: 'Russia', name: 'Russia', next: 2 }),
  MISS: (stage) => playMiss(stage, { typed: 'Peru', lamp: 0 }),
  MISPLACED: (stage) => playMisplaced(stage, { typed: 'Canada', lamp: 1, rank: 2, direction: 'lower' }),
  DUPLICATE: (stage) => playNudge(stage, 'duplicate'),
  WIN: (stage) => playEnding(stage, 'won'),
  LOSS: (stage) => playEnding(stage, 'lost'),
  ABANDON: (stage) => playEnding(stage, 'abandoned'),
  HANDOFF: (stage) => playHandoff(stage, 'won'),
  PROMPT_IN: (stage) => playPromptIn(stage),
  TIME_UP: (stage) => playTimeUp(stage),
  ESTIMATE: (stage) => playEstimate(stage),
  SCORE: (stage) => playScore(stage),
  RESULTS: (stage) => playResults(stage),
};
