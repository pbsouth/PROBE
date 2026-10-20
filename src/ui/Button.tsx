import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import styles from './Button.module.css';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'pad' | 'phos';
  /** Square padding for a lone PixelIcon. Give the button an aria-label. */
  icon?: boolean;
  children?: ReactNode;
}

export function Button({ tone = 'pad', icon = false, type = 'button', className, children, ...rest }: ButtonProps) {
  return (
    <button type={type} className={cx(styles.button, styles[tone], icon && styles.icon, className)} {...rest}>
      <span className={styles.content}>{children}</span>
    </button>
  );
}
