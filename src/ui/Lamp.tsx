import type { HTMLAttributes } from 'react';
import { cx } from './cx';
import styles from './Lamp.module.css';

export type LampTone = 'phos' | 'scan' | 'warn' | 'ok' | 'rare';
export type LampState = 'lit' | 'dim' | 'dead';

export interface LampProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'role'> {
  tone?: LampTone;
  state?: LampState;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** Accessible name. Without one the lamp is decorative and hidden from assistive tech. */
  label?: string;
  className?: string;
}

export function Lamp({ tone = 'phos', state = 'lit', size = 'md', label, className, ...rest }: LampProps) {
  return (
    <span
      {...rest}
      className={cx(styles.lamp, styles[tone], styles[state], size !== 'md' && styles[size], className)}
      data-state={state}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    />
  );
}
