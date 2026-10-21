/**
 * Phones: while the on-screen keyboard is up, the app shrinks to the part of
 * the screen the keyboard leaves, so the prompt stays in view above the field
 * instead of scrolling off the top (iOS pans the page to show a focused
 * field). Sets data-keyboard, --vvh and --vvt on <html>; the compact layout
 * itself lives in CSS.
 */
import { useEffect } from 'react';

/** The keyboard counts as up once the visible height drops below this share of the full height. */
export const KEYBOARD_SHARE = 0.8;

export interface ViewportReading {
  /** A text field has focus. */
  readonly editing: boolean;
  /** The visible viewport's height now. */
  readonly visible: number;
  /** Its height with nothing focused: the whole screen the app had. */
  readonly full: number;
}

export function keyboardOpen({ editing, visible, full }: ViewportReading): boolean {
  return editing && full > 0 && visible > 0 && visible < full * KEYBOARD_SHARE;
}

/** Fields that bring up the on-screen keyboard. */
export function isTextEntry(el: Element | null): boolean {
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) {
    return !el.readOnly && !el.disabled && ['text', 'search', 'number', 'tel', 'email', 'url', 'password'].includes(el.type);
  }
  return el instanceof HTMLElement && el.isContentEditable === true;
}

export function useKeyboardViewport(): void {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || typeof matchMedia !== 'function' || !matchMedia('(pointer: coarse)').matches) return;
    const root = document.documentElement;
    let full = vv.height;
    let open = false;
    let frame = 0;

    const update = () => {
      const editing = isTextEntry(document.activeElement);
      // With nothing being typed, the visible height is the whole screen (this also follows rotation).
      if (!editing) full = vv.height;
      const next = keyboardOpen({ editing, visible: vv.height, full });
      if (next) {
        root.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
        root.style.setProperty('--vvt', `${Math.round(vv.offsetTop)}px`);
        if (!open) {
          root.dataset.keyboard = '';
          // The question sits at the top of the glass.
          document.querySelector('[data-glass] > *')?.scrollTo(0, 0);
        }
        // Undo the pan iOS made to reach the field; the app now fits above the keyboard.
        if (window.scrollY !== 0) window.scrollTo(0, 0);
      } else if (open) {
        delete root.dataset.keyboard;
        root.style.removeProperty('--vvh');
        root.style.removeProperty('--vvt');
      }
      open = next;
    };
    // Focus moves before the keyboard animates; read the viewport once things settle.
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };

    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    document.addEventListener('focusin', later);
    document.addEventListener('focusout', later);
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      document.removeEventListener('focusin', later);
      document.removeEventListener('focusout', later);
      delete root.dataset.keyboard;
      root.style.removeProperty('--vvh');
      root.style.removeProperty('--vvt');
    };
  }, []);
}
