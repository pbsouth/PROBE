import { cx } from './cx';
import styles from './Lamp.module.css';

export type LampTone = 'phos' | 'scan' | 'warn' | 'ok' | 'rare';
export type LampState = 'lit' | 'dim' | 'dead';

export interface LampProps {
  tone?: LampTone;
  state?: LampState;
  size?: 'sm' | 'md';
  /** Accessible name. Without one the lamp is decorative and hidden from assistive tech. */
  label?: string;
  className?: string;
}

export function Lamp({ tone = 'phos', state = 'lit', size = 'md', label, className }: LampProps) {
  return (
    <span
      className={cx(styles.lamp, styles[tone], styles[state], size === 'sm' && styles.sm, className)}
      data-state={state}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    />
  );
}
