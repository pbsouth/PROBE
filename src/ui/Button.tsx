import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { PixelIcon } from './PixelArt';
import styles from './Button.module.css';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'pad' | 'phos' | 'warn';
  /** Square padding for a lone PixelIcon. Give the button an aria-label. */
  icon?: boolean;
  /** Compact key for secondary actions on the casing. */
  small?: boolean;
  children?: ReactNode;
}

export function Button({ tone = 'pad', icon = false, small = false, type = 'button', className, children, ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(styles.button, styles[tone], icon && styles.icon, small && styles.small, className)}
      {...rest}
    >
      <span className={styles.content}>{children}{tone === 'phos' && !icon && <PixelIcon name="forward" className={styles.arrow} />}</span>
    </button>
  );
}
