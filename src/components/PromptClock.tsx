import { formatClock, isUrgent } from '../game/clock';
import { cx } from '../ui/cx';
import styles from './PromptClock.module.css';

export interface PromptClockProps {
  seconds: number;
  /** Counting down right now: the digits flash as they change. */
  live: boolean;
}

/** The prompt's clock in the footer: 0:60 down to 0:00. */
export function PromptClock({ seconds, live }: PromptClockProps) {
  // The last five seconds stay in the warning colour, and so does a clock that ran out.
  const urgent = isUrgent(seconds);
  return (
    <span className={cx(styles.clock, urgent && styles.urgent)} role="timer" aria-label={`${seconds} seconds left`} data-clock>
      <span className={styles.label} aria-hidden="true">
        Time
      </span>
      {/* Re-keyed each second so the flash plays again; motion-reduced players get the number only. */}
      <span key={seconds} className={cx(styles.digits, live && 'tick')} aria-hidden="true">
        {formatClock(seconds)}
      </span>
    </span>
  );
}
