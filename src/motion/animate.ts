/**
 * A thin runner over Element.animate. Every animation joins a scope, so it
 * can be fast-forwarded, and reduced motion skips it entirely: the element
 * simply shows its final (resting) state, which is what CSS already renders.
 *
 * Pixel motion is built from hand-placed keyframes held with steps(1): the
 * picture changes a frame at a time and every in-between position lands on
 * a whole unit.
 */
import { prefersReducedMotion } from './reducedMotion';
import type { Running, Scope } from './registry';
import { CURVE, EASE, FRAME } from './tokens';

export interface AnimateOptions {
  duration: number;
  delay?: number;
  easing?: string;
  /** Defaults to 'backwards': a delayed animation shows its first keyframe while it waits. */
  fill?: FillMode;
  iterations?: number;
  pseudoElement?: string;
}

export interface Handle extends Running {
  readonly animation: Animation | null;
  readonly finished: Promise<void>;
}

const NOOP: Handle = { animation: null, finished: Promise.resolve(), finish() {}, cancel() {} };

export function animate(
  scope: Scope,
  el: Element | null | undefined,
  keyframes: Keyframe[],
  { duration, delay = 0, easing = EASE.linear, fill = 'backwards', iterations = 1, pseudoElement }: AnimateOptions,
  { force = false }: { force?: boolean } = {},
): Handle {
  if (!el || (!force && prefersReducedMotion())) return NOOP;
  const animation = el.animate(keyframes, {
    duration,
    delay,
    easing,
    fill,
    iterations,
    ...(pseudoElement ? { pseudoElement } : {}),
  });
  const handle: Handle = {
    animation,
    finished: animation.finished.then(
      () => undefined,
      () => undefined,
    ),
    finish() {
      try {
        animation.finish();
      } catch {
        animation.cancel();
      }
    },
    cancel() {
      animation.cancel();
    },
  };
  scope.add(handle);
  void handle.finished.then(() => scope.remove(handle));
  return handle;
}

/** Keyframes evenly spaced in time, each held until the next (stepped). */
export function held(frames: Keyframe[]): Keyframe[] {
  const last = frames.length - 1;
  return frames.map((f, i) => ({ ...f, offset: last ? i / last : 1, easing: EASE.step }));
}

/** Frames needed to fill `ms` at the stepped frame rate. */
export function frameCount(ms: number): number {
  return Math.max(1, Math.round(ms / FRAME));
}

/** A CSS easing that changes the picture once a frame across `ms`. */
export function stepsOver(ms: number): string {
  return `steps(${frameCount(ms)}, end)`;
}

/** Progress 0-1 at each of the n + 1 held frames of a run, slowing into its end. */
export function stepOut(n: number, curve: number = CURVE.settle): number[] {
  return Array.from({ length: n + 1 }, (_, i) => 1 - (1 - i / n) ** curve);
}

/** Progress 0-1 at each of the n + 1 held frames of a run, gathering speed. */
export function stepIn(n: number, curve: number = CURVE.settle): number[] {
  return Array.from({ length: n + 1 }, (_, i) => (i / n) ** curve);
}

/** Progress 0-1 at each of the n + 1 held frames of a run, easing away and into rest. */
export function stepInOut(n: number): number[] {
  return Array.from({ length: n + 1 }, (_, i) => (i / n) * (i / n) * (3 - (2 * i) / n));
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * A stepped flight from `from` to `to` (CSS px, relative to the element's own
 * position) along an arc that peaks `lift` px above the straight line. Every
 * frame lands on a whole multiple of `unit`.
 */
export function arcKeyframes(from: Point, to: Point, lift: number, ms: number, unit: number, extra: Keyframe = {}): Keyframe[] {
  const n = frameCount(ms);
  const snap = (v: number) => Math.round(v / unit) * unit;
  const ease = stepOut(n); // decelerate into the slot
  const frames: Keyframe[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = from.x + (to.x - from.x) * (ease[i] ?? 1);
    const y = from.y + (to.y - from.y) * (ease[i] ?? 1) - Math.sin(Math.PI * t) * lift;
    frames.push({ transform: `translate(${snap(x)}px, ${snap(y)}px)`, ...extra });
  }
  return held(frames);
}

/** Reads a colour token from the root, resolved to rgb(), for keyframes that need a concrete value. */
export function token(name: string, el: Element = document.documentElement): string {
  return getComputedStyle(el).getPropertyValue(name).trim();
}

/** The current pixel unit in CSS px. */
export function unitOf(el: Element = document.documentElement): number {
  return parseFloat(getComputedStyle(el).getPropertyValue('--px')) || 2;
}
