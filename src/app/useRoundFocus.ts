import { useEffect, useRef, type RefObject } from 'react';
import type { Dialog, Phase } from './reducer';

export interface RoundFocusRefs {
  readonly app: RefObject<HTMLElement>;
  readonly pad: RefObject<HTMLElement>;
  readonly input: RefObject<HTMLElement>;
}

/**
 * Focus follows the round: Begin, the field when a prompt goes live, the one key on a card.
 * Only a new prompt or report moves it. A dialog restores its own focus when it closes; when the
 * screen changed under it (the clock does not stop for a dialog), focus then moves to the new screen.
 */
export function useRoundFocus(
  { phase, index, dialog }: { phase: Phase; index: number; dialog: Dialog | null },
  { app, pad, input }: RoundFocusRefs,
): void {
  const focusedScreen = useRef<string | null>(null);

  useEffect(() => {
    const screen = `${phase}:${index}`;
    if (!pad.current || dialog || focusedScreen.current === screen) return;
    focusedScreen.current = screen;
    if (phase === 'ready') pad.current.querySelector<HTMLElement>('[data-begin]')?.focus();
    if (phase === 'prompt') input.current?.focus();
    if (phase === 'score') pad.current.querySelector<HTMLElement>('[data-continue]')?.focus();
    if (phase === 'results') pad.current.querySelector<HTMLElement>('[data-share]')?.focus({ preventScroll: true });
    if (phase === 'finish') app.current?.querySelector<HTMLElement>('[data-ending-skip]')?.focus({ preventScroll: true });
  }, [phase, index, dialog, app, pad, input]);
}
