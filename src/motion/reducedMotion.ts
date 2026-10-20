/** The player's reduced-motion preference, readable anywhere and observable from React. */
import { useSyncExternalStore } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';

function media(): MediaQueryList | null {
  return typeof matchMedia === 'function' ? matchMedia(QUERY) : null;
}

let override: boolean | null = null;

/** True when motion should be reduced to plain fades. */
export function prefersReducedMotion(): boolean {
  return override ?? media()?.matches ?? false;
}

/** For tests and the dev kit: force the preference, or pass null to follow the system again. */
export function setReducedMotionOverride(value: boolean | null): void {
  override = value;
}

function subscribe(onChange: () => void): () => void {
  const m = media();
  m?.addEventListener('change', onChange);
  return () => m?.removeEventListener('change', onChange);
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
}
