import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { UI_MOTION } from '../motion/tokens';
import { cx } from './cx';
import { PixelIcon } from './PixelArt';
import styles from './Button.module.css';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'pad' | 'phos' | 'warn' | 'tip';
  /** Square padding for a lone PixelIcon. Give the button an aria-label. */
  icon?: boolean;
  /** Compact key for secondary actions on the casing. */
  small?: boolean;
  children?: ReactNode;
}

export function Button({ tone = 'pad', icon = false, small = false, type = 'button', className, children, onPointerDown, ...rest }: ButtonProps) {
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
      <span className={styles.content}>{children}{tone === 'phos' && !icon && <PixelIcon name="forward" className={styles.arrow} />}</span>
    </button>
  );
}

/** Shows a key pressed for a beat when something other than a click (Enter in its field) works it. */
export function pressKey(key: HTMLElement | null): void {
  if (!key) return;
  key.dataset.pressed = '';
  window.setTimeout(() => delete key.dataset.pressed, UI_MOTION.hover);
}
