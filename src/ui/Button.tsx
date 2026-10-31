import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { UI_MOTION } from '../motion/tokens';
import { cx } from './cx';
import { PixelIcon } from './PixelArt';
import type { IconName } from './icons';
import styles from './Button.module.css';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'pad' | 'phos' | 'warn' | 'tip';
  /** Square padding for a lone PixelIcon. Give the button an aria-label. */
  icon?: boolean;
  /** Compact key for secondary actions on the casing. */
  small?: boolean;
  /** The glyph after the label. The acting key points forward unless it says otherwise. */
  glyph?: IconName;
  children?: ReactNode;
}

export function Button({ tone = 'pad', icon = false, small = false, glyph, type = 'button', className, children, onPointerDown, ...rest }: ButtonProps) {
  const shown = glyph ?? (tone === 'phos' && !icon ? 'forward' : undefined);
  return (
    <button
      type={type}
      className={cx(styles.button, styles[tone], icon && styles.icon, small && styles.small, className)}
      onPointerDown={(e) => {
        // A quick tap still shows the key going down.
        pressKey(e.currentTarget);
        onPointerDown?.(e);
      }}
      {...rest}
    >
      <span className={styles.content}>{children}{shown && <PixelIcon name={shown} className={styles.arrow} />}</span>
    </button>
  );
}

/** Shows a key pressed for a beat when something other than a click (Enter in its field) works it. */
export function pressKey(key: HTMLElement | null): void {
  if (!key) return;
  key.dataset.pressed = '';
  window.setTimeout(() => delete key.dataset.pressed, UI_MOTION.hover);
}
